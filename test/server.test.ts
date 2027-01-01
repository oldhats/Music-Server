import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseFile, selectCover, type IPicture } from "music-metadata";
import type { Album, Track } from "../types.ts";

// Each test run gets its own empty folder for the DB
const dataDir = mkdtempSync(path.join(tmpdir(), "music-test-"));
const env = {
  ...process.env,
  DB_PATH: path.join(dataDir, "library.db"),
  COVERS_DIR: path.join(dataDir, "covers"),
  PORT: "3999",
};
const BASE = "http://localhost:3999";
let server: ChildProcess;

const scan = () =>
  execFileSync(process.execPath, ["scan.ts", "demo-music"], { env });
function countTracks() {
  const db = new DatabaseSync(env.DB_PATH);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM tracks").get() as {
    n: number;
  };
  db.close();
  return n;
}

before(
  async () => {
    scan();
    server = spawn(process.execPath, ["server.ts"], { env });
    await once(server.stdout!, "data"); // wait for 'Music server running...'
  },
  { timeout: 10_000 },
);

after(async () => {
  server.kill();
  await once(server, "exit");
  rmSync(dataDir, { recursive: true, force: true });
});

test("scanning the same folder twice does not duplicate tracks", () => {
  const first = countTracks();
  scan();
  assert.ok(first > 0, "demo-music should contain at least one track");
  assert.equal(countTracks(), first);
});

test("lists albums", async () => {
  const res = await fetch(`${BASE}/api/albums`);
  assert.equal(res.status, 200);
  const { albums } = await res.json();
  assert.ok(albums.length > 0);
  assert.ok(albums[0].title && albums[0].artist);
});

test("album details include tracks but never file paths", async () => {
  const { albums } = await (await fetch(`${BASE}/api/albums`)).json();
  const [album] = albums;
  const details = await (await fetch(`${BASE}/api/albums/${album.id}`)).json();
  assert.ok(details.tracks.length > 0);
  for (const track of details.tracks) assert.equal("path" in track, false);
});

test("unkown album returns 404", async () => {
  const res = await fetch(`${BASE}/api/albums/999999`);
  assert.equal(res.status, 404);
});

test("search finds tracks by title", async () => {
  const {
    albums: [album],
  } = await (await fetch(`${BASE}/api/albums`)).json();
  const { tracks } = await (
    await fetch(`${BASE}/api/albums/${album.id}`)
  ).json();
  const q = tracks[0].title;

  const res = await fetch(`${BASE}/api/search?q=${encodeURIComponent(q)}`);
  assert.equal(res.status, 200);
  const results = await res.json();
  assert.ok(results.some((t: Track) => t.id === tracks[0].id));
  for (const t of results) assert.equal("path" in t, false);
});

test("serach with no matches returns an empty list", async () => {
  const res = await fetch(`${BASE}/api/search?q=zzzznotasong`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);
});

test("search without a query returns 400", async () => {
  for (const url of ["/api/search", "/api/search?q="]) {
    const res = await fetch(BASE + url);
    assert.equal(res.status, 400);
  }
});

// Helper: first track of the first album
async function firstTrack() {
  const {
    albums: [album],
  } = await (await fetch(`${BASE}/api/albums`)).json();
  const { tracks } = await (
    await fetch(`${BASE}/api/albums/${album.id}`)
  ).json();
  return tracks[0];
}

test("streams the whole file when there is no Range header", async () => {
  const track = await firstTrack();
  const res = await fetch(`${BASE}/api/tracks/${track.id}/stream`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("accept-ranges"), "bytes");
  const body = await res.arrayBuffer();
  assert.equal(body.byteLength, Number(res.headers.get("content-length")));
});

test("streams exactly the requested byte range", async () => {
  const track = await firstTrack();
  const res = await fetch(`${BASE}/api/tracks/${track.id}/stream`, {
    headers: { Range: "bytes=0-99" },
  });
  assert.equal(res.status, 206);
  assert.match(res.headers.get("content-range")!, /^bytes 0-99\/\d+$/);
  assert.equal((await res.arrayBuffer()).byteLength, 100);
});

test("a range past the end of the file returns 416", async () => {
  const track = await firstTrack();
  const res = await fetch(`${BASE}/api/tracks/${track.id}/stream`, {
    headers: { Range: "bytes=999999999-" },
  });
  assert.equal(res.status, 416);
});

test("a track whose file is gone from disk returns 404", async () => {
  const track = await firstTrack();
  const db = new DatabaseSync(env.DB_PATH);
  const { path: realPath } = db
    .prepare("SELECT path FROM tracks WHERE id = ?")
    .get(track.id) as { path: string };
  const setPath = db.prepare("UPDATE tracks SET path = ? WHERE id = ?");
  try {
    setPath.run(path.join(dataDir, "gone.mp3"), track.id);
    const res = await fetch(`${BASE}/api/tracks/${track.id}/stream`);
    assert.equal(res.status, 404);
  } finally {
    setPath.run(realPath, track.id); // leave the library as other tests expect it
    db.close();
  }
});

