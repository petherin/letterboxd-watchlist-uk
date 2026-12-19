// Suggesting films you might like: films TMDB calls similar to the ones on your watchlist, that are on your services.

import { matchDetails } from "./services.js?v=__BUILD__";
import { safeTmdbLink } from "./links.js?v=__BUILD__";
import { mapWithLimit } from "./check.js?v=__BUILD__";

const MIN_VOTES = 200; // ignore obscure entries with too few ratings to mean much
const MIN_RATING = 6;
const MAX_CANDIDATES = 80; // availability is checked for this many, best first
const MAX_RESULTS = 30;
const MAX_BECAUSE = 3;
const DEFAULT_CONCURRENCY = 6;

/**
 * Pick the best films to check availability for.
 * `seeds` are checked watchlist rows ({ film, id }); `recsBySeed` maps a seed's TMDB id to its similar films.
 * A film scores by how many watchlist films point at it. Films already on the watchlist are left out.
 * Returns [{ id, title, year, rating, because: [watchlist titles] }], best first.
 */
export function rankCandidates(seeds, recsBySeed, maxCandidates = MAX_CANDIDATES) {
  const onWatchlist = new Set(seeds.map((seed) => seed.id));
  const tally = new Map();
  for (const seed of seeds)
    for (const rec of recsBySeed.get(seed.id) || []) {
      if (onWatchlist.has(rec.id) || rec.votes < MIN_VOTES || rec.rating < MIN_RATING) continue;
      if (!tally.has(rec.id)) tally.set(rec.id, { ...rec, because: [] });
      tally.get(rec.id).because.push(seed.film.title);
    }
  return [...tally.values()]
    .sort((a, b) => b.because.length - a.because.length || b.rating - a.rating || a.title.localeCompare(b.title))
    .slice(0, maxCandidates);
}

/**
 * Recommendations that are included on one of our services, shaped like check results
 * ({ film, id, found, services, details, link }) plus `because`, the watchlist films that led to it.
 * `onProgress(phase, done, total)` is called with phase "similar" then "availability".
 */
export async function recommendFilms(rows, client, services, onProgress = () => {}, concurrency = DEFAULT_CONCURRENCY) {
  const seeds = rows.filter((row) => row.found && row.id != null);
  const recsBySeed = new Map();
  await mapWithLimit(seeds, concurrency, async (seed) => {
    recsBySeed.set(seed.id, await client.recommendations(seed.id));
  }, (done, total) => onProgress("similar", done, total));

  const candidates = rankCandidates(seeds, recsBySeed);
  const checked = await mapWithLimit(candidates, concurrency, async (candidate) => {
    const entry = await client.regionProviders(candidate.id);
    const details = matchDetails(entry, services);
    return {
      film: { title: candidate.title, year: candidate.year, uri: "" },
      id: candidate.id,
      found: true,
      services: details.map((d) => d.service),
      details,
      link: safeTmdbLink(entry.link),
      because: candidate.because.slice(0, MAX_BECAUSE),
      score: candidate.because.length,
    };
  }, (done, total) => onProgress("availability", done, total));
  client.save();
  return checked.filter((row) => row.services.length > 0).slice(0, MAX_RESULTS);
}
