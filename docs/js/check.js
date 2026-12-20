// Checking a whole watchlist against TMDB.

import { matchDetails } from "./services.js?v=__BUILD__";
import { safeTmdbLink } from "./links.js?v=__BUILD__";

const DEFAULT_CONCURRENCY = 6;

/** Run `fn` over `items`, at most `limit` at a time, keeping results in order. */
async function mapWithLimit(items, limit, fn, onEachDone) {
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
 *   { film, found, services, details, link, poster, runtime, directors, stars, overview }
 * `found` is false when TMDB doesn't know the film. Otherwise `services` lists the services that
 * include it (possibly none), `details` says which TMDB provider/bucket matched, `link` is TMDB's page and
 * `poster`, `runtime` (minutes), `directors` and `stars` come from TMDB (only looked up for films that are on one of our services).
 */
async function checkFilm(film, client, services, playable) {
  const movieId = await client.findMovieId(film.title, film.year);
  if (movieId == null) return { film, found: false, services: [], details: [], link: null, poster: null, runtime: null, directors: [], stars: [], overview: "" };
  const entry = await client.regionProviders(movieId);
  // `playable` can veto a service for a film that TMDB lists but the service itself can't play.
  const details = matchDetails(entry, services).filter((d) => !playable[d.service] || playable[d.service](film));
  // Poster, length, director and stars are only looked up for films we're going to show.
  const info = details.length > 0 ? await client.details(movieId) : null;
  const poster = info ? await client.poster(movieId) : null;
  return {
    film, found: true, services: details.map((d) => d.service), details, link: safeTmdbLink(entry.link), poster,
    runtime: info ? info.runtime : null, directors: info ? info.directors : [], stars: info ? info.stars : [], overview: info ? info.overview : "",
  };
}

/** `playable` is optional: { "Channel 4": (film) => boolean } drops a service from films it returns false for. */
export async function checkFilms(films, client, services, onProgress, concurrency = DEFAULT_CONCURRENCY, playable = {}) {
  const rows = await mapWithLimit(films, concurrency, (film) => checkFilm(film, client, services, playable), onProgress);
  client.save();
  return rows;
}
