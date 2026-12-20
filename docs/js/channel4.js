// Which films Channel 4 can actually play right now. TMDB only says a film is *listed* there, and listings
// can be films that have no episode to watch, so a daily GitHub Action copies Channel 4's own film list into
// data/channel4.json and we check results against it.

export const CHANNEL4_LIST_URL = "data/channel4.json";

/** "Heat (1995)" / "Amélie" / "Fast & Furious" -> a plain key for comparing titles. */
export function titleKey(title) {
  return String(title)
    .replace(/\s*\(\d{4}\)\s*$/, "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

/** Turns the published list into a function: is this watchlist film playable on Channel 4 right now? */
export function channel4Matcher(list) {
  const byTitle = new Map();
  for (const entry of list.films) {
    const key = titleKey(entry.title);
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(entry.year);
  }
  return (film) => {
    const years = byTitle.get(titleKey(film.title));
    if (!years) return false;
    // Same title, different film (remakes): when both years are known they must be within a year of each other.
    return years.some((year) => !year || !film.year || Math.abs(year - film.year) <= 1);
  };
}

/** The list from this site, or null when it can't be loaded or doesn't look right (then Channel 4 results are left as TMDB gave them). */
export async function loadChannel4List(fetchImpl = (...args) => globalThis.fetch(...args)) {
  try {
    const response = await fetchImpl(CHANNEL4_LIST_URL, { cache: "no-cache" });
    if (!response.ok) return null;
    const list = await response.json();
    return Array.isArray(list.films) && list.films.length > 0 ? list : null;
  } catch {
    return null;
  }
}
