/* Core logic for the browser app. No DOM here, so it can be tested in Node. */
(function (root) {
  "use strict";

  // Display name -> normalised TMDB provider-name aliases (mirrors providers.py).
  const SERVICES = {
    "BBC iPlayer": ["bbc iplayer"],
    "ITVX": ["itvx", "itv hub", "itv player"],
    "Channel 4": ["channel 4", "all 4", "4od"],
    "Sky Cinema": ["sky cinema", "sky go", "now cinema"],
    "Disney+": ["disney plus", "disney+"],
    "Apple TV": ["apple tv plus", "apple tv+", "apple tv"],
    "Amazon Prime": ["amazon prime video", "amazon prime video with ads", "prime video"],
    "Paramount+": ["paramount plus", "paramount+"],
    "Netflix": ["netflix", "netflix standard with ads", "netflix basic with ads"],
  };
  // "rent" and "buy" are deliberately excluded.
  const INCLUDED = ["flatrate", "free", "ads"];
  const PROVIDER_TTL_MS = 24 * 3600 * 1000;

  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

  // Which of our services list this film as included, and which TMDB provider name and bucket said so.
  function matchDetails(regionEntry, services = SERVICES) {
    const lookup = new Map();
    for (const [display, aliases] of Object.entries(services))
      for (const a of aliases) lookup.set(norm(a), display);
    const found = new Map();
    for (const bucket of INCLUDED)
      for (const p of (regionEntry && regionEntry[bucket]) || []) {
        const d = lookup.get(norm(p.provider_name));
        if (d && !found.has(d)) found.set(d, { service: d, provider: p.provider_name, bucket });
      }
    const order = Object.keys(services);
    return [...found.values()].sort((x, y) => order.indexOf(x.service) - order.indexOf(y.service));
  }

  function matchServices(regionEntry, services = SERVICES) {
    return matchDetails(regionEntry, services).map((d) => d.service);
  }

  // ---- CSV -----------------------------------------------------------
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
    return rows;
  }

  function parseWatchlist(text) {
    const rows = parseCSV(text);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.trim());
    const iName = head.indexOf("Name"), iYear = head.indexOf("Year"), iUri = head.indexOf("Letterboxd URI");
    if (iName < 0) throw new Error("That doesn't look like a Letterboxd watchlist.csv (no Name column).");
    const films = [];
    for (const r of rows.slice(1)) {
      const title = (r[iName] || "").trim();
      if (!title) continue;
      const y = (r[iYear] || "").trim();
      films.push({ title, year: /^\d+$/.test(y) ? parseInt(y, 10) : null, uri: iUri >= 0 ? (r[iUri] || "").trim() : "" });
    }
    return films;
  }

  // ---- Zip (just enough to pull watchlist.csv out of the export) -------
  async function readZipText(buf, wanted = /(^|\/)watchlist\.csv$/i) {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--)
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("Not a valid zip file.");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (!wanted.test(name)) continue;
      const lNameLen = dv.getUint16(localOff + 26, true), lExtraLen = dv.getUint16(localOff + 28, true);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const data = new Uint8Array(buf, start, compSize);
      if (method === 0) return dec.decode(data);
      if (method !== 8) throw new Error("Unsupported zip compression.");
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return dec.decode(await new Response(stream).arrayBuffer());
    }
    throw new Error("No watchlist.csv found in that zip.");
  }

  // ---- TMDB ----------------------------------------------------------
  const API = "https://api.themoviedb.org/3";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  class TMDBError extends Error {}

  class TMDB {
    constructor(token, { fetchImpl, cache, onSave } = {}) {
      this.token = token.trim();
      this.fetch = fetchImpl || ((...a) => root.fetch(...a));
      this.cache = cache || { ids: {}, providers: {} };
      this.cache.ids = this.cache.ids || {};
      this.cache.providers = this.cache.providers || {};
      this.onSave = onSave || (() => {});
    }

    async get(path, params = {}) {
      const url = new URL(API + path);
      const headers = {};
      if (this.token.startsWith("eyJ")) headers.Authorization = "Bearer " + this.token;
      else url.searchParams.set("api_key", this.token);
      for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) url.searchParams.set(k, v);
      for (let attempt = 0; attempt < 4; attempt++) {
        const resp = await this.fetch(url.toString(), { headers });
        if (resp.status === 429) { await sleep(1000 * (attempt + 1)); continue; }
        if (resp.status === 401) throw new TMDBError("TMDB rejected the API key. Check it and try again.");
        if (!resp.ok) throw new TMDBError("TMDB error " + resp.status);
        return resp.json();
      }
      throw new TMDBError("TMDB rate limit persisted. Try again in a minute.");
    }

    async findMovieId(title, year) {
      const key = title + "|" + year;
      if (key in this.cache.ids) return this.cache.ids[key];
      let results = (await this.get("/search/movie", { query: title, year: year || "" })).results;
      if (!results.length && year) results = (await this.get("/search/movie", { query: title })).results;
      let id = null;
      if (results.length) {
        id = results[0].id;
        if (year) {
          const hit = results.find((r) => {
            const y = parseInt((r.release_date || "").slice(0, 4), 10);
            return !isNaN(y) && Math.abs(y - year) <= 1;
          });
          if (hit) id = hit.id;
        }
      }
      this.cache.ids[key] = id;
      return id;
    }

    async regionProviders(movieId, region) {
      const key = movieId + "|" + region;
      const hit = this.cache.providers[key];
      if (hit && Date.now() - hit.at < PROVIDER_TTL_MS) return hit.data;
      const data = ((await this.get(`/movie/${movieId}/watch/providers`)).results || {})[region] || {};
      this.cache.providers[key] = { at: Date.now(), data };
      return data;
    }
  }

  // Best-effort search pages on each service (UK sites). These land on search results for the title.
  const SEARCH_URLS = {
    "BBC iPlayer": (q) => "https://www.bbc.co.uk/iplayer/search?q=" + q,
    "ITVX": (q) => "https://www.itv.com/watch/search?q=" + q,
    "Channel 4": (q) => "https://www.channel4.com/search?q=" + q,
    // Sky/NOW search pages didn't work for the owner, so Sky Cinema goes via JustWatch (which links through to NOW/Sky).
    "Sky Cinema": (q) => "https://www.justwatch.com/uk/search?q=" + q,
    "Disney+": ["disney plus", "disney+"],
    "Apple TV": ["apple tv plus", "apple tv+", "apple tv"],
    "Amazon Prime": ["amazon prime video", "amazon prime video with ads", "prime video"],
    "Paramount+": ["paramount plus", "paramount+"],
    "Netflix": ["netflix", "netflix standard with ads", "netflix basic with ads"],
  };
  // "rent" and "buy" are deliberately excluded.
  const INCLUDED = ["flatrate", "free", "ads"];
  const PROVIDER_TTL_MS = 24 * 3600 * 1000;

  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

  // Which of our services list this film as included, and which TMDB provider name and bucket said so.
  function matchDetails(regionEntry, services = SERVICES) {
    const lookup = new Map();
    for (const [display, aliases] of Object.entries(services))
      for (const a of aliases) lookup.set(norm(a), display);
    const found = new Map();
    for (const bucket of INCLUDED)
      for (const p of (regionEntry && regionEntry[bucket]) || []) {
        const d = lookup.get(norm(p.provider_name));
        if (d && !found.has(d)) found.set(d, { service: d, provider: p.provider_name, bucket });
      }
    const order = Object.keys(services);
    return [...found.values()].sort((x, y) => order.indexOf(x.service) - order.indexOf(y.service));
  }

  function matchServices(regionEntry, services = SERVICES) {
    return matchDetails(regionEntry, services).map((d) => d.service);
  }

  // ---- CSV -----------------------------------------------------------
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
    return rows;
  }

  function parseWatchlist(text) {
    const rows = parseCSV(text);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.trim());
    const iName = head.indexOf("Name"), iYear = head.indexOf("Year"), iUri = head.indexOf("Letterboxd URI");
    if (iName < 0) throw new Error("That doesn't look like a Letterboxd watchlist.csv (no Name column).");
    const films = [];
    for (const r of rows.slice(1)) {
      const title = (r[iName] || "").trim();
      if (!title) continue;
      const y = (r[iYear] || "").trim();
      films.push({ title, year: /^\d+$/.test(y) ? parseInt(y, 10) : null, uri: iUri >= 0 ? (r[iUri] || "").trim() : "" });
    }
    return films;
  }

  // ---- Zip (just enough to pull watchlist.csv out of the export) -------
  async function readZipText(buf, wanted = /(^|\/)watchlist\.csv$/i) {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--)
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("Not a valid zip file.");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (!wanted.test(name)) continue;
      const lNameLen = dv.getUint16(localOff + 26, true), lExtraLen = dv.getUint16(localOff + 28, true);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const data = new Uint8Array(buf, start, compSize);
      if (method === 0) return dec.decode(data);
      if (method !== 8) throw new Error("Unsupported zip compression.");
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return dec.decode(await new Response(stream).arrayBuffer());
    }
    throw new Error("No watchlist.csv found in that zip.");
  }

  // ---- TMDB ----------------------------------------------------------
  const API = "https://api.themoviedb.org/3";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  class TMDBError extends Error {}

  class TMDB {
    constructor(token, { fetchImpl, cache, onSave } = {}) {
      this.token = token.trim();
      this.fetch = fetchImpl || ((...a) => root.fetch(...a));
      this.cache = cache || { ids: {}, providers: {} };
      this.cache.ids = this.cache.ids || {};
      this.cache.providers = this.cache.providers || {};
      this.onSave = onSave || (() => {});
    }

    async get(path, params = {}) {
      const url = new URL(API + path);
      const headers = {};
      if (this.token.startsWith("eyJ")) headers.Authorization = "Bearer " + this.token;
      else url.searchParams.set("api_key", this.token);
      for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) url.searchParams.set(k, v);
      for (let attempt = 0; attempt < 4; attempt++) {
        const resp = await this.fetch(url.toString(), { headers });
        if (resp.status === 429) { await sleep(1000 * (attempt + 1)); continue; }
        if (resp.status === 401) throw new TMDBError("TMDB rejected the API key. Check it and try again.");
        if (!resp.ok) throw new TMDBError("TMDB error " + resp.status);
        return resp.json();
      }
      throw new TMDBError("TMDB rate limit persisted. Try again in a minute.");
    }

    async findMovieId(title, year) {
      const key = title + "|" + year;
      if (key in this.cache.ids) return this.cache.ids[key];
      let results = (await this.get("/search/movie", { query: title, year: year || "" })).results;
      if (!results.length && year) results = (await this.get("/search/movie", { query: title })).results;
      let id = null;
      if (results.length) {
        id = results[0].id;
        if (year) {
          const hit = results.find((r) => {
            const y = parseInt((r.release_date || "").slice(0, 4), 10);
            return !isNaN(y) && Math.abs(y - year) <= 1;
          });
          if (hit) id = hit.id;
        }
      }
      this.cache.ids[key] = id;
      return id;
    }

    async regionProviders(movieId, region) {
      const key = movieId + "|" + region;
      const hit = this.cache.providers[key];
      if (hit && Date.now() - hit.at < PROVIDER_TTL_MS) return hit.data;
      const data = ((await this.get(`/movie/${movieId}/watch/providers`)).results || {})[region] || {};
      this.cache.providers[key] = { at: Date.now(), data };
      return data;
    }
  }

  // Best-effort search pages on each service (UK sites). These land on search results for the title.
  const SEARCH_URLS = {
    "BBC iPlayer": (q) => "https://www.bbc.co.uk/iplayer/search?q=" + q,
    "ITVX": (q) => "https://www.itv.com/watch/search?q=" + q,
    "Channel 4": (q) => "https://www.channel4.com/search?q=" + q,
    // Sky's own search address didn't work, and NOW/Sky film pages use IDs we can't build, so search Sky's programme pages and NOW via Google.
    "Sky Cinema": (q) => "https://www.google.com/search?q=%28site%3Asky.com%2Fwatch%2Fprogramme%20OR%20site%3Anowtv.com%29%20" + q,
    "Disney+": (q) => "https://www.disneyplus.com/search?q=" + q,
    "Apple TV": (q) => "https://tv.apple.com/gb/search?term=" + q,
    "Amazon Prime": (q) => "https://www.amazon.co.uk/s?i=instant-video&k=" + q,
    "Paramount+": (q) => "https://www.paramountplus.com/gb/search/?q=" + q,
    "Netflix": (q) => "https://www.netflix.com/search?q=" + q,
  };

  function serviceSearchUrl(service, title, region) {
    const build = SEARCH_URLS[service];
    if (!build || String(region || "").toUpperCase() !== "GB") return null;
    return build(encodeURIComponent(title));
  }

  // Lowercase, accent-free, hyphenated: "Drive-Away Dolls" -> "drive-away-dolls", "The Bride!" -> "the-bride".
  function slugify(title) {
    return String(title)
      .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/['\u2019]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  // Direct pages where the address pattern is known to work (checked by the owner for Channel 4; JustWatch seen in search results).
  const DIRECT_URLS = {
    "Channel 4": (title) => "https://www.channel4.com/programmes/" + slugify(title),
    // JustWatch UK film pages use the title slug (seen working for several films) and link through to NOW/Sky.
    "Sky Cinema": (title) => "https://www.justwatch.com/uk/movie/" + slugify(title),
  };

  const SEARCH_LABELS = { "Sky Cinema": "Search JustWatch" };
  function serviceSearchLabel(service) {
    return SEARCH_LABELS[service] || "Search " + service;
  }

  function serviceDirectUrl(service, title, region) {
    const build = DIRECT_URLS[service];
    const slug = build ? slugify(title) : "";
    if (!build || !slug || String(region || "").toUpperCase() !== "GB") return null;
    return build(title);
  }

  // TMDB's per-film "where to watch" page; only trust links on themoviedb.org.
  function safeTmdbLink(link) {
    return typeof link === "string" && /^https:\/\/www\.themoviedb\.org\//.test(link) ? link : null;
  }

  async function checkFilms(films, client, region, services, onProgress, concurrency = 6) {
    const results = new Array(films.length);
    let next = 0, done = 0;
    async function worker() {
      while (next < films.length) {
        const i = next++;
        const film = films[i];
        const id = await client.findMovieId(film.title, film.year);
        if (id == null) results[i] = null;
        else {
          const entry = await client.regionProviders(id, region);
          const details = matchDetails(entry, services);
          results[i] = { services: details.map((d) => d.service), details, link: safeTmdbLink(entry.link) };
        }
        if (onProgress) onProgress(++done, films.length);
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, films.length) }, worker));
    client.onSave();
    return films.map((film, i) => ({
      film,
      services: results[i] ? results[i].services : null,
      details: results[i] ? results[i].details : [],
      link: results[i] ? results[i].link : null,
    }));
  }

  const api = { SERVICES, INCLUDED, matchServices, matchDetails, parseCSV, parseWatchlist, readZipText, TMDB, TMDBError, checkFilms, serviceSearchUrl, serviceDirectUrl, serviceSearchLabel, slugify, safeTmdbLink };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WatchlistCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
