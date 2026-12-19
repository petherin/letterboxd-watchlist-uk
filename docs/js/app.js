// Wires the page together: reads the form, runs the check, shows the results.

import { SERVICES } from "./services.js?v=__BUILD__";
import { readWatchlistFile } from "./watchlist.js?v=__BUILD__";
import { TMDB } from "./tmdb.js?v=__BUILD__";
import { checkFilms } from "./check.js?v=__BUILD__";
import { availableRows, duplicateRows, formatResultsText } from "./results.js?v=__BUILD__";
import { recommendFilms } from "./recommend.js?v=__BUILD__";
import { renderResults } from "./render.js?v=__BUILD__";
import * as storage from "./storage.js?v=__BUILD__";

const $ = (id) => document.getElementById(id);
const els = {
  form: $("form"), key: $("key"), file: $("file"), go: $("go"), forget: $("forget"),
  bar: $("bar"), error: $("error"), summary: $("summary"), saved: $("saved"), results: $("results"),
  actions: $("actions"), share: $("share"), copy: $("copy"), version: $("version"),
  recommend: $("recommend"), recssummary: $("recssummary"), recs: $("recs"),
};

let shareText = "";
let lastRows = [];

// ---- Small helpers for what's on screen --------------------------------------

function showVersion() {
  // The deploy workflow replaces the placeholder in the HTML with e.g. "v0.5.2+a1b2c3d · 12 Dec 2026 20:15 UTC".
  const stamped = els.version.textContent.trim();
  els.version.textContent = /^v\d/.test(stamped) ? "Version " + stamped : "Version: dev (local)";
}

function showSavedNote() {
  const saved = storage.loadSavedWatchlist();
  els.saved.hidden = !saved;
  if (saved) {
    const when = new Date(saved.savedAt).toLocaleDateString("en-GB");
    els.saved.textContent = `Using your saved watchlist: ${saved.films.length} films (saved ${when}). Choose a new file to replace it.`;
  }
}

function setBusy(busy) {
  els.go.disabled = busy;
  els.bar.hidden = !busy;
  if (busy) els.bar.removeAttribute("value"); // indeterminate until we know how many films
}

function clearOutput() {
  els.error.textContent = "";
  els.summary.textContent = "";
  els.results.replaceChildren();
  els.actions.hidden = true;
  els.recommend.hidden = true;
  els.recssummary.textContent = "";
  els.recs.replaceChildren();
  lastRows = [];
}

function showError(message) {
  els.error.textContent = message;
  els.summary.textContent = "";
}

function showResults(rows, total) {
  renderResults(els.results, rows);
  const duplicates = duplicateRows(rows).length;
  const dupNote = duplicates > 0 ? ` ${duplicates} ${duplicates === 1 ? "is" : "are"} on more than one service, so appear${duplicates === 1 ? "s" : ""} in several lists (marked "Duplicate").` : "";
  els.summary.textContent = `${availableRows(rows).length} of ${total} films are included on your services.${dupNote}`;
  shareText = formatResultsText(rows, total);
  els.share.hidden = !navigator.share;
  els.actions.hidden = false;
  lastRows = rows;
  els.recommend.hidden = !rows.some((row) => row.found);
}

// ---- The check ------------------------------------------------------------

/** The newly chosen file (which then replaces the saved list), otherwise the saved list. */
async function getFilms() {
  const file = els.file.files[0];
  if (file) {
    const films = await readWatchlistFile(file);
    storage.saveWatchlist(films);
    showSavedNote();
    return films;
  }
  const saved = storage.loadSavedWatchlist();
  if (!saved) throw new Error("Choose your Letterboxd export first.");
  return saved.films;
}

function createClient(token) {
  const client = new TMDB(token, {
    cache: storage.loadTmdbCache(),
    onSave: () => storage.saveTmdbCache(client.cache),
  });
  return client;
}

async function runRecommend() {
  els.recommend.disabled = true;
  els.error.textContent = "";
  els.recs.replaceChildren();
  try {
    const rows = await recommendFilms(lastRows, createClient(els.key.value.trim()), SERVICES, (phase, done, total) => {
      els.recssummary.textContent = phase === "similar" ? `Finding similar films ${done} / ${total}…` : `Checking where they are ${done} / ${total}…`;
    });
    renderResults(els.recs, rows, { showNotFound: false });
    els.recssummary.textContent = rows.length > 0
      ? `${rows.length} films you might like, all included on your services.`
      : "No recommendations on your services right now.";
  } catch (error) {
    els.recssummary.textContent = "";
    els.error.textContent = error.message || String(error);
  } finally {
    els.recommend.disabled = false;
  }
}

async function runCheck() {
  clearOutput();
  setBusy(true);
  try {
    const token = els.key.value.trim();
    storage.saveApiKey(token);
    const films = await getFilms();

    els.bar.max = films.length;
    els.bar.value = 0;
    const rows = await checkFilms(films, createClient(token), SERVICES, (done, total) => {
      els.bar.value = done;
      els.summary.textContent = `Checking ${done} / ${total}…`;
    });
    showResults(rows, films.length);
  } catch (error) {
    showError(error.message || String(error));
  } finally {
    setBusy(false);
  }
}

// ---- Buttons --------------------------------------------------------------

async function shareResults() {
  try {
    await navigator.share({ title: "Watchlist UK", text: shareText });
  } catch (error) {
    if (error && error.name !== "AbortError") els.error.textContent = "Couldn't open the share sheet. Try Copy as text.";
  }
}

async function copyResults() {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(shareText);
    else copyWithTextarea(shareText);
    els.copy.textContent = "Copied!";
  } catch {
    els.copy.textContent = "Couldn't copy";
  }
  setTimeout(() => { els.copy.textContent = "Copy as text"; }, 2000);
}

/** For browsers without the clipboard API. */
function copyWithTextarea(text) {
  const box = document.createElement("textarea");
  box.value = text;
  document.body.append(box);
  box.select();
  const ok = document.execCommand("copy");
  box.remove();
  if (!ok) throw new Error("copy failed");
}

function forgetEverything() {
  storage.forgetEverything();
  els.key.value = "";
  clearOutput();
  els.summary.textContent = "Saved key and cache cleared.";
  showSavedNote();
}

// ---- Start-up -------------------------------------------------------------

els.key.value = storage.getApiKey();
showVersion();
showSavedNote();

els.form.addEventListener("submit", (event) => { event.preventDefault(); runCheck(); });
els.forget.addEventListener("click", forgetEverything);
els.recommend.addEventListener("click", runRecommend);
els.share.addEventListener("click", shareResults);
els.copy.addEventListener("click", copyResults);

// With a saved key and a saved watchlist, check straight away (lookups are cached, so refreshes are quick).
if (els.key.value.trim() && storage.loadSavedWatchlist()) els.form.requestSubmit();
