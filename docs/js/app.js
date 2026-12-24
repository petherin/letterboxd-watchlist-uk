// Wires the page together: reads the form, runs the check, shows the results.

import { SERVICES } from "./services.js?v=__BUILD__";
import { readWatchlistFile } from "./watchlist.js?v=__BUILD__";
import { TMDB } from "./tmdb.js?v=__BUILD__";
import { checkFilms } from "./check.js?v=__BUILD__";
import { loadChannel4List, channel4Matcher } from "./channel4.js?v=__BUILD__";
import { availableRows, duplicateRows, formatResultsText } from "./results.js?v=__BUILD__";
import { renderResults } from "./render.js?v=__BUILD__";
import * as storage from "./storage.js?v=__BUILD__";

const $ = (id) => document.getElementById(id);
const els = {
  form: $("form"), key: $("key"), file: $("file"), go: $("go"), forget: $("forget"),
  bar: $("bar"), error: $("error"), summary: $("summary"), saved: $("saved"), results: $("results"),
  actions: $("actions"), share: $("share"), copy: $("copy"), version: $("version"),
};

let shareText = "";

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
}

function showError(message) {
  els.error.textContent = message;
  els.summary.textContent = "";
}

function showResults(rows, total, note = "") {
  renderResults(els.results, rows);
  const duplicates = duplicateRows(rows).length;
  const dupNote = duplicates > 0 ? ` ${duplicates} ${duplicates === 1 ? "is" : "are"} on more than one service, so appear${duplicates === 1 ? "s" : ""} in several lists (marked "Duplicate").` : "";
  els.summary.textContent = `${availableRows(rows).length} of ${total} films are included on your services.${dupNote}${note}`;
  shareText = formatResultsText(rows, total);
  els.share.hidden = !navigator.share;
  els.actions.hidden = false;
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

async function runCheck() {
  clearOutput();
  setBusy(true);
  try {
    const token = els.key.value.trim();
    storage.saveApiKey(token);
    const films = await getFilms();

    els.bar.max = films.length;
    els.bar.value = 0;
    // Channel 4's own list of what it can play, so films it merely lists don't show up. Without it, trust TMDB.
    const channel4 = await loadChannel4List();
    const playable = channel4 ? { "Channel 4": channel4Matcher(channel4) } : {};
    const note = channel4 ? "" : " Couldn't load Channel 4's list of playable films, so some Channel 4 films may not be playable.";
    const rows = await checkFilms(films, createClient(token), SERVICES, (done, total) => {
      els.bar.value = done;
      els.summary.textContent = `Checking ${done} / ${total}…`;
    }, undefined, playable);
    showResults(rows, films.length, note);
  } catch (error) {
    showError(error.message || String(error));
  } finally {
    setBusy(false);
  }
}

// ---- Buttons --------------------------------------------------------------

async function shareResults() {
  els.error.textContent = "";
  try {
    // Text only: with a title too, the Mac share sheet treats it as a second item ("2 Images").
    await navigator.share({ text: shareText });
  } catch (error) {
    if (error && error.name === "AbortError") return; // the share sheet was closed without sharing
    // Some browsers offer sharing and then refuse it, so fall back to the clipboard.
    // InvalidStateError means the browser thinks an earlier share is still open; reloading clears that.
    const name = (error && error.name) || "unknown error";
    const problem = name === "InvalidStateError"
      ? "The browser thinks your last share is still open (reload the page to share again)"
      : `Couldn't open the share sheet (${name})`;
    try {
      await copyText(shareText);
      els.error.textContent = `${problem}, so the results were copied instead. Paste them wherever you like.`;
    } catch {
      els.error.textContent = `${problem}. Try Copy as text.`;
    }
  }
}

async function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
  else copyWithTextarea(text);
}

async function copyResults() {
  try {
    await copyText(shareText);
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
els.share.addEventListener("click", shareResults);
els.copy.addEventListener("click", copyResults);

// With a saved key and a saved watchlist, check straight away (lookups are cached, so refreshes are quick).
if (els.key.value.trim() && storage.loadSavedWatchlist()) els.form.requestSubmit();
