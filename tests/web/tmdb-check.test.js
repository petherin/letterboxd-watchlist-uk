import test from "node:test";
import assert from "node:assert";
import { TMDB } from "../../docs/js/tmdb.js";
import { checkFilms } from "../../docs/js/check.js";
import { SERVICES } from "../../docs/js/services.js";

function json(data, status = 200) {
  return { status, ok: status < 400, json: async () => data };
}

function fakeFetch(log) {
  return async (url) => {
    const u = new URL(url);
    log.push(u.pathname);
    if (u.pathname === "/3/search/movie") {
      const q = u.searchParams.get("query");
      if (q === "Unknown") return json({ results: [] });
      return json({ results: [{ id: q === "Heat" ? 1 : 2, release_date: "1995-12-15" }] });
    }
    if (u.pathname === "/3/movie/1/watch/providers")
      return json({
        results: {
          GB: { link: "https://www.themoviedb.org/movie/1-heat/watch?locale=GB", flatrate: [{ provider_name: "Netflix" }] },
          US: { flatrate: [{ provider_name: "Disney Plus" }] },
        },
      });
    return json({ results: {} });
  };
}

test("checkFilms: matches, films with no service, unknown films, and caching", async () => {
  const log = [];
  const client = new TMDB("abc", { fetchImpl: fakeFetch(log) });
  const films = [{ title: "Heat", year: 1995 }, { title: "Other", year: 1995 }, { title: "Unknown", year: 2001 }];

  const rows = await checkFilms(films, client, SERVICES);
  assert.deepStrictEqual(rows.map((r) => [r.found, r.services]), [[true, ["Netflix"]], [true, []], [false, []]]);
  assert.strictEqual(rows[0].link, "https://www.themoviedb.org/movie/1-heat/watch?locale=GB");
  assert.strictEqual(rows[0].details[0].provider, "Netflix");
  assert.strictEqual(rows[1].link, null);
  assert.deepStrictEqual(rows.map((r) => r.film), films, "results stay in the same order as the films");

  const calls = log.length;
  await checkFilms(films, client, SERVICES);
  assert.strictEqual(log.length, calls, "a second run should be served from the cache");
});

test("checkFilms reports progress and saves the cache once", async () => {
  let saves = 0;
  const client = new TMDB("abc", { fetchImpl: fakeFetch([]), onSave: () => saves++ });
  const progress = [];
  await checkFilms([{ title: "Heat", year: 1995 }, { title: "Other", year: 1995 }], client, SERVICES, (d, t) => progress.push([d, t]), 1);
  assert.deepStrictEqual(progress, [[1, 2], [2, 2]]);
  assert.strictEqual(saves, 1);
});

test("an earlier cache is reused", async () => {
  const log = [];
  const first = new TMDB("abc", { fetchImpl: fakeFetch(log) });
  await checkFilms([{ title: "Heat", year: 1995 }], first, SERVICES);
  const calls = log.length;
  const second = new TMDB("abc", { fetchImpl: fakeFetch(log), cache: JSON.parse(JSON.stringify(first.cache)) });
  await checkFilms([{ title: "Heat", year: 1995 }], second, SERVICES);
  assert.strictEqual(log.length, calls);
});

test("searchMovie prefers a result within a year of the watchlist year, and retries without the year", async () => {
  const seen = [];
  const f = async (url) => {
    const u = new URL(url);
    seen.push(u.searchParams.get("year"));
    if (u.searchParams.get("year")) return json({ results: [] }); // nothing for that exact year
    return json({ results: [{ id: 10, release_date: "1980-01-01" }, { id: 11, release_date: "2001-06-01" }] });
  };
  assert.strictEqual(await new TMDB("abc", { fetchImpl: f }).findMovieId("Thing", 2002), 11);
  assert.deepStrictEqual(seen, ["2002", null]);
});

test("TMDB sends a bearer token for v4 tokens and api_key for v3 keys", async () => {
  const seen = [];
  const f = async (url, opts) => { seen.push([url, opts.headers]); return json({ results: [] }); };
  await new TMDB("eyJabc", { fetchImpl: f }).get("/x");
  await new TMDB("plainkey", { fetchImpl: f }).get("/x");
  assert.strictEqual(seen[0][1].Authorization, "Bearer eyJabc");
  assert.ok(!seen[0][0].includes("api_key"));
  assert.ok(seen[1][0].includes("api_key=plainkey"));
});

test("a 401 gives a helpful error and other failures are reported", async () => {
  await assert.rejects(new TMDB("bad", { fetchImpl: async () => json({}, 401) }).get("/x"), /rejected the API key/);
  await assert.rejects(new TMDB("k", { fetchImpl: async () => json({}, 500) }).get("/x"), /TMDB error 500/);
});
