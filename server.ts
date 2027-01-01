import express from "express";
import db from "./db.ts";
import { getArtistInfo } from "./artists.ts";
import { coversDir, findCover, saveCover } from "./covers.ts";
import { parseFile, selectCover } from "music-metadata";
import type { Album, AlbumDetails, ArtistDetails, Track } from "./types.ts";

const app = express();
app.use(express.static("client/dist")); // the built React app (npm run build)
app.use(express.static("client/public")); // no-cover.svg, even without a build

// --- Library API -----------------------------------------------------------

app.get("/api/albums", (req, res) => {
  // which page you're on (minimum 1)
  const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
  // how many albums to show (default 5, minimum 1, maximum 50)
  const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit), 10) || 5));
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

  const { total } = db
    .prepare("SELECT COUNT(*) AS total FROM albums")
    .get() as { total: number };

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
    .get(req.params.id) as Album | undefined;
  if (!album) return res.status(404).json({ error: "Album not found" });

  // never send `path` to the browser
  const tracks = db
    .prepare(
      `
    SELECT id, title, artist, track_no, duration FROM tracks
    WHERE album_id = ? ORDER BY track_no, title
  `,
    )
    .all(album.id) as unknown as Track[];
  res.json({ ...album, tracks } satisfies AlbumDetails);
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

const albumsBy = (artist: string) =>
  db
    .prepare(
      "SELECT id, title, artist, year FROM albums WHERE artist = ? ORDER BY year, title",
    )
    .all(artist) as unknown as Album[];

app.get("/api/artists/:artist", (req, res) => {
  const { artist } = req.params;
  const albums = albumsBy(artist);
  if (!albums.length) return res.status(404).json({ error: "Artist not found" });
  res.json({ artist, albums } satisfies ArtistDetails);
});

// Separate from the albums, so they never wait for another website. Only looks
// up artists in the library, so the server can't be used to query anything else.
app.get("/api/artists/:artist/info", async (req, res) => {
  const { artist } = req.params;
  if (!albumsBy(artist).length)
    return res.status(404).json({ error: "Artist not found" });
  res.json(await getArtistInfo(artist));
});

app.get("/api/search", (req, res) => {
  // FTS5 can't parse a NUL character, and no title contains one
  const q = String(req.query.q ?? "").replaceAll("\0", " ").trim();
  if (typeof req.query.q !== "string" || !q)
    return res.status(400).json({ error: "Missing search query" });

  // The index holds 3-character pieces, so shorter searches read every track
  const useIndex = [...q].length >= 3;
  const where = useIndex
    ? "id IN (SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH ?1)"
    : "title LIKE ?1 ESCAPE '\\' OR artist LIKE ?1 ESCAPE '\\'";
  // Quoted or escaped, so whatever was typed is plain text and not search syntax
  const term = useIndex
    ? `"${q.replaceAll('"', '""')}"`
    : `%${q.replace(/[\\%_]/g, "\\$&")}%`;

  const tracks = db
    .prepare(
      `
    SELECT id, title, artist, album_id, duration FROM tracks WHERE ${where} ORDER BY artist, title
    LIMIT 50
    `,
    )
    .all(term);
  res.json(tracks);
});

// --- Streaming -------------------------------------------------------------
app.get("/api/tracks/:id/stream", (req, res) => {
  const track = db
    .prepare(`SELECT path FROM tracks WHERE id = ?`)
    .get(req.params.id) as { path: string } | undefined;
  if (!track) return res.sendStatus(404);

  // sendFile handles ranges, 404/416, caching headers and stream errors.
  // The callback keeps Express's error page from leaking the file path.
  res.sendFile(track.path, { dotfiles: "allow" }, (err?: Error & { status?: number }) => {
    if (err && !res.headersSent) res.sendStatus(err.status ?? 500);
  });
});

// --- Album art -------------------------------------------------------------

app.get("/api/albums/:id/cover", async (req, res) => {
  const track = db
    .prepare(`SELECT path, album_id FROM tracks WHERE album_id = ? LIMIT 1`)
    .get(req.params.id) as { path: string; album_id: number } | undefined;
  if (!track) return res.sendStatus(404);

  const cached = findCover(track.album_id);
  if (cached)
    return res.sendFile(cached, { root: coversDir, maxAge: "1d" }, (err?: Error & { status?: number }) => {
      if (err && !res.headersSent) res.sendStatus(err.status ?? 500);
    });

  const { common } = await parseFile(track.path);
  const cover = selectCover(common.picture); // prefers the "front cover" picture
  if (!cover) return res.redirect("/no-cover.svg");

  try {
    await saveCover(track.album_id, cover);
  } catch (err) {
    console.warn(`Could not cache cover: ${(err as Error).message}`); // still serve it
  }

  res.set("Cache-Control", "public, max-age=86400"); // browser keeps for a day
  res.type(cover.format).send(cover.data);
});

const PORT = process.env.PORT ?? 3000;
app.listen(PORT, () =>
  console.log(`Music server running at http://localhost:${PORT}`),
);
