// Where each film's link goes. All UK sites.

/** "Drive-Away Dolls" -> "drive-away-dolls", "The Bride!" -> "the-bride", "Amélie" -> "amelie". */
export function slugify(title) {
  return String(title)
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// Best-effort search pages on each service. They take the title, already URI-encoded.
const SEARCH_URLS = {
  "BBC iPlayer": (q) => "https://www.bbc.co.uk/iplayer/search?q=" + q,
  "ITVX": (q) => "https://www.itv.com/watch/search?q=" + q,
  "Channel 4": (q) => "https://www.channel4.com/search?q=" + q,
  // Sky's and NOW's own search pages didn't work, so Sky Cinema goes via JustWatch, which links through to them.
  "Sky Cinema": (q) => "https://www.justwatch.com/uk/search?q=" + q,
  "Disney+": (q) => "https://www.disneyplus.com/search?q=" + q,
  "Apple TV": (q) => "https://tv.apple.com/gb/search?term=" + q,
  "Amazon Prime": (q) => "https://www.amazon.co.uk/s?i=instant-video&k=" + q,
  "Paramount+": (q) => "https://www.paramountplus.com/gb/search/?q=" + q,
  "Netflix": (q) => "https://www.netflix.com/search?q=" + q,
  // Untested guess at MUBI's search address. MUBI's search also lists films that have left the service.
  "MUBI": (q) => "https://mubi.com/en/search/films?query=" + q,
};

// Direct film pages, where the address follows the title. They take the title's slug.
const DIRECT_URLS = {
  "Channel 4": (slug) => "https://www.channel4.com/programmes/" + slug,
  "Sky Cinema": (slug) => "https://www.justwatch.com/uk/movie/" + slug,
};

// What the fallback search link says, when it isn't just "Search <service>".
const SEARCH_LABELS = { "Sky Cinema": "Search JustWatch" };

/**
 * The links for a film listed under a service:
 *   main     - where the title links (the film's page if we can guess it, otherwise a search)
 *   fallback - a search link to show as well when `main` is a guess, else null
 * Returns null for a service we have no links for.
 */
export function serviceLinks(service, title) {
  const buildSearch = SEARCH_URLS[service];
  if (!buildSearch) return null;
  const search = buildSearch(encodeURIComponent(title));
  const slug = slugify(title);
  const direct = slug && DIRECT_URLS[service] ? DIRECT_URLS[service](slug) : null;
  if (!direct) return { main: search, fallback: null };
  return { main: direct, fallback: { label: SEARCH_LABELS[service] || "Search " + service, url: search } };
}

/** TMDB's "where to watch" page for a film. Only links on themoviedb.org are trusted. */
export function safeTmdbLink(link) {
  return typeof link === "string" && /^https:\/\/www\.themoviedb\.org\//.test(link) ? link : null;
}

/** A TMDB poster image address from a poster file name, or null if it isn't a plain file name. */
export function posterUrl(path, size = "w92") {
  return /^\/[\w-]+\.(jpg|png)$/.test(path || "") ? `https://image.tmdb.org/t/p/${size}${path}` : null;
}
