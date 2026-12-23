import test from "node:test";
import assert from "node:assert";
import { slugify, serviceLinks, safeTmdbLink } from "../../docs/js/links.js";
import { groupByService, sortRows, availableRows, duplicateRows, alsoOn, formatResultsText } from "../../docs/js/results.js";
import { SERVICES, SERVICE_NOTES } from "../../docs/js/services.js";

test("slugify", () => {
  assert.strictEqual(slugify("Drive-Away Dolls"), "drive-away-dolls");
  assert.strictEqual(slugify("The Bride!"), "the-bride");
  assert.strictEqual(slugify("Honey Don't!"), "honey-dont");
  assert.strictEqual(slugify("Amélie"), "amelie");
  assert.strictEqual(slugify("Fast & Furious"), "fast-and-furious");
  assert.strictEqual(slugify("!!!"), "");
});

test("every service has a search link, with the title URI-encoded", () => {
  for (const service of Object.keys(SERVICES)) {
    const { main } = serviceLinks(service, "Hello, World & Co");
    assert.match(main, /^https:\/\//, service);
  }
  assert.strictEqual(serviceLinks("Netflix", "Hello, World & Co").main, "https://www.netflix.com/search?q=Hello%2C%20World%20%26%20Co");
  assert.strictEqual(serviceLinks("Nope", "Heat"), null);
});

test("MUBI gets a search link and a caveat note", () => {
  assert.deepStrictEqual(serviceLinks("MUBI", "Perfect Days"), {
    main: "https://mubi.com/en/search/films?query=Perfect%20Days",
    fallback: null,
  });
  assert.match(SERVICE_NOTES["MUBI"], /isn't on the service|aren't on the service/);
  assert.deepStrictEqual(Object.keys(SERVICE_NOTES).filter((s) => !(s in SERVICES)), [], "notes only for known services");
});

test("the share text carries a service's caveat note", () => {
  const rows = [{ film: { title: "Perfect Days", year: 2023, uri: "" }, found: true, services: ["MUBI"], details: [], link: null }];
  const text = formatResultsText(rows, 1);
  assert.ok(text.includes("MUBI (1)\n(" + SERVICE_NOTES["MUBI"] + ")\n- Perfect Days (2023)"), text);
});

test("Channel 4 links straight to the programme page, with a search fallback", () => {
  assert.deepStrictEqual(serviceLinks("Channel 4", "Drive-Away Dolls"), {
    main: "https://www.channel4.com/programmes/drive-away-dolls",
    fallback: { label: "Search Channel 4", url: "https://www.channel4.com/search?q=Drive-Away%20Dolls" },
  });
});

test("Sky Cinema goes via JustWatch, with a JustWatch search fallback", () => {
  assert.deepStrictEqual(serviceLinks("Sky Cinema", "Bring Her Back"), {
    main: "https://www.justwatch.com/uk/movie/bring-her-back",
    fallback: { label: "Search JustWatch", url: "https://www.justwatch.com/uk/search?q=Bring%20Her%20Back" },
  });
});

test("a title with no usable slug falls back to the search link alone", () => {
  assert.deepStrictEqual(serviceLinks("Channel 4", "!!!"), {
    main: "https://www.channel4.com/search?q=!!!",
    fallback: null,
  });
  assert.strictEqual(serviceLinks("Netflix", "Heat").fallback, null);
});

test("safeTmdbLink only trusts themoviedb.org links", () => {
  assert.strictEqual(safeTmdbLink("https://www.themoviedb.org/movie/1/watch"), "https://www.themoviedb.org/movie/1/watch");
  assert.strictEqual(safeTmdbLink("https://evil.example/x"), null);
  assert.strictEqual(safeTmdbLink("https://www.themoviedb.org.evil.example/x"), null);
  assert.strictEqual(safeTmdbLink("javascript:alert(1)"), null);
  assert.strictEqual(safeTmdbLink(undefined), null);
});

const rows = [
  { film: { title: "Heat", year: 1995, uri: "https://boxd.it/aaa" }, found: true, services: ["BBC iPlayer", "Netflix"], details: [], link: null },
  { film: { title: "Alien", year: null, uri: "" }, found: true, services: ["Netflix"], details: [], link: null },
  { film: { title: "Nothing", year: 2000, uri: "" }, found: true, services: [], details: [], link: null },
  { film: { title: "Unknown", year: 2001, uri: "" }, found: false, services: [], details: [], link: null },
];

test("groupByService orders services like SERVICES, sorts films by title and drops empty services", () => {
  const groups = groupByService(rows);
  assert.deepStrictEqual(groups.map((g) => g.service), ["BBC iPlayer", "Netflix"]);
  assert.deepStrictEqual(groups[1].items.map((r) => r.film.title), ["Alien", "Heat"]);
  assert.strictEqual(availableRows(rows).length, 2);
});

test("formatResultsText lists films by service and leaves out unmatched films and links", () => {
  const text = formatResultsText(rows, 4);
  assert.strictEqual(
    text,
    [
      "Films from my watchlist included on UK streaming (2 of 4)",
      "", "BBC iPlayer (1)", "- Heat (1995) [also on Netflix]",
      "", "Netflix (2)", "- Alien", "- Heat (1995) [also on BBC iPlayer]",
      "", "1 film is on more than one service, so listed more than once.",
      "", "Availability from JustWatch via TMDB.",
    ].join("\n"),
  );
  assert.ok(!text.includes("boxd.it") && !text.includes("Nothing") && !text.includes("Unknown"));
});

test("alsoOn and duplicateRows spot films on more than one service", () => {
  const heat = rows[0];
  assert.deepStrictEqual(alsoOn(heat, "Netflix"), ["BBC iPlayer"]);
  assert.deepStrictEqual(alsoOn(heat, "BBC iPlayer"), ["Netflix"]);
  assert.deepStrictEqual(alsoOn(rows[1], "Netflix"), []);
  assert.deepStrictEqual(duplicateRows(rows).map((r) => r.film.title), ["Heat"]);
});

test("groupByService ignores a leading The when sorting titles", () => {
  const film = (title) => ({ film: { title, year: null, uri: "" }, found: true, services: ["Netflix"], details: [], link: null });
  const groups = groupByService([film("The Thing"), film("Alien"), film("The Abyss"), film("Heat"), film("Theory of Everything")]);
  assert.deepStrictEqual(groups[0].items.map((r) => r.film.title), ["The Abyss", "Alien", "Heat", "Theory of Everything", "The Thing"]);
});

test("sortRows orders by runtime (shortest first, unknown last, ties by title) or by title, without changing the input", () => {
  const film = (title, runtime) => ({ film: { title }, runtime });
  const input = [film("Heat", 170), film("Unknown", null), film("The Thing", 109), film("Alien", 117), film("Brick", 109)];
  const titles = (by) => sortRows(input, by).map((r) => r.film.title);
  assert.deepStrictEqual(titles("runtime"), ["Brick", "The Thing", "Alien", "Heat", "Unknown"]);
  assert.deepStrictEqual(titles("title"), ["Alien", "Brick", "Heat", "The Thing", "Unknown"]);
  assert.strictEqual(input[0].film.title, "Heat");
});
