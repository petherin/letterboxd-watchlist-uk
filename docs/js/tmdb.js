// A small TMDB client: film search and UK watch providers, with an optional cache the caller persists.

import { REGION } from "./services.js?v=__BUILD__";

const API = "https://api.themoviedb.org/3";
const PROVIDER_TTL_MS = 24 * 3600 * 1000; // availability changes, so re-check daily
const RECS_TTL_MS = 7 * 24 * 3600 * 1000; // similar-film lists change slowly
const MAX_ATTEMPTS = 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class TMDBError extends Error {}

export class TMDB {
  /**
   * @param token  v4 read access token (starts "eyJ") or v3 API key
   * @param cache  { ids, providers, recs } from an earlier run (same shape as `client.cache`)
   * @param onSave called by save(), so the caller can persist `client.cache`
   */
  constructor(token, { fetchImpl, cache, onSave } = {}) {
    this.token = token.trim();
    this.fetch = fetchImpl || ((...args) => globalThis.fetch(...args));
    this.cache = { ids: {}, providers: {}, recs: {}, ...cache };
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
    if (year) {
      const closeInYear = results.find((r) => {
        const released = parseInt((r.release_date || "").slice(0, 4), 10);
        return !isNaN(released) && Math.abs(released - year) <= 1;
      });
      if (closeInYear) return closeInYear.id;
    }
    return results[0].id;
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

  /**
   * Films TMDB says are similar to this one (first page), as [{ id, title, year, rating, votes }], cached for a week.
   * Stored as compact arrays because the cache lives in localStorage.
   */
  async recommendations(movieId) {
    const hit = this.cache.recs[movieId];
    if (hit && Date.now() - hit.at < RECS_TTL_MS) return hit.data.map(unpackRec);
    const { results } = await this.get(`/movie/${movieId}/recommendations`);
    const data = (results || []).map((r) => [
      r.id, r.title || "", parseInt((r.release_date || "").slice(0, 4), 10) || null, r.vote_average || 0, r.vote_count || 0,
    ]);
    this.cache.recs[movieId] = { at: Date.now(), data };
    return data.map(unpackRec);
  }
}

const unpackRec = ([id, title, year, rating, votes]) => ({ id, title, year, rating, votes });
