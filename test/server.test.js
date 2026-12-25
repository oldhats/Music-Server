import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// Each test run gets its own empty folder for the DB
const dataDir = mkdtempSync(path.join(tmpdir(), "music-test-"));
const env = {
  ...process.env,
  DB_PATH: path.join(dataDir, "library.db"),
  PORT: "3999",
};
const BASE = "http://localhost:3999";
let server;

const scan = () =>
  execFileSync(process.execPath, ["scan.js", "demo-music"], { env });
function countTracks() {
  const db = new DatabaseSync(env.DB_PATH);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM tracks").get();
  db.close();
  return n;
}

before(
  async () => {
    scan();
    server = spawn(process.execPath, ["server.js"], { env });
    await once(server.stdout, "data"); // wait for 'Music server running...'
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
  assert.ok(results.some((t) => t.id === tracks[0].id));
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
  assert.match(res.headers.get("content-range"), /^bytes 0-99\/\d+$/);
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
    .get(track.id);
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
    assert.match(res.headers.get("content-type"), /^image\//);
  }
});
