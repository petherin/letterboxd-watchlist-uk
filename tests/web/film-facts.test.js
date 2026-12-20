import test from "node:test";
import assert from "node:assert";
import { TMDB } from "../../docs/js/tmdb.js";
import { checkFilms } from "../../docs/js/check.js";
import { formatRuntime, filmFacts, formatResultsText } from "../../docs/js/results.js";
import { SERVICES } from "../../docs/js/services.js";

const json = (data) => ({ status: 200, ok: true, json: async () => data });

function fakeFetch(log = []) {
  return async (url) => {
    const u = new URL(url);
    log.push(u.pathname + u.search);
    if (u.pathname === "/3/search/movie") return json({ results: [{ id: 1, release_date: "1995-12-15", poster_path: "/heat.jpg" }] });
    if (u.pathname === "/3/movie/1")
      return json({
        runtime: 170,
        overview: "  A crew of thieves and the detective hunting them.  ",
        credits: {
          cast: [{ name: "Val Kilmer", order: 2 }, { name: "Al Pacino", order: 0 }, { name: "Robert De Niro", order: 1 }, { name: "Jon Voight", order: 3 }],
          crew: [{ name: "Michael Mann", job: "Director" }, { name: "Art Linson", job: "Producer" }],
        },
      });
    return json({ results: { GB: { flatrate: [{ provider_name: "Netflix" }] } } });
  };
}

test("formatRuntime", () => {
  assert.strictEqual(formatRuntime(118), "1h 58m");
  assert.strictEqual(formatRuntime(120), "2h");
  assert.strictEqual(formatRuntime(45), "45m");
  for (const none of [0, null, undefined, NaN]) assert.strictEqual(formatRuntime(none), "");
});

test("runtime, director and the top three billed stars come from one request, and are cached", async () => {
  const log = [];
  const client = new TMDB("abc", { fetchImpl: fakeFetch(log) });
  const [row] = await checkFilms([{ title: "Heat", year: 1995 }], client, SERVICES);
  assert.strictEqual(row.runtime, 170);
  assert.deepStrictEqual(row.directors, ["Michael Mann"]);
  assert.deepStrictEqual(row.stars, ["Al Pacino", "Robert De Niro", "Val Kilmer"]);
  assert.strictEqual(row.overview, "A crew of thieves and the detective hunting them.");
  assert.strictEqual(log.filter((p) => p.startsWith("/3/movie/1?")).length, 1);
  assert.ok(log.some((p) => p.includes("append_to_response=credits")));
  const calls = log.length;
  await checkFilms([{ title: "Heat", year: 1995 }], client, SERVICES);
  assert.strictEqual(log.length, calls, "a second run is served from the cache");
});

test("an older cache without film details still works", () => {
  assert.deepStrictEqual(new TMDB("abc", { cache: { ids: {}, providers: {}, posters: {} } }).cache.details, {});
});

test("filmFacts and the shared text include what is known and skip what isn't", () => {
  const row = { film: { title: "Heat", year: 1995 }, services: ["Netflix"], runtime: 170, directors: ["Michael Mann"], stars: ["Al Pacino", "Robert De Niro"] };
  assert.deepStrictEqual(filmFacts(row), ["2h 50m", "Directed by Michael Mann", "Starring Al Pacino, Robert De Niro"]);
  assert.deepStrictEqual(filmFacts({ runtime: null, directors: [], stars: [] }), []);
  assert.ok(formatResultsText([row], 1).includes("- Heat (1995) · 2h 50m · Directed by Michael Mann · Starring Al Pacino, Robert De Niro"));
});

test("film details saved before synopses existed are fetched again once", async () => {
  const log = [];
  const cache = { ids: { "Heat|1995": 1 }, providers: {}, posters: { 1: "/heat.jpg" }, details: { 1: { runtime: 170, directors: [], stars: [] } } };
  const client = new TMDB("abc", { fetchImpl: fakeFetch(log), cache });
  const [row] = await checkFilms([{ title: "Heat", year: 1995 }], client, SERVICES);
  assert.strictEqual(row.overview, "A crew of thieves and the detective hunting them.");
  const calls = log.length;
  await checkFilms([{ title: "Heat", year: 1995 }], client, SERVICES);
  assert.strictEqual(log.length, calls);
});
