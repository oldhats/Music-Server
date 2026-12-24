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
