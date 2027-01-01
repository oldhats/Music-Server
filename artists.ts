import db from "./db.ts";
import type { ArtistInfo } from "./types.ts";

db.exec(`
  CREATE TABLE IF NOT EXISTS artist_info (
    artist     TEXT PRIMARY KEY,
    info       TEXT NOT NULL, -- ArtistInfo as JSON
    fetched_at INTEGER NOT NULL
  )
`);

const MAX_AGE = 30 * 24 * 60 * 60 * 1000; // 30 days
const NOTHING: ArtistInfo = { bio: null, genre: null, image: null, url: null };

// 123 is TheAudioDB's public free key (30 requests a minute)
const SEARCH = "https://www.theaudiodb.com/api/v1/json/123/search.php";

async function fetchInfo(artist: string): Promise<ArtistInfo> {
  const res = await fetch(`${SEARCH}?${new URLSearchParams({ s: artist })}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const match = (await res.json()).artists?.[0];
  // Nothing is better than somebody else's bio and photo
  if (match?.strArtist?.toLowerCase() !== artist.toLowerCase()) return NOTHING;

  const image: string | null = match.strArtistThumb;
  return {
    // The whole biography can be pages long; the first paragraph is the summary
    bio: match.strBiography?.trim().split(/[\r\n]/)[0] || null,
    genre: match.strGenre || null,
    image: image?.startsWith("https://") ? `${image}/medium` : null,
    url: `https://www.theaudiodb.com/artist/${Number(match.idArtist)}`,
  };
}

export async function getArtistInfo(artist: string): Promise<ArtistInfo> {
  const saved = db
    .prepare("SELECT info, fetched_at FROM artist_info WHERE artist = ?")
    .get(artist) as { info: string; fetched_at: number } | undefined;
  if (saved && Date.now() - saved.fetched_at < MAX_AGE)
    return JSON.parse(saved.info);

  try {
    const info = await fetchInfo(artist);
    db.prepare("INSERT OR REPLACE INTO artist_info VALUES (?, ?, ?)").run(
      artist,
      JSON.stringify(info),
      Date.now(),
    );
    return info;
  } catch (err) {
    // Not saved, so it is tried again next time
    console.warn(`TheAudioDB: ${(err as Error).message}`);
    return saved ? JSON.parse(saved.info) : NOTHING;
  }
}
