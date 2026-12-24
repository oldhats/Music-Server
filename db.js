import { DatabaseSync } from "node:sqlite";

// One file on disk holds the whole library. It's created on first run.
const db = new DatabaseSync(process.env.DB_PATH ?? "library.db");

db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS albums (
    id      INTEGER PRIMARY KEY,
    title   TEXT NOT NULL,
    artist  TEXT NOT NULL,
    year    INTEGER,
    UNIQUE  (title, artist)
    );

    CREATE TABLE IF NOT EXISTS tracks (
    id      INTEGER PRIMARY KEY,
    path    TEXT NOT NULL UNIQUE,
    title   TEXT NOT NULL,
    artist  TEXT NOT NULL,
    album_id    INTEGER NOT NULL REFERENCES albums(id),
    track_no    INTEGER,
    duration    REAL,
    genre   TEXT NOT NULL,
    mtime   REAL
    );

    CREATE INDEX IF NOT EXISTS tracks_by_album ON tracks(album_id);
    `);

// every album, with its tracks' genres joined into one string
export const listAlbums = db.prepare(`
  SELECT albums.id, albums.title, albums.artist, albums.year,
         group_concat(DISTINCT tracks.genre) AS genre
  FROM albums JOIN tracks ON tracks.album_id = albums.id
  GROUP BY albums.id
  ORDER BY albums.artist, albums.title
`);

export default db;
