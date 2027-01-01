import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

// An in-memory library and a fake API, so no network
process.env.DB_PATH = ":memory:";
const { getArtistInfo } = await import("../artists.ts");

const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});

const nothing = { bio: null, genre: null, image: null, url: null };
let calls: URL[] = [];
let status: number;
let artists: unknown;
beforeEach(() => {
  calls = [];
  status = 200;
  artists = [
    {
      idArtist: "7",
      strArtist: "x & y",
      strGenre: "Rock",
      strBiography: "A rock band.\n\nA very long history.",
      strArtistThumb: "https://img/x.jpg",
    },
  ];
  globalThis.fetch = async (input) => {
    calls.push(new URL(String(input)));
    return Response.json({ artists }, { status });
  };
});

test("a failure gives nothing, and is tried again", async () => {
  status = 503;
  assert.deepEqual(await getArtistInfo("X & Y"), nothing);
  status = 200;
  assert.equal((await getArtistInfo("X & Y")).bio, "A rock band.");
  assert.equal(calls.length, 2);
});

test("answers from the database once it has been found", async () => {
  const info = await getArtistInfo("x & Y");
  assert.deepEqual(info, {
    bio: "A rock band.",
    genre: "Rock",
    image: "https://img/x.jpg/medium",
    url: "https://www.theaudiodb.com/artist/7",
  });
  assert.equal(calls[0].searchParams.get("s"), "x & Y");
  assert.deepEqual(await getArtistInfo("x & Y"), info);
  assert.equal(calls.length, 1);
});

test("ignores a different artist, and remembers an unknown one", async () => {
  assert.deepEqual(await getArtistInfo("Someone Else"), nothing);
  artists = null;
  assert.deepEqual(await getArtistInfo("Nobody"), nothing);
  await getArtistInfo("Nobody");
  assert.equal(calls.length, 2);
});
