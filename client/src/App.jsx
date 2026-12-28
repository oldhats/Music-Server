import { useState } from "react";

// Fake data for now, in the same shape the API sends
const fakeAlbums = [
  { id: 1, title: "GINGER", artist: "BROCKHAMPTON" },
  {
    id: 2,
    title: "Impression: Samurai Champloo OST",
    artist: "Nujabes & Force of Nature",
  },
  { id: 3, title: "Test Album", artist: "Test Artist" },
];

function Library() {
  const [albums, setAlbums] = useState(fakeAlbums);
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
      <button onClick={() => setAlbums([])}> Clear</button>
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
