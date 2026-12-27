function Hello() {
  const name = "React";
  return <h1>Hello, {name}!</h1>;
}

function Library() {
  const name = "Albums";
  return (
    <section id="library" type="search">
      {" "}
    </section>
  );
}

export default function App() {
  return (
    <main>
      <Hello />
      <Library />
    </main>
  );
}
