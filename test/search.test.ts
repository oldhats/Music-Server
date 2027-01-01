import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Track } from "../types.ts";

const dataDir = mkdtempSync(path.join(tmpdir(), "music-search-"));
const env = {
  ...process.env,
  DB_PATH: path.join(dataDir, "library.db"),
  COVERS_DIR: path.join(dataDir, "covers"),
  PORT: "3997",
};
let server: ChildProcess;
let db: DatabaseSync;

// [title, artist]; ids are 1, 2, 3...
const TRACKS = [
  ["Yellow Submarine", "The Beatles"],
  ["Midnight City", "M83"],
  ["Say It Ain't So", "Weezer"],
  ['The "Quoted" Song', "AC/DC"],
  ["100% Pure Love", "Crystal Waters"],
  ["Déjà Vu", "Beyoncé"],
  ["Rock AND Roll", "Led Zeppelin"],
  ["君が好きだと叫びたい", "BAAD"],
];

before(
  async () => {
    // A library made by the version of the app that had no search index
    db = new DatabaseSync(env.DB_PATH, { timeout: 5000 });
    db.exec(`
      CREATE TABLE albums (
        id INTEGER PRIMARY KEY, title TEXT NOT NULL, artist TEXT NOT NULL,
        year INTEGER, UNIQUE (title, artist)
      );
      CREATE TABLE tracks (
        id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
        artist TEXT NOT NULL, album_id INTEGER NOT NULL REFERENCES albums(id),
        track_no INTEGER, duration REAL, genre TEXT NOT NULL, mtime REAL
      );
      INSERT INTO albums VALUES (1, 'Album', 'Various', 2000);
    `);
    TRACKS.forEach(([title, artist], i) => addTrack(i + 1, title, artist));

    server = spawn(process.execPath, ["server.ts"], { env });
    await once(server.stdout!, "data"); // wait for 'Music server running...'
  },
  { timeout: 10_000 },
);

after(async () => {
  server.kill();
  await once(server, "exit");
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function addTrack(id: number, title: string, artist: string) {
  db.prepare(
    `INSERT INTO tracks (id, path, title, artist, album_id, genre)
     VALUES (?, ?, ?, ?, 1, 'Test')`,
  ).run(id, `/music/${id}.mp3`, title, artist);
}

async function search(q: string) {
  const res = await fetch(
    `http://localhost:${env.PORT}/api/search?q=${encodeURIComponent(q)}`,
  );
  assert.equal(res.status, 200, `searching for ${JSON.stringify(q)}`);
  return (await res.json()).map((t: Track) => t.title);
}

// Fails if the index and the tracks table disagree in any way
const checkIndex = () =>
  db.exec(
    "INSERT INTO tracks_fts (tracks_fts, rank) VALUES ('integrity-check', 1)",
  );

test("a library from before the index existed gets indexed on startup", async () => {
  checkIndex();
  assert.deepEqual(await search("submarine"), ["Yellow Submarine"]);
});

test("search is answered from the index, not by reading every track", async () => {
  // Take one track out of the index but leave it in the tracks table
  const [title, artist] = TRACKS[0];
  const change = (sql: string) => db.prepare(sql).run(1, title, artist);
  change(
    "INSERT INTO tracks_fts (tracks_fts, rowid, title, artist) VALUES ('delete', ?, ?, ?)",
  );
  try {
    assert.deepEqual(await search("submarine"), []); // title
    assert.deepEqual(await search("beatles"), []); // artist
  } finally {
    change("INSERT INTO tracks_fts (rowid, title, artist) VALUES (?, ?, ?)");
  }
  assert.deepEqual(await search("submarine"), [title]);
});

test("adding, retagging and deleting a track updates the index", async () => {
  addTrack(100, "Brand New Tune", "Somebody");
  assert.deepEqual(await search("brand new"), ["Brand New Tune"]);

  db.exec("UPDATE tracks SET title = 'Renamed Tune' WHERE id = 100");
  assert.deepEqual(await search("brand new"), []);
  assert.deepEqual(await search("renamed"), ["Renamed Tune"]);
  checkIndex();

  db.exec("DELETE FROM tracks WHERE id = 100");
  assert.deepEqual(await search("renamed"), []);
  checkIndex();
});

test("finds the middle of words, in titles and artists, in any case", async () => {
  assert.deepEqual(await search("NIGHT"), ["Midnight City"]);
  assert.deepEqual(await search("eppel"), ["Rock AND Roll"]);
  assert.deepEqual(await search("  yellow sub  "), ["Yellow Submarine"]);
  assert.deepEqual(await search("Beyoncé"), ["Déjà Vu"]);
  assert.deepEqual(await search("好きだ"), ["君が好きだと叫びたい"]);
});

test("one and two character searches still work", async () => {
  assert.deepEqual(await search("8"), ["Midnight City"]);
  assert.deepEqual(await search("vu"), ["Déjà Vu"]);
  assert.deepEqual(await search("好き"), ["君が好きだと叫びたい"]);
});

test("search syntax characters are treated as plain text", async () => {
  assert.deepEqual(await search('"Quoted"'), ['The "Quoted" Song']);
  assert.deepEqual(await search("ain't"), ["Say It Ain't So"]);
  assert.deepEqual(await search("AC/DC"), ['The "Quoted" Song']);
  assert.deepEqual(await search("rock and"), ["Rock AND Roll"]);
  assert.deepEqual(await search('"'), ['The "Quoted" Song']);
  assert.deepEqual(await search("'"), ["Say It Ain't So"]);
  for (const q of ["***", "a\0b", "abc\0", "abc*", "NOT", "a OR b", "title:x", "(((", "--;"])
    assert.deepEqual(await search(q), [], q);
});

test("% and _ are treated as plain text, not wildcards", async () => {
  assert.deepEqual(await search("%"), ["100% Pure Love"]);
  assert.deepEqual(await search("100%"), ["100% Pure Love"]);
  assert.deepEqual(await search("y_llow"), []);
});

test("results are sorted by artist then title, at most 50", async () => {
  for (let i = 0; i < 60; i++)
    addTrack(200 + i, `Bulk ${String(59 - i).padStart(2, "0")}`, "Bulk Artist");
  try {
    const titles = await search("bulk");
    assert.equal(titles.length, 50);
    assert.deepEqual(titles, [...titles].sort());
    assert.equal(titles[0], "Bulk 00");
  } finally {
    db.exec("DELETE FROM tracks WHERE id >= 200");
  }
});
