import express from "express";
import db from "./db.js";
import fs from "node:fs";
import path from "node:path";

const app = express();
app.use(express.static(`public`)); // serves index.html, app.js, style.css

// --- Library API -----------------------------------------------------------

app.get("/api/albums", (req, res) => {
  // which page you're on (minimum 1)
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  // how many albums to show (default 5, minimum 1, maximum 50)
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 5));
  // how many albums to skip
  const offset = (page - 1) * limit;

  const albums = db
    .prepare(
      `
        SELECT id, title, artist, year FROM albums
        ORDER BY artist, year, title, id
        LIMIT ? OFFSET ?
        `,
    )
    .all(limit, offset);

  const { total } = db.prepare("SELECT COUNT(*) AS total FROM albums").get();

  res.json({
    albums,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  });
});

app.get("/api/albums/:id", (req, res) => {
  const album = db
    .prepare("SELECT id, title, artist, year FROM albums WHERE id = ?")
    .get(req.params.id);
  if (!album) return res.status(404).json({ error: "Album not found" });

  // never send `path` to the browser
  album.tracks = db
    .prepare(
      `
    SELECT id, title, artist, track_no, duration FROM tracks
    WHERE album_id = ? ORDER BY track_no, title
  `,
    )
    .all(album.id);
  res.json(album);
});

app.get("/api/artists", (req, res) => {
  const artist = db
    .prepare(
      `
        SELECT artist, COUNT(*) AS albums FROM albums GROUP BY artist ORDER BY artist
        `,
    )
    .all();
  res.json(artist);
});

app.get("/api/search", (req, res) => {
  const q = req.query.q;
  if (typeof q !== "string" || !q.trim())
    return res.status(400).json({ error: "Missing search query" });

  const term = `%${q.trim()}%`;

  const tracks = db
    .prepare(
      `
    SELECT id, title, artist, album_id, duration FROM tracks WHERE title LIKE ? OR artist LIKE ? ORDER BY artist, title
    `,
    )
    .all(term, term);
  res.json(tracks);
});

// --- Streaming -------------------------------------------------------------
app.get("/api/tracks/:id/stream", (req, res) => {
  const track = db
    .prepare(`SELECT path FROM tracks WHERE id = ?`)
    .get(req.params.id);
  if (!track) return res.sendStatus(404);

  const size = fs.statSync(track.path).size;
  res.type(path.extname(track.path)); // .mp3 -> audio/mpeg, .flac -> audio/x-flac ...
  res.set("Accept-Ranges", "bytes"); // tells the browser "you may ask for pieces"

  const ranges = req.range(size); // parses "Range: bytes-START-END"

  if (ranges === -1) {
    // Asked for bytes past the end of the file.
    return res.status(416).set("Content-Range", `bytes */${size}`).end();
  }

  if (!ranges || ranges === -2) {
    // No (valid) Range header: send the whole file.
    res.set("Content-Length", size);
    return fs.createReadStream(track.path).pipe(res);
  }

  const { start, end } = ranges[0];
  res.status(206).set({
    "Content-Range": `bytes ${start}-${end}/${size}`,
    "Content-Length": end - start + 1,
  });
  fs.createReadStream(track.path, { start, end }).pipe(res);
});

const PORT = process.env.PORT ?? 3000;
app.listen(PORT, () =>
  console.log(`Music server running at http://localhost:${PORT}`),
);
