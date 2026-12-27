import { shuffle } from "./shuffle.js";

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

// Fill a list with playable rows. Clicking one plays from there through the rest.
function renderTracks(list, tracks, label) {
  list.replaceChildren();
  tracks.forEach((track, index) => {
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = formatTime(track.duration);

    const button = document.createElement("button");
    button.append(label(track), time); // a plain string becomes a safe text node
    button.dataset.trackId = track.id;
    button.onclick = () => playFrom(tracks, index);

    const item = document.createElement("li");
    item.append(button);
    list.append(item);
  });
  highlightCurrent();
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
    card.onclick = () => (location.hash = `/album/${album.id}`);
    grid.append(card);
  }
}

// --- Search ---

$("#search").oninput = async () => {
  const q = $("#search").value.trim();
  const tracks = q ? await getJSON(`/api/search?q=${encodeURIComponent(q)}`) : [];
  if (q !== $("#search").value.trim()) return; // a newer keystroke replaced this search

  renderTracks($("#results"), tracks, (t) => `${t.title} · ${t.artist}`);
  $("#no-results").textContent = q && !tracks.length ? "No matches" : "";
  $("#browse").hidden = q !== "";
};

// --- Album view ---

async function showAlbum(id) {
  const album = await getJSON(`/api/albums/${id}`);
  if (location.hash !== `#/album/${id}`) return; // user navigated away while loading
  $("#album-title").textContent = album.title;
  $("#album-artist").textContent = [album.artist, album.year]
    .filter(Boolean)
    .join(" · ");

  renderTracks($("#tracks"), album.tracks, (t) => t.title);
  $("#shuffle").onclick = () => playFrom(shuffle(album.tracks), 0);

  $("#library").hidden = true;
  $("#album").hidden = false;
}

$("#back").onclick = () => (location.hash = "");

// The URL hash decides the view, so the browser's back/forward buttons work too.
function route() {
  const id = location.hash.match(/^#\/album\/(.+)$/)?.[1];
  if (id) return showAlbum(id);
  $("#album").hidden = true;
  $("#library").hidden = false;
}
window.onhashchange = route;

// --- Player ---

// Mark the playing track's row; style.css does the highlighting.
function highlightCurrent() {
  const id = String(queue[current]?.id);
  for (const button of document.querySelectorAll(".tracks button")) {
    button.ariaCurrent = button.dataset.trackId === id ? "true" : null;
  }
}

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
  highlightCurrent();
}

audio.onended = () => play(current + 1); // auto-advance
$("#prev").onclick = () => play(current - 1);
$("#next").onclick = () => play(current + 1);

showLibrary();
route();
