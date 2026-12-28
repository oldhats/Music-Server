function Library() {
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
    </section>
  );
}

export default function App() {
  return (
    <main>
      <Library />
    </main>
  );
}
