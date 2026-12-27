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

// Search index over tracks' titles and artists. It stores only the index; the
// text stays in tracks, and the triggers keep the two in step.
const hasIndex = db
  .prepare("SELECT 1 FROM sqlite_master WHERE name = 'tracks_fts'")
  .get();
if (!hasIndex)
  db.exec(`
    BEGIN;
    CREATE VIRTUAL TABLE tracks_fts USING fts5(
      title, artist, content='tracks', content_rowid='id', tokenize='trigram'
    );

    CREATE TRIGGER tracks_fts_insert AFTER INSERT ON tracks BEGIN
      INSERT INTO tracks_fts (rowid, title, artist)
      VALUES (new.id, new.title, new.artist);
    END;

    CREATE TRIGGER tracks_fts_delete AFTER DELETE ON tracks BEGIN
      INSERT INTO tracks_fts (tracks_fts, rowid, title, artist)
      VALUES ('delete', old.id, old.title, old.artist);
    END;

    CREATE TRIGGER tracks_fts_update AFTER UPDATE OF title, artist ON tracks BEGIN
      INSERT INTO tracks_fts (tracks_fts, rowid, title, artist)
      VALUES ('delete', old.id, old.title, old.artist);
      INSERT INTO tracks_fts (rowid, title, artist)
      VALUES (new.id, new.title, new.artist);
    END;

    -- index the tracks that are already in the library
    INSERT INTO tracks_fts (tracks_fts) VALUES ('rebuild');
    COMMIT;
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
