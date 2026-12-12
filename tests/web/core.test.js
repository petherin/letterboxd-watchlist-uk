// Run with: node --test tests/web/core.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../../docs/core.js");

const CSV = 'Date,Name,Year,Letterboxd URI\r\n2024-01-01,Heat,1995,https://boxd.it/aaa\r\n2024-01-02,"Hello, ""World""",,https://boxd.it/bbb\r\n2024-01-03,,2000,x\r\n';

test("parseWatchlist handles quotes, CRLF, missing year and empty names", () => {
  assert.deepStrictEqual(C.parseWatchlist(CSV), [
    { title: "Heat", year: 1995, uri: "https://boxd.it/aaa" },
    { title: 'Hello, "World"', year: null, uri: "https://boxd.it/bbb" },
  ]);
});

test("parseWatchlist rejects other CSVs", () => {
  assert.throws(() => C.parseWatchlist("a,b\n1,2\n"), /Name column/);
});

test("matchServices ignores rent/buy and orders results", () => {
  const entry = {
    flatrate: [{ provider_name: "Netflix" }, { provider_name: "Disney Plus" }],
    free: [{ provider_name: "BBC iPlayer" }],
    ads: [{ provider_name: "Channel 4" }],
    rent: [{ provider_name: "Apple TV" }],
    buy: [{ provider_name: "Paramount Plus" }],
  };
  assert.deepStrictEqual(C.matchServices(entry), ["BBC iPlayer", "Channel 4", "Disney+", "Netflix"]);
  assert.deepStrictEqual(C.matchServices(undefined), []);
});

