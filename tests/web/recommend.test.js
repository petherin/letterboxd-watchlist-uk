import test from "node:test";
import assert from "node:assert";
import { TMDB } from "../../docs/js/tmdb.js";
import { rankCandidates, recommendFilms } from "../../docs/js/recommend.js";
import { SERVICES } from "../../docs/js/services.js";

const json = (data) => ({ status: 200, ok: true, json: async () => data });
const rec = (id, title, vote_average = 7.5, vote_count = 1000) => ({ id, title, release_date: "2000-01-01", vote_average, vote_count });

// Watchlist: Heat (id 1) and Ronin (id 2). Similar films: 10 comes from both, 11 only from Heat, 2 is already on the watchlist,
// 12 is too obscure, 13 is poorly rated, 14 is popular but on no service.
const SIMILAR = {
  1: [rec(10, "Collateral"), rec(11, "Thief"), rec(2, "Ronin"), rec(12, "Obscure", 8, 5), rec(14, "Elsewhere", 7.9)],
  2: [rec(10, "Collateral"), rec(13, "Dud", 3.1), rec(14, "Elsewhere", 7.9)],
};
const PROVIDERS = { 10: [{ provider_name: "Netflix" }], 11: [{ provider_name: "BBC iPlayer" }, { provider_name: "Netflix" }] };

function fakeFetch(log = []) {
  return async (url) => {
    const u = new URL(url);
    log.push(u.pathname);
    let m;
    if ((m = u.pathname.match(/^\/3\/movie\/(\d+)\/recommendations$/))) return json({ results: SIMILAR[m[1]] || [] });
    if ((m = u.pathname.match(/^\/3\/movie\/(\d+)\/watch\/providers$/)))
      return json({ results: { GB: { link: `https://www.themoviedb.org/movie/${m[1]}/watch`, flatrate: PROVIDERS[m[1]] || [] } } });
    return json({ results: [] });
  };
}

const watchlist = [
  { film: { title: "Heat", year: 1995 }, id: 1, found: true },
  { film: { title: "Ronin", year: 1998 }, id: 2, found: true },
  { film: { title: "Unknown", year: 2001 }, id: null, found: false },
];

test("rankCandidates scores by how many watchlist films point at a film, and drops watchlist, obscure and poorly rated films", () => {
  const seeds = watchlist.filter((r) => r.found);
  const recs = new Map(Object.entries(SIMILAR).map(([id, list]) => [Number(id), list.map((r) => ({ id: r.id, title: r.title, year: 2000, rating: r.vote_average, votes: r.vote_count }))]));
  const ranked = rankCandidates(seeds, recs);
  assert.deepStrictEqual(ranked.map((c) => c.title), ["Elsewhere", "Collateral", "Thief"]);
  assert.deepStrictEqual(ranked[1].because, ["Heat", "Ronin"]);
  assert.strictEqual(rankCandidates(seeds, recs, 1).length, 1);
});

test("recommendFilms keeps only films on our services, says why, and reports progress", async () => {
  const client = new TMDB("abc", { fetchImpl: fakeFetch() });
  const progress = [];
  const rows = await recommendFilms(watchlist, client, SERVICES, (phase, done, total) => progress.push([phase, done, total]), 1);
  assert.deepStrictEqual(rows.map((r) => [r.film.title, r.services]), [["Collateral", ["Netflix"]], ["Thief", ["BBC iPlayer", "Netflix"]]]);
  assert.deepStrictEqual(rows[0].because, ["Heat", "Ronin"]);
  assert.strictEqual(rows[0].link, "https://www.themoviedb.org/movie/10/watch");
  assert.deepStrictEqual(progress.filter((p) => p[0] === "similar"), [["similar", 1, 2], ["similar", 2, 2]]);
  assert.strictEqual(progress.filter((p) => p[0] === "availability").length, 3);
});

test("similar-film lookups are cached", async () => {
  const log = [];
  const client = new TMDB("abc", { fetchImpl: fakeFetch(log) });
  await recommendFilms(watchlist, client, SERVICES);
  const calls = log.length;
  const again = new TMDB("abc", { fetchImpl: fakeFetch(log), cache: JSON.parse(JSON.stringify(client.cache)) });
  await recommendFilms(watchlist, again, SERVICES);
  assert.strictEqual(log.length, calls);
});

test("an old cache without similar films still works", async () => {
  const client = new TMDB("abc", { fetchImpl: fakeFetch(), cache: { ids: {}, providers: {} } });
  assert.strictEqual((await client.recommendations(1)).length, 5);
});
