const $ = (selector) => document.querySelector(selector);
const audio = $("audio");

// The play queue: the list of tracks we're playing through, and where we are in it.
let queue = [];
let current = -1;

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

function formatTime(seconds) {
  if (!seconds) return "";
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// --- Library view ---

async function showLibrary() {
  // ponytail: first 50 albums only (the API's max), add paging when the library outgrows it
  const { albums } = await getJSON("/api/albums?limit=50");
  const grid = $("#albums");
  grid.replaceChildren(); // clear it

  for (const album of albums) {
    const card = document.createElement("button");
    card.className = "album-card";

    const img = document.createElement("img");
    img.src = `/api/albums/${album.id}/cover`;
    img.alt = "";
    img.loading = "lazy";

    const title = document.createElement("strong");
    title.textContent = album.title; // textContent, never innerHTML, for data from files

    const artist = document.createElement("span");
    artist.textContent = album.artist;

    card.append(img, title, artist);
    card.onclick = () => showAlbum(album.id);
    grid.append(card);
  }
}

// --- Album view ---

async function showAlbum(id) {
  const album = await getJSON(`/api/albums/${id}`);
  $("#album-title").textContent = album.title;
  $("#album-artist").textContent = [album.artist, album.year]
    .filter(Boolean)
    .join(" · ");

  const list = $("#tracks");
  list.replaceChildren();
  album.tracks.forEach((track, index) => {
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = formatTime(track.duration);

    const button = document.createElement("button");
    button.append(track.title, time); // a plain string becomes a safe text node
    button.onclick = () => playFrom(album.tracks, index);

    const item = document.createElement("li");
    item.append(button);
    list.append(item);
  });

  $("#library").hidden = true;
  $("#album").hidden = false;
}

$("#back").onclick = () => {
  $("#album").hidden = true;
  $("#library").hidden = false;
};

// --- Player ---

function playFrom(tracks, index) {
  queue = tracks;
  play(index);
}

function play(index) {
  if (index < 0 || index >= queue.length) return; // ran off either end of the queue
  current = index;
  const track = queue[current];
  audio.src = `/api/tracks/${track.id}/stream`;
  audio.play();
  $("#now-playing").textContent = `${track.title} · ${track.artist}`;
}

audio.onended = () => play(current + 1); // auto-advance
$("#prev").onclick = () => play(current - 1);
$("#next").onclick = () => play(current + 1);

showLibrary();