// Minimal zip writer (method 0 = stored, 8 = deflate) so no binary fixtures are needed.
function makeZip(entries, method) {
  const zlib = require("node:zlib");
  const parts = [], central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const raw = Buffer.from(content), nameB = Buffer.from(name);
    const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameB.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameB.length, 28); ch.writeUInt32LE(offset, 42);
    parts.push(lh, nameB, data); central.push(ch, nameB);
    offset += 30 + nameB.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  const out = Buffer.concat([...parts, cd, end]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test("matchServices ignores add-on channels that need an extra subscription", () => {
  const entry = { flatrate: [
    { provider_name: "Paramount Plus Apple TV Channel" },
    { provider_name: "Starz Amazon Channel" },
    { provider_name: "MGM Plus Amazon Channel" },
    { provider_name: "Netflix Kids" },
  ] };
  assert.deepStrictEqual(C.matchServices(entry), []);
});

test("readZipText reads deflated and stored entries", async () => {
  for (const method of [8, 0]) {
    const zip = makeZip([["ratings.csv", "x,y\n"], ["watchlist.csv", CSV]], method);
    assert.strictEqual(C.parseWatchlist(await C.readZipText(zip)).length, 2, "method " + method);
  }
  await assert.rejects(C.readZipText(makeZip([["ratings.csv", "x"]], 0)), /No watchlist.csv/);
});

function fakeFetch(log) {
  return async (url) => {
    const u = new URL(url);
    log.push(u.pathname);
    const json = (data, status = 200) => ({ status, ok: status < 400, json: async () => data });
    if (u.pathname === "/3/search/movie") {
      const q = u.searchParams.get("query");
      if (q === "Unknown") return json({ results: [] });
      return json({ results: [{ id: q === "Heat" ? 1 : 2, release_date: "1995-12-15" }] });
    }
    if (u.pathname === "/3/movie/1/watch/providers")
      return json({ results: { GB: { link: "https://www.themoviedb.org/movie/1-heat/watch?locale=GB", flatrate: [{ provider_name: "Netflix" }] } } });
    return json({ results: {} });
  };
}

test("checkFilms: matches, no-provider films, unknowns, and caching", async () => {
  const log = [];
  const client = new C.TMDB("abc", { fetchImpl: fakeFetch(log) });
  const films = [{ title: "Heat", year: 1995 }, { title: "Other", year: 1995 }, { title: "Unknown", year: 2001 }];
  const rows = await C.checkFilms(films, client, "GB", C.SERVICES);
  assert.deepStrictEqual(rows.map((r) => r.services), [["Netflix"], [], null]);
  assert.strictEqual(rows[0].link, "https://www.themoviedb.org/movie/1-heat/watch?locale=GB");
  assert.strictEqual(rows[1].link, null);
  const calls = log.length;
  await C.checkFilms(films, client, "GB", C.SERVICES);
  assert.strictEqual(log.length, calls, "second run should be served from cache");
});

test("TMDB sends bearer token for v4 tokens and api_key for v3 keys", async () => {
  const seen = [];
  const f = async (url, opts) => { seen.push([url, opts.headers]); return { status: 200, ok: true, json: async () => ({ results: [] }) }; };
  await new C.TMDB("eyJabc", { fetchImpl: f }).get("/x");
  await new C.TMDB("plainkey", { fetchImpl: f }).get("/x");
  assert.strictEqual(seen[0][1].Authorization, "Bearer eyJabc");
  assert.ok(!seen[0][0].includes("api_key"));
  assert.ok(seen[1][0].includes("api_key=plainkey"));
});

test("401 gives a helpful error", async () => {
  const f = async () => ({ status: 401, ok: false, json: async () => ({}) });
  await assert.rejects(new C.TMDB("bad", { fetchImpl: f }).get("/x"), /rejected the API key/);
});

test("serviceSearchUrl encodes titles and only applies to GB", () => {
  assert.strictEqual(C.serviceSearchUrl("Netflix", "Hello, World & Co", "GB"),
    "https://www.netflix.com/search?q=Hello%2C%20World%20%26%20Co");
  assert.strictEqual(C.serviceSearchUrl("Netflix", "Heat", "US"), null);
  assert.strictEqual(C.serviceSearchUrl("Nope", "Heat", "GB"), null);
  for (const s of Object.keys(C.SERVICES)) assert.match(C.serviceSearchUrl(s, "Heat", "GB"), /^https:\/\//, s);
});

test("safeTmdbLink only trusts themoviedb.org links", () => {
  assert.strictEqual(C.safeTmdbLink("https://www.themoviedb.org/movie/1/watch"), "https://www.themoviedb.org/movie/1/watch");
  assert.strictEqual(C.safeTmdbLink("https://evil.example/x"), null);
  assert.strictEqual(C.safeTmdbLink("javascript:alert(1)"), null);
  assert.strictEqual(C.safeTmdbLink(undefined), null);
});

test("matchDetails reports which TMDB provider name and bucket matched", () => {
  const entry = { free: [{ provider_name: "Channel 4" }], flatrate: [{ provider_name: "Netflix" }], rent: [{ provider_name: "Disney Plus" }] };
  assert.deepStrictEqual(C.matchDetails(entry), [
    { service: "Channel 4", provider: "Channel 4", bucket: "free" },
    { service: "Netflix", provider: "Netflix", bucket: "flatrate" },
  ]);
});

test("slugify and Channel 4 direct links", () => {
  assert.strictEqual(C.slugify("Drive-Away Dolls"), "drive-away-dolls");
  assert.strictEqual(C.slugify("The Bride!"), "the-bride");
  assert.strictEqual(C.slugify("Honey Don't!"), "honey-dont");
  assert.strictEqual(C.slugify("Amélie"), "amelie");
  assert.strictEqual(C.slugify("Fast & Furious"), "fast-and-furious");
  assert.strictEqual(C.serviceDirectUrl("Channel 4", "Drive-Away Dolls", "GB"), "https://www.channel4.com/programmes/drive-away-dolls");
  assert.strictEqual(C.serviceDirectUrl("Channel 4", "Drive-Away Dolls", "US"), null);
  assert.strictEqual(C.serviceDirectUrl("Netflix", "Heat", "GB"), null);
  assert.strictEqual(C.serviceDirectUrl("Channel 4", "!!!", "GB"), null);
});

test("Sky Cinema goes via JustWatch", () => {
  assert.strictEqual(C.serviceDirectUrl("Sky Cinema", "Bring Her Back", "GB"), "https://www.justwatch.com/uk/movie/bring-her-back");
  assert.strictEqual(C.serviceSearchUrl("Sky Cinema", "Bring Her Back", "GB"), "https://www.justwatch.com/uk/search?q=Bring%20Her%20Back");
  assert.strictEqual(C.serviceSearchLabel("Sky Cinema"), "Search JustWatch");
  assert.strictEqual(C.serviceSearchLabel("Channel 4"), "Search Channel 4");
});

test("formatResultsText lists films by service and leaves out unmatched films and links", () => {
  const rows = [
    { film: { title: "Heat", year: 1995, uri: "https://boxd.it/aaa" }, services: ["Netflix", "BBC iPlayer"] },
    { film: { title: "Alien", year: null, uri: "" }, services: ["Netflix"] },
    { film: { title: "Nothing", year: 2000, uri: "" }, services: [] },
    { film: { title: "Unknown", year: 2001, uri: "" }, services: null },
  ];
  const text = C.formatResultsText(rows, 4, "GB");
  assert.strictEqual(text, [
    "Films from my watchlist included on UK streaming (2 of 4)",
    "", "BBC iPlayer (1)", "- Heat (1995)",
    "", "Netflix (2)", "- Alien", "- Heat (1995)",
    "", "Availability from JustWatch via TMDB.",
  ].join("\n"));
  assert.ok(!text.includes("boxd.it") && !text.includes("Nothing") && !text.includes("Unknown"));
});

test("index.html keeps a strict CSP and has no inline scripts", () => {
  const html = fs.readFileSync(path.join(__dirname, "../../docs/index.html"), "utf8");
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1];
  assert.ok(csp, "CSP meta tag missing");
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /connect-src https:\/\/api\.themoviedb\.org(;|$)/);
  assert.ok(!/unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "inline <script> would be blocked by the CSP");
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "inline event handler would be blocked by the CSP");
});
