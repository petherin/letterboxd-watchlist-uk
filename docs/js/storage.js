// What the site remembers on this device (browser localStorage). Every call is safe if storage is unavailable.

const KEYS = { apiKey: "wl-uk-key", tmdbCache: "wl-uk-cache", watchlist: "wl-uk-films" };

function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
function write(key, value) { try { localStorage.setItem(key, value); } catch { /* storage full or blocked */ } }
function remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
function readJson(key) { try { return JSON.parse(read(key) ?? "null"); } catch { return null; } }

export const getApiKey = () => read(KEYS.apiKey) || "";
export const saveApiKey = (key) => write(KEYS.apiKey, key);

/** { savedAt, films } or null if nothing usable is saved. */
export function loadSavedWatchlist() {
  const saved = readJson(KEYS.watchlist);
  return saved && Array.isArray(saved.films) && saved.films.length > 0 ? saved : null;
}
export const saveWatchlist = (films) => write(KEYS.watchlist, JSON.stringify({ savedAt: Date.now(), films }));

/** The TMDB client's cache from last time, or undefined. */
export const loadTmdbCache = () => readJson(KEYS.tmdbCache) || undefined;
export const saveTmdbCache = (cache) => write(KEYS.tmdbCache, JSON.stringify(cache));

export function forgetEverything() {
  for (const key of Object.values(KEYS)) remove(key);
}
