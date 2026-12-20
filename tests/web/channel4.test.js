import test from "node:test";
import assert from "node:assert";
import { titleKey, channel4Matcher, loadChannel4List } from "../../docs/js/channel4.js";
import { checkFilms } from "../../docs/js/check.js";
import { TMDB } from "../../docs/js/tmdb.js";
import { SERVICES } from "../../docs/js/services.js";

const list = {
  films: [
    { title: "Heat", year: 1995, slug: "heat-1995" },
    { title: "The Quiet Girl", year: 2022, slug: "the-quiet-girl" },
    { title: "Amélie", year: null, slug: "amelie" },
  ],
};

test("titleKey ignores case, accents, punctuation and a trailing year", () => {
  assert.strictEqual(titleKey("Heat (1995)"), "heat");
  assert.strictEqual(titleKey("Amélie"), "amelie");
  assert.strictEqual(titleKey("Fast & Furious"), "fast and furious");
  assert.strictEqual(titleKey("Honey Don't!"), "honey dont");
});

test("channel4Matcher only accepts films on the list, allowing a year out by one", () => {
  const playable = channel4Matcher(list);
  assert.ok(playable({ title: "Heat", year: 1995 }));
  assert.ok(playable({ title: "The Quiet Girl", year: 2023 }));
  assert.ok(playable({ title: "Amelie", year: 2001 }), "no year on the list's side means title alone decides");
  assert.ok(!playable({ title: "Infinity Pool", year: 2023 }));
  assert.ok(!playable({ title: "Heat", year: 1986 }), "same title, different film");
});

test("loadChannel4List returns null when it can't be loaded or is empty", async () => {
  const reply = (body, ok = true) => async () => ({ ok, json: async () => body });
  assert.deepStrictEqual(await loadChannel4List(reply(list)), list);
  assert.strictEqual(await loadChannel4List(reply(list, false)), null);
  assert.strictEqual(await loadChannel4List(reply({ films: [] })), null);
  assert.strictEqual(await loadChannel4List(async () => { throw new Error("offline"); }), null);
});

test("checkFilms drops Channel 4 for films it lists but can't play, keeping other services", async () => {
  const providers = { GB: { ads: [{ provider_name: "Channel 4" }], flatrate: [{ provider_name: "Netflix" }] } };
  const fetchImpl = async (url) => {
    const u = new URL(url);
    const json = (data) => ({ status: 200, ok: true, json: async () => data });
    if (u.pathname === "/3/search/movie") return json({ results: [{ id: u.searchParams.get("query") === "Heat" ? 1 : 2, release_date: "2000-01-01" }] });
    return json({ results: providers });
  };
  const client = new TMDB("abc", { fetchImpl });
  const films = [{ title: "Heat", year: 1995 }, { title: "Infinity Pool", year: 2023 }];
  const withList = await checkFilms(films, client, SERVICES, undefined, undefined, { "Channel 4": channel4Matcher(list) });
  assert.deepStrictEqual(withList.map((r) => r.services), [["Channel 4", "Netflix"], ["Netflix"]]);
  const without = await checkFilms(films, client, SERVICES);
  assert.deepStrictEqual(without.map((r) => r.services), [["Channel 4", "Netflix"], ["Channel 4", "Netflix"]]);
});
