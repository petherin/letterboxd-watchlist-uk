import test from "node:test";
import assert from "node:assert";
import { TMDB } from "../../docs/js/tmdb.js";
import { checkFilms } from "../../docs/js/check.js";
import { posterUrl } from "../../docs/js/links.js";
import { SERVICES } from "../../docs/js/services.js";

const json = (data) => ({ status: 200, ok: true, json: async () => data });

function fakeFetch(log = []) {
  return async (url) => {
    const u = new URL(url);
    log.push(u.pathname);
    if (u.pathname === "/3/search/movie") {
      const q = u.searchParams.get("query");
      return json({ results: [{ id: q === "Heat" ? 1 : q === "Nopic" ? 3 : 2, release_date: "1995-12-15", poster_path: q === "Heat" ? "/heat.jpg" : null }] });
    }
    if (u.pathname === "/3/movie/3") return json({ poster_path: "/late.png" });
    if (u.pathname.endsWith("/watch/providers")) return json({ results: { GB: { flatrate: [{ provider_name: "Netflix" }] } } });
    return json({});
  };
}

test("posterUrl only builds an address from a plain poster file name", () => {
  assert.strictEqual(posterUrl("/abc_DEF-1.jpg"), "https://image.tmdb.org/t/p/w92/abc_DEF-1.jpg");
  assert.strictEqual(posterUrl("/abc.png", "w185"), "https://image.tmdb.org/t/p/w185/abc.png");
  for (const bad of [null, undefined, "", "abc.jpg", "/a/b.jpg", "//evil.example/x.jpg", "/x.jpg?y=1", "https://evil.example/x.jpg", "/x.svg"])
    assert.strictEqual(posterUrl(bad), null, String(bad));
});

test("the poster comes from the search, with no extra lookup, and is cached", async () => {
  const log = [];
  const client = new TMDB("abc", { fetchImpl: fakeFetch(log) });
  const [row] = await checkFilms([{ title: "Heat", year: 1995 }], client, SERVICES);
  assert.strictEqual(row.poster, "/heat.jpg");
  assert.ok(!log.includes("/3/movie/1"), "no separate poster request");
});

test("a film remembered from before posters existed is looked up once, and only if it is on a service", async () => {
  const log = [];
  const client = new TMDB("abc", { fetchImpl: fakeFetch(log), cache: { ids: { "Nopic|1995": 3 }, providers: {} } });
  const films = [{ title: "Nopic", year: 1995 }];
  assert.strictEqual((await checkFilms(films, client, SERVICES))[0].poster, "/late.png");
  const calls = log.length;
  await checkFilms(films, client, SERVICES);
  assert.strictEqual(log.length, calls, "second run is cached");
});

test("a search that says a film has no poster is believed", async () => {
  const log = [];
  const client = new TMDB("abc", { fetchImpl: fakeFetch(log) });
  assert.strictEqual((await checkFilms([{ title: "Nopic", year: 1995 }], client, SERVICES))[0].poster, null);
  assert.ok(!log.includes("/3/movie/3"));
});

test("films on no service, or not found, get no poster lookup", async () => {
  const log = [];
  const f = async (url) => {
    const u = new URL(url);
    log.push(u.pathname);
    if (u.pathname === "/3/search/movie") return json({ results: u.searchParams.get("query") === "None" ? [] : [{ id: 5, release_date: "1995-01-01" }] });
    return json({ results: { GB: { flatrate: [] } } });
  };
  const rows = await checkFilms([{ title: "Elsewhere", year: 1995 }, { title: "None", year: 1995 }], new TMDB("abc", { fetchImpl: f }), SERVICES);
  assert.deepStrictEqual(rows.map((r) => r.poster), [null, null]);
  assert.ok(!log.includes("/3/movie/5"));
});

test("an old cache without posters still works", () => {
  assert.deepStrictEqual(new TMDB("abc", { cache: { ids: {}, providers: {} } }).cache.posters, {});
});
