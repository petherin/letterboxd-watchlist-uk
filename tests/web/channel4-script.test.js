import test from "node:test";
import assert from "node:assert";

// The scraper imports playwright at the top, which isn't a dependency of the site, so load just its parser.
const source = (await import("node:fs")).readFileSync(new URL("../../scripts/update-channel4.mjs", import.meta.url), "utf8");
const body = source.match(/export function parseTile[\s\S]*?\n}\n/)[0].replace("export ", "");
const parseTile = new Function(`${body}; return parseTile;`)();

test("parseTile reads slug, title and year from a film tile", () => {
  assert.deepStrictEqual(
    parseTile({ href: "https://www.channel4.com/programmes/heat-1995?intcmp=x", heading: "Heat (1995)", label: "Heat (1995). (1995) Pacino, De Niro, Kilmer and Voight star" }),
    { title: "Heat", year: 1995, slug: "heat-1995" },
  );
  assert.deepStrictEqual(
    parseTile({ href: "/programmes/the-snowman?x=1", heading: "The Snowman", label: "The Snowman. Animated adaptation of Raymond Briggs' tale" }),
    { title: "The Snowman", year: null, slug: "the-snowman" },
  );
  assert.deepStrictEqual(
    parseTile({ href: "/programmes/127-hours", heading: "127 Hours", label: "127 Hours. (2010) Danny Boyle's fact-based drama." }),
    { title: "127 Hours", year: 2010, slug: "127-hours" },
  );
  assert.strictEqual(parseTile({ href: "/categories/film", heading: "Film", label: "" }), null);
});
