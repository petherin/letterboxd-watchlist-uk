// Copies Channel 4's list of films it can play right now into docs/data/channel4.json.
// Run by .github/workflows/channel4.yml every day (needs `playwright` with Chromium installed).
// Usage: node scripts/update-channel4.mjs [output-file]

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const URL = "https://www.channel4.com/categories/film";
const OUT = process.argv[2] || "docs/data/channel4.json";
const MIN_FILMS = 20; // fewer than this means the scrape went wrong, so never publish it

/** Parts of one film tile: its heading, its accessible label ("Heat (1995). (1995) Pacino, De Niro…") and link. */
export function parseTile({ href, heading, label }) {
  const slug = (String(href).match(/\/programmes\/([^/?#]+)/) || [])[1];
  const title = String(heading || "").trim();
  if (!slug || !title) return null;
  const rest = String(label || "").startsWith(title) ? String(label).slice(title.length) : String(label || "");
  const year = (rest.match(/\((\d{4})\)/) || title.match(/\((\d{4})\)\s*$/) || [])[1];
  return { title: title.replace(/\s*\(\d{4}\)\s*$/, ""), year: year ? Number(year) : null, slug };
}

async function scrape() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "en-GB" });
    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 60000 });
    // The cookie banner can appear a few seconds late and then blocks clicks, so wait for it, reject, and clear it.
    const banner = page.locator("#cookie-consent-banner");
    await banner.waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
    const reject = banner.getByRole("button", { name: /reject/i }).first();
    if (await reject.isVisible().catch(() => false)) await reject.evaluate((el) => el.click()).catch(() => {});
    await page.evaluate(() => document.getElementById("cookie-consent-banner")?.remove());

    const expected = Number(((await page.locator("body").innerText()).match(/\((\d+)\s+shows?\)/) || [])[1]) || null;
    const count = () => page.locator('a[href*="/programmes/"]').count();

    for (let i = 0; i < 60; i++) {
      const more = page.getByRole("button", { name: /show more/i });
      if (!(await more.isVisible().catch(() => false))) break;
      const before = await count();
      await more.evaluate((el) => el.click()); // a plain click can be blocked by an overlay; this can't
      await page.waitForFunction(
        ([sel, n]) => document.querySelectorAll(sel).length > n,
        ['a[href*="/programmes/"]', before],
        { timeout: 15000 },
      ).catch(() => {});
      if ((await count()) === before) break;
    }

    const tiles = await page.$$eval('a[href*="/programmes/"]', (links) =>
      links.map((a) => ({
        href: a.getAttribute("href"),
        heading: (a.querySelector("h3") || {}).textContent,
        label: a.getAttribute("aria-label") || a.innerText,
      })),
    );
    return { tiles, expected };
  } finally {
    await browser.close();
  }
}

async function main() {
  const { tiles, expected } = await scrape();
  const bySlug = new Map();
  for (const tile of tiles) {
    const film = parseTile(tile);
    if (film && !bySlug.has(film.slug)) bySlug.set(film.slug, film);
  }
  const films = [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  console.log(`Found ${films.length} films (page says ${expected ?? "unknown"}).`);

  if (films.length < MIN_FILMS || (expected && films.length < expected * 0.9)) {
    console.error("Too few films found, so the list was not updated.");
    process.exit(1);
  }

  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch { /* first run */ }
  if (previous && JSON.stringify(previous.films) === JSON.stringify(films)) {
    console.log("No change.");
    return;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), source: URL, films }, null, 1) + "\n");
  console.log("Updated " + OUT);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) await main();