test("every album has a cover or the placeholder", async () => {
  const { albums } = await (await fetch(`${BASE}/api/albums?limit=50`)).json();
  for (const album of albums) {
    const res = await fetch(`${BASE}/api/albums/${album.id}/cover`);
    assert.equal(res.status, 200, `album ${album.id}`);
    assert.match(res.headers.get("content-type")!, /^image\//);
  }
});

// --- Cover cache -----------------------------------------------------------

const getCover = (id: number | string) => fetch(`${BASE}/api/albums/${id}/cover`);
const cachedCovers = () =>
  existsSync(env.COVERS_DIR) ? readdirSync(env.COVERS_DIR).sort() : [];
const clearCovers = () =>
  rmSync(env.COVERS_DIR, { recursive: true, force: true });

// Every demo album, with the art embedded in its track (undefined if none)
async function albumsWithArt() {
  const db = new DatabaseSync(env.DB_PATH);
  const rows = db.prepare("SELECT album_id AS id, path FROM tracks").all() as {
    id: number;
    path: string;
    art?: IPicture | null;
  }[];
  db.close();
  for (const row of rows)
    row.art = selectCover((await parseFile(row.path)).common.picture);
  return rows;
}

test("extracted covers are saved as covers/<album id>.<ext>", async () => {
  clearCovers();
  const albums = (await albumsWithArt()).filter((a) => a.art);
  assert.ok(albums.length > 0, "demo-music should contain cover art");

  const expected = [];
  for (const { id, art } of albums) {
    const res = await getCover(id);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), Buffer.from(art!.data));

    const name = `${id}.${art!.format === "image/png" ? "png" : "jpg"}`;
    expected.push(name);
    assert.deepEqual(
      readFileSync(path.join(env.COVERS_DIR, name)),
      Buffer.from(art!.data),
    );
  }
  // exactly one file per album, nothing half-written left behind
  assert.deepEqual(cachedCovers(), expected.sort());
});

test("the next request is served from the covers folder", async () => {
  clearCovers();
  for (const { id, art } of (await albumsWithArt()).filter((a) => a.art)) {
    await (await getCover(id)).arrayBuffer();
    const name = cachedCovers().find((f) => f.startsWith(`${id}.`));
    assert.ok(name, `album ${id} should be cached`);
    // Swap the cached file: only a response read from it can contain this
    writeFileSync(path.join(env.COVERS_DIR, name), "from the cache");

    const res = await getCover(id);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "from the cache");
    assert.equal(res.headers.get("content-type"), art!.format);
    assert.equal(res.headers.get("cache-control"), "public, max-age=86400");
  }
});

test("the cache is keyed by the real album id, not the raw URL", async () => {
  clearCovers();
  const { id } = (await albumsWithArt()).find((a) => a.art)!;
  await (await getCover(`0${id}`)).arrayBuffer(); // SQLite treats "01" as 1
  assert.equal(cachedCovers().length, 1);
  assert.equal(path.parse(cachedCovers()[0]).name, String(id));
});

test("albums without art get the placeholder and cache nothing", async () => {
  clearCovers();
  const { id } = (await albumsWithArt()).find((a) => !a.art)!;
  const res = await getCover(id);
  assert.equal(new URL(res.url).pathname, "/no-cover.svg");
  assert.deepEqual(cachedCovers(), []);
});

test("a leftover cover for an album that is gone still returns 404", async () => {
  const { id } = (await albumsWithArt()).find((a) => a.art)!;
  await (await getCover(id)).arrayBuffer(); // makes sure the folder exists
  writeFileSync(path.join(env.COVERS_DIR, "999999.jpg"), "stale");
  assert.equal((await getCover(999999)).status, 404);
});

test("rescanning a changed file drops its album's cached cover only", async () => {
  clearCovers();
  const [changed, untouched] = (await albumsWithArt()).filter((a) => a.art);
  for (const { id } of [changed, untouched])
    await (await getCover(id)).arrayBuffer();
  assert.equal(cachedCovers().length, 2);

  // An old mtime in the DB makes the scanner see the file as changed
  const db = new DatabaseSync(env.DB_PATH);
  db.prepare("UPDATE tracks SET mtime = 0 WHERE path = ?").run(changed.path);
  db.close();
  scan();

  assert.deepEqual(
    cachedCovers().map((f) => path.parse(f).name),
    [String(untouched.id)],
  );
});

test("covers are still served when the cache cannot be written", async () => {
  clearCovers();
  writeFileSync(env.COVERS_DIR, ""); // a file where the folder should be
  try {
    const { id, art } = (await albumsWithArt()).find((a) => a.art)!;
    const res = await getCover(id);
    assert.equal(res.status, 200);
    assert.equal((await res.arrayBuffer()).byteLength, art!.data.length);
  } finally {
    clearCovers();
  }
});

test("artist page lists their albums, and unknown artists return 404", async () => {
  const { albums } = await (await fetch(`${BASE}/api/albums`)).json();
  const name = encodeURIComponent(albums[0].artist);
  const details = await (await fetch(`${BASE}/api/artists/${name}`)).json();
  assert.equal(details.artist, albums[0].artist);
  assert.ok(details.albums.some((a: Album) => a.id === albums[0].id));
  for (const url of ["/api/artists/nobody", "/api/artists/nobody/info"])
    assert.equal((await fetch(BASE + url)).status, 404);
});
