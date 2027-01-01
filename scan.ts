import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { parseFile } from "music-metadata";
import db from "./db.ts";
import { removeCover } from "./covers.ts";

const AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".flac",
  ".m4a",
  ".ogg",
  ".opus",
  ".wav",
]);

const root = process.argv[2];
if (!root) {
  console.error('Usage: npm run scan -- "<path to your music folder"');
  process.exit(1);
}

// 1. Find every audio file under the folder, however deep
const files = (await readdir(root, { recursive: true }))
  .filter((name) => AUDIO_EXTENSIONS.has(path.extname(name).toLowerCase()))
  .map((name) => path.resolve(root, name));

console.log(`Found ${files.length} audio files. Reading tags...`);

// 2. Prepare the SQL once, run it many times
const saveAlbum = db.prepare(`
    INSERT INTO albums (title, artist, year) VALUES (?, ?, ?)
    ON CONFLICT (title, artist) DO UPDATE SET year = coalesce(excluded.year, year)
    RETURNING id
    `);

const saveTrack = db.prepare(`
    INSERT INTO tracks (path, title, artist, album_id, track_no, duration, genre, mtime)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (path) DO UPDATE SET
        title = excluded.title, artist = excluded.artist, album_id = excluded.album_id,
        track_no = excluded.track_no , duration = excluded.duration,
        genre = excluded.genre,
        mtime = excluded.mtime
    `);

const filesInThisScan = new Set(files);

const filePaths = db
  .prepare(
    `
      SELECT path, mtime FROM tracks
      `,
  )
  .all() as { path: string; mtime: number | null }[];

const timeChanged = new Map(filePaths.map((r) => [r.path, r.mtime]));

const deleteTrack = db.prepare(
  `DELETE FROM tracks WHERE path = ? 
  `,
);

// 3. Read each file's tags and save them. One transaction = one disk write at the end
let saved = 0;
let skipped = 0;
db.exec(`BEGIN`);
for (const file of files) {
  try {
    // Unchanged since last scan? Skip reading its tags
    const info = await stat(file);
    if (info.mtimeMs === timeChanged.get(file)) {
      skipped++;
      continue;
    }
    const { common, format } = await parseFile(file, { skipCovers: true });
    const albumArtist = common.albumArtist ?? common.artist ?? `Unknown Artist`;
    const album = saveAlbum.get(
      common.album ?? `Unkown Album`,
      albumArtist,
      common.year ?? null,
    ) as { id: number };
    // The art may have changed, or SQLite may have reused a deleted album's id
    await removeCover(album.id);
    saveTrack.run(
      file,
      common.title ?? path.parse(file).name, // no title tag? use the file name
      common.artist ?? albumArtist,
      album.id,
      common.trackNumber ?? null,
      format.duration ?? null,
      common.genres?.[0] ?? `Unknown Genre`,
      info.mtimeMs,
    );
    saved++;
  } catch (err) {
    console.warn(`Skipped ${file}: ${(err as Error).message}`);
  }
}

// Removes files from the DB if they have been deleted
const folder = path.join(path.resolve(root), path.sep); // "C:\Music\Jazz\"

for (const row of filePaths) {
  if (row.path.startsWith(folder) && !filesInThisScan.has(row.path)) {
    deleteTrack.run(row.path);
  }
}

db.exec(`
  DELETE FROM albums WHERE id NOT IN (SELECT album_id FROM tracks)
  `);

db.exec(`COMMIT`);

console.log(
  `Saved ${saved}, skipped ${skipped} unchanged, of ${files.length} tracks.`,
);
