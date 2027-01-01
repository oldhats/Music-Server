import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  Album,
  AlbumDetails,
  ArtistDetails,
  ArtistInfo,
  Track,
} from "../../types.ts";
import { shuffle } from "./shuffle.ts";

type PlayFrom = (tracks: Track[], index: number) => void;

// Loads JSON whenever the url changes. The last data stays until the new data
// arrives, and a response that is no longer wanted is ignored.
function useJSON<T>(url: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});

  useEffect(() => {
    if (!url) return setState({});
    let stale = false;
    async function load(url: string) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url} returned ${res.status}`);
        const data: T = await res.json();
        if (!stale) setState({ data });
      } catch (err) {
        console.error(err);
        if (!stale) setState({ error: "Something went wrong. Try again." });
      }
    }
    load(url);
    return () => {
      stale = true;
    };
  }, [url]);

  return state;
}

function formatTime(seconds: number | null) {
  if (!seconds) return "";
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// The URL hash decides the view, so the browser's back/forward buttons work too.
function useHash() {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("hashchange", onChange);
      return () => window.removeEventListener("hashchange", onChange);
    },
    () => location.hash,
  );
}

// Playable rows. Clicking one plays from there through the rest.
function TrackRows({
  tracks,
  playingId,
  playFrom,
  showArtist = false,
}: {
  tracks: Track[];
  playingId?: number;
  playFrom: PlayFrom;
  showArtist?: boolean;
}) {
  return tracks.map((track, index) => (
    <li key={track.id}>
      <button
        aria-current={track.id === playingId || undefined}
        onClick={() => playFrom(tracks, index)}
      >
        {showArtist ? `${track.title} · ${track.artist}` : track.title}
        <span className="time">{formatTime(track.duration)}</span>
      </button>
    </li>
  ));
}

function AlbumCard({ album }: { album: Album }) {
  return (
    <button
      className="album-card"
      onClick={() => (location.hash = `/album/${album.id}`)}
    >
      <img src={`/api/albums/${album.id}/cover`} alt="" loading="lazy" />
      <strong>{album.title}</strong>
      <span>{album.artist}</span>
    </button>
  );
}

function Library({
  hidden,
  playingId,
  playFrom,
}: {
  hidden: boolean;
  playingId?: number;
  playFrom: PlayFrom;
}) {
  const [input, setInput] = useState("");
  const q = input.trim();
  // ponytail: first 50 albums only (the API's max), add paging when the library outgrows it
  const library = useJSON<{ albums: Album[] }>("/api/albums?limit=50");
  const search = useJSON<Track[]>(
    q ? `/api/search?q=${encodeURIComponent(q)}` : null,
  );

  return (
    <section id="library" hidden={hidden}>
      <input
        id="search"
        type="search"
        placeholder="Search songs or artists"
        aria-label="Search songs or artists"
        autoComplete="off"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <p id="no-results" role="status">
        {search.error ?? (search.data?.length === 0 && "No matches")}
      </p>
      <ul id="results" className="tracks">
        <TrackRows
          tracks={search.data ?? []}
          playingId={playingId}
          playFrom={playFrom}
          showArtist
        />
      </ul>
      <div id="browse" hidden={Boolean(search.data ?? search.error)}>
        <h1>Albums</h1>
        {library.error && <p role="alert">{library.error}</p>}
        <div id="albums" className="album-grid">
          {library.data?.albums.map((album) => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </div>
      </div>
    </section>
  );
}

function AlbumPage({
  id,
  playingId,
  playFrom,
}: {
  id: string;
  playingId?: number;
  playFrom: PlayFrom;
}) {
  const { data: album, error } = useJSON<AlbumDetails>(`/api/albums/${id}`);

  return (
    <section id="album">
      <button id="back" onClick={() => (location.hash = "")}>
        &larr; All albums
      </button>
      {error && <p role="alert">{error}</p>}
      {album && (
        <>
          <h1 id="album-title">{album.title}</h1>
          <p id="album-artist">
            <a href={`#/artist/${encodeURIComponent(album.artist)}`}>
              {album.artist}
            </a>
            {album.year && ` · ${album.year}`}
          </p>
          <button
            id="shuffle"
            onClick={() => playFrom(shuffle(album.tracks), 0)}
          >
            Shuffle
          </button>
          <ol id="tracks" className="tracks">
            <TrackRows
              tracks={album.tracks}
              playingId={playingId}
              playFrom={playFrom}
            />
          </ol>
        </>
      )}
    </section>
  );
}

// `name` is still URL-encoded, as it was in the hash
function ArtistPage({ name }: { name: string }) {
  const { data, error } = useJSON<ArtistDetails>(`/api/artists/${name}`);
  // Extra, so if it fails the page is just the albums
  const { data: info } = useJSON<ArtistInfo>(`/api/artists/${name}/info`);

  return (
    <section id="artist">
      <button id="back" onClick={() => (location.hash = "")}>
        &larr; All albums
      </button>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <header>
            {info?.image && <img src={info.image} alt="" />}
            <div>
              <h1>{data.artist}</h1>
              {info?.genre && <p className="muted">{info.genre}</p>}
              {info?.bio && <p id="bio">{info.bio}</p>}
              {info?.url && (
                <p className="muted">
                  <a href={info.url} target="_blank" rel="noreferrer">
                    More on TheAudioDB
                  </a>
                </p>
              )}
            </div>
          </header>
          <h2>Albums</h2>
          <div className="album-grid">
            {data.albums.map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// The player lives here, above the pages, so music continues between them.
export default function App() {
  const [, page, id] = useHash().match(/^#\/(album|artist)\/(.+)$/) ?? [];
  const audio = useRef<HTMLAudioElement>(null);
  // The tracks we're playing through, and where we are in them
  const [queue, setQueue] = useState<{ tracks: Track[]; index: number }>({
    tracks: [],
    index: -1,
  });
  const playing: Track | undefined = queue.tracks[queue.index];

  const playFrom: PlayFrom = (tracks, index) => {
    const track = tracks[index];
    if (!track) return; // ran off either end of the queue
    setQueue({ tracks, index });
    audio.current!.src = `/api/tracks/${track.id}/stream`;
    audio.current!.play();
  };
  const skip = (step: number) => playFrom(queue.tracks, queue.index + step);

  return (
    <>
      <main>
        {/* Hidden rather than removed, so a search is still there on return */}
        <Library
          hidden={page !== undefined}
          playingId={playing?.id}
          playFrom={playFrom}
        />
        {page === "artist" && <ArtistPage key={id} name={id} />}
        {page === "album" && (
          <AlbumPage
            key={id}
            id={id}
            playingId={playing?.id}
            playFrom={playFrom}
          />
        )}
      </main>
      <footer id="player">
        <button id="prev" aria-label="Previous track" onClick={() => skip(-1)}>
          &#9198;
        </button>
        <button id="next" aria-label="Next track" onClick={() => skip(1)}>
          &#9197;
        </button>
        <span id="now-playing">
          {playing ? `${playing.title} · ${playing.artist}` : "Nothing playing"}
        </span>
        <audio ref={audio} controls onEnded={() => skip(1)} />
      </footer>
    </>
  );
}
