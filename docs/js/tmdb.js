// A small TMDB client: film search and UK watch providers, with an optional cache the caller persists.

import { REGION } from "./services.js?v=__BUILD__";

const API = "https://api.themoviedb.org/3";
const PROVIDER_TTL_MS = 24 * 3600 * 1000; // availability changes, so re-check daily
const MAX_ATTEMPTS = 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class TMDBError extends Error {}

export class TMDB {
  /**
   * @param token  v4 read access token (starts "eyJ") or v3 API key
   * @param cache  { ids, providers, posters, details } from an earlier run (same shape as `client.cache`)
   * @param onSave called by save(), so the caller can persist `client.cache`
   */
  constructor(token, { fetchImpl, cache, onSave } = {}) {
    this.token = token.trim();
    this.fetch = fetchImpl || ((...args) => globalThis.fetch(...args));
    this.cache = { ids: {}, providers: {}, posters: {}, details: {}, ...cache };
    this.onSave = onSave || (() => {});
  }

  save() {
    this.onSave();
  }

  async get(path, params = {}) {
    const url = new URL(API + path);
    const headers = {};
    if (this.token.startsWith("eyJ")) headers.Authorization = "Bearer " + this.token;
    else url.searchParams.set("api_key", this.token);
    for (const [key, value] of Object.entries(params))
      if (value !== "" && value != null) url.searchParams.set(key, value);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const response = await this.fetch(url.toString(), { headers });
      if (response.status === 429) { await sleep(1000 * (attempt + 1)); continue; }
      if (response.status === 401) throw new TMDBError("TMDB rejected the API key. Check it and try again.");
      if (!response.ok) throw new TMDBError("TMDB error " + response.status);
      return response.json();
    }
    throw new TMDBError("TMDB rate limit persisted. Try again in a minute.");
  }

  /** TMDB id for a film, or null if TMDB doesn't know it. Remembered for good. */
  async findMovieId(title, year) {
    const key = `${title}|${year}`;
    if (!(key in this.cache.ids)) this.cache.ids[key] = await this.searchMovie(title, year);
    return this.cache.ids[key];
  }

  async searchMovie(title, year) {
    let { results } = await this.get("/search/movie", { query: title, year: year || "" });
    if (!results.length && year) ({ results } = await this.get("/search/movie", { query: title })); // year may be off
    if (!results.length) return null;
    let pick = results[0];
    if (year) {
      const closeInYear = results.find((r) => {
        const released = parseInt((r.release_date || "").slice(0, 4), 10);
        return !isNaN(released) && Math.abs(released - year) <= 1;
      });
      if (closeInYear) pick = closeInYear;
    }
    this.cache.posters[pick.id] = pick.poster_path || null; // the search already told us, so no extra lookup later
    return pick.id;
  }

  /**
   * { runtime, directors, stars, overview } for a film: minutes (or null), up to 3 directors, the 3 top-billed cast and TMDB's synopsis.
   * One request gets all of it (plus the poster if we don't have one yet). Remembered for good.
   */
  async details(movieId) {
    const known = this.cache.details[movieId];
    if (!known || !("overview" in known)) { // entries saved before synopses existed are fetched again once
      const data = await this.get(`/movie/${movieId}`, { append_to_response: "credits" });
      const credits = data.credits || {};
      const names = (people) => people.map((p) => p && p.name).filter((n) => typeof n === "string" && n);
      this.cache.details[movieId] = {
        runtime: data.runtime > 0 ? data.runtime : null,
        directors: names((credits.crew || []).filter((c) => c && c.job === "Director")).slice(0, 3),
        stars: names([...(credits.cast || [])].sort((a, b) => (a.order ?? 99) - (b.order ?? 99))).slice(0, 3),
        overview: typeof data.overview === "string" ? data.overview.trim().slice(0, 600) : "",
      };
      if (!(movieId in this.cache.posters)) this.cache.posters[movieId] = data.poster_path || null;
    }
    return this.cache.details[movieId];
  }

  /** The film's poster file name (like "/abc.jpg"), or null if it has none. Remembered for good. */
  async poster(movieId) {
    if (!(movieId in this.cache.posters)) await this.details(movieId);
    return this.cache.posters[movieId] ?? null;
  }

  /** TMDB's UK watch-provider entry for a film ({ flatrate, free, ads, rent, buy, link }), cached for a day. */
  async regionProviders(movieId) {
    const key = `${movieId}|${REGION}`;
    const hit = this.cache.providers[key];
    if (hit && Date.now() - hit.at < PROVIDER_TTL_MS) return hit.data;
    const { results } = await this.get(`/movie/${movieId}/watch/providers`);
    const data = (results || {})[REGION] || {};
    this.cache.providers[key] = { at: Date.now(), data };
    return data;
  }
}
