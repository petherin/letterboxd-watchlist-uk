import test from "node:test";
import assert from "node:assert";

function useFakeStorage(initial = {}) {
  const data = { ...initial };
  globalThis.localStorage = {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
  return data;
}

const storage = await import("../../docs/js/storage.js");

test("api key, watchlist and cache round-trip", () => {
  useFakeStorage();
  assert.strictEqual(storage.getApiKey(), "");
  storage.saveApiKey("abc");
  assert.strictEqual(storage.getApiKey(), "abc");

  assert.strictEqual(storage.loadSavedWatchlist(), null);
  storage.saveWatchlist([{ title: "Heat", year: 1995, uri: "" }]);
  const saved = storage.loadSavedWatchlist();
  assert.deepStrictEqual(saved.films, [{ title: "Heat", year: 1995, uri: "" }]);
  assert.ok(typeof saved.savedAt === "number");

  assert.strictEqual(storage.loadTmdbCache(), undefined);
  storage.saveTmdbCache({ ids: { "Heat|1995": 1 }, providers: {} });
  assert.deepStrictEqual(storage.loadTmdbCache(), { ids: { "Heat|1995": 1 }, providers: {} });
});

test("forgetEverything clears all three", () => {
  const data = useFakeStorage();
  storage.saveApiKey("abc");
  storage.saveWatchlist([{ title: "Heat", year: 1995, uri: "" }]);
  storage.saveTmdbCache({ ids: {}, providers: {} });
  storage.forgetEverything();
  assert.deepStrictEqual(data, {});
});

test("corrupt or empty saved data is treated as nothing saved", () => {
  useFakeStorage({ "wl-uk-films": "{not json", "wl-uk-cache": "also not json" });
  assert.strictEqual(storage.loadSavedWatchlist(), null);
  assert.strictEqual(storage.loadTmdbCache(), undefined);
  useFakeStorage({ "wl-uk-films": JSON.stringify({ savedAt: 1, films: [] }) });
  assert.strictEqual(storage.loadSavedWatchlist(), null);
});

test("nothing throws when storage is unavailable", () => {
  globalThis.localStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  assert.strictEqual(storage.getApiKey(), "");
  storage.saveApiKey("x");
  storage.saveWatchlist([]);
  storage.forgetEverything();
  assert.strictEqual(storage.loadSavedWatchlist(), null);
});
