import { useState, useEffect } from "react";

function Library() {
  const [albums, setAlbums] = useState([]);

  useEffect(() => {
    async function loadAlbums() {
      const res = await fetch("/api/albums?limit=50");
      const data = await res.json();
      setAlbums(data.albums);
    }
    loadAlbums();
  }, []);

  return (
    <section id="library">
      <input
        id="search"
        type="search"
        placeholder="Search songs or artists"
        aria-label="Search songs or artists"
        autoComplete="off"
      />
      <h1>Albums</h1>
      <div id="albums">
        {" "}
        {albums.map((album) => (
          <AlbumCard
            key={album.id}
            albumId={album.id}
            title={album.title}
            artist={album.artist}
          />
        ))}
      </div>
    </section>
  );
}

function AlbumCard({ albumId, title, artist }) {
  return (
    <button className="album-card">
      <img src={`/api/albums/${albumId}/cover`} alt="" loading="lazy" />
      <strong>{title}</strong>
      <span>{artist}</span>
    </button>
  );
}

export default function App() {
  return (
    <main>
      <Library />
    </main>
  );
}
