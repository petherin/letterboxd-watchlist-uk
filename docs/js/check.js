// Checking a whole watchlist against TMDB.

import { matchDetails } from "./services.js?v=__BUILD__";
import { safeTmdbLink } from "./links.js?v=__BUILD__";

const DEFAULT_CONCURRENCY = 6;

/** Run `fn` over `items`, at most `limit` at a time, keeping results in order. */
export async function mapWithLimit(items, limit, fn, onEachDone) {
  const results = new Array(items.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
      if (onEachDone) onEachDone(++done, items.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * One result per film:
 *   { film, id, found, services, details, link }
 * `found` is false when TMDB doesn't know the film. Otherwise `services` lists the services that
 * include it (possibly none), `details` says which TMDB provider/bucket matched, `link` is TMDB's page.
 */
async function checkFilm(film, client, services) {
  const movieId = await client.findMovieId(film.title, film.year);
  if (movieId == null) return { film, id: null, found: false, services: [], details: [], link: null };
  const entry = await client.regionProviders(movieId);
  const details = matchDetails(entry, services);
  return { film, id: movieId, found: true, services: details.map((d) => d.service), details, link: safeTmdbLink(entry.link) };
}

export async function checkFilms(films, client, services, onProgress, concurrency = DEFAULT_CONCURRENCY) {
  const rows = await mapWithLimit(films, concurrency, (film) => checkFilm(film, client, services), onProgress);
  client.save();
  return rows;
}
