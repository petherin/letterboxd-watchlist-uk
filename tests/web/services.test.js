import test from "node:test";
import assert from "node:assert";
import { matchDetails, matchServices } from "../../docs/js/services.js";

test("matchServices ignores rent and buy, and orders results like SERVICES", () => {
  const entry = {
    flatrate: [{ provider_name: "Netflix" }, { provider_name: "Disney Plus" }],
    free: [{ provider_name: "BBC iPlayer" }],
    ads: [{ provider_name: "Channel 4" }],
    rent: [{ provider_name: "Apple TV" }],
    buy: [{ provider_name: "Paramount Plus" }],
  };
  assert.deepStrictEqual(matchServices(entry), ["BBC iPlayer", "Channel 4", "Disney+", "Netflix"]);
  assert.deepStrictEqual(matchServices(undefined), []);
  assert.deepStrictEqual(matchServices({}), []);
});

test("matchServices ignores add-on channels that need an extra subscription", () => {
  const entry = {
    flatrate: [
      { provider_name: "Paramount Plus Apple TV Channel" },
      { provider_name: "Starz Amazon Channel" },
      { provider_name: "MGM Plus Amazon Channel" },
      { provider_name: "Netflix Kids" },
    ],
  };
  assert.deepStrictEqual(matchServices(entry), []);
});

test("matchDetails reports which TMDB provider name and bucket matched", () => {
  const entry = {
    free: [{ provider_name: "Channel 4" }],
    flatrate: [{ provider_name: "Netflix" }],
    rent: [{ provider_name: "Disney Plus" }],
  };
  assert.deepStrictEqual(matchDetails(entry), [
    { service: "Channel 4", provider: "Channel 4", bucket: "free" },
    { service: "Netflix", provider: "Netflix", bucket: "flatrate" },
  ]);
});

test("MUBI matches its own listing but not the MUBI Amazon Channel add-on", () => {
  assert.deepStrictEqual(matchServices({ flatrate: [{ provider_name: "MUBI" }] }), ["MUBI"]);
  assert.deepStrictEqual(matchServices({ flatrate: [{ provider_name: "MUBI Amazon Channel" }] }), []);
});

test("Paramount+ plan names match, but its Amazon and Apple TV channel add-ons do not", () => {
  for (const name of ["Paramount Plus", "Paramount Plus Premium", "Paramount Plus Basic with Ads"])
    assert.deepStrictEqual(matchServices({ flatrate: [{ provider_name: name }] }), ["Paramount+"], name);
  for (const name of ["Paramount+ Amazon Channel", "Paramount Plus Apple TV Channel"])
    assert.deepStrictEqual(matchServices({ flatrate: [{ provider_name: name }] }), [], name);
});

test("matching ignores case and extra spaces in provider names", () => {
  assert.deepStrictEqual(matchServices({ flatrate: [{ provider_name: "  BBC   iPlayer " }] }), ["BBC iPlayer"]);
});
