// Turning check results into groups and into a plain-text summary.

import { SERVICES, SERVICE_NOTES } from "./services.js?v=__BUILD__";

/** Title as used for ordering: a leading "The" is ignored, so "The Thing" sorts as "Thing". */
export const sortKey = (title) => title.replace(/^the\s+(?=\S)/i, "");

const byTitle = (a, b) =>
  sortKey(a.film.title).localeCompare(sortKey(b.film.title)) || a.film.title.localeCompare(b.film.title);

/** A copy of `rows` ordered by "title" or "runtime" (shortest first, unknown lengths last, ties by title). */
export function sortRows(rows, by = "title") {
  const length = (row) => (row.runtime > 0 ? row.runtime : Number.MAX_SAFE_INTEGER);
  return [...rows].sort(by === "runtime" ? (a, b) => length(a) - length(b) || byTitle(a, b) : byTitle);
}

/** 118 -> "1h 58m", 120 -> "2h", 45 -> "45m", unknown -> "". */
export function formatRuntime(minutes) {
  if (!(minutes > 0)) return "";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** What we know about a film besides its title, as short phrases: ["1h 58m", "Directed by X", "Starring A, B, C"]. */
export function filmFacts(row) {
  const directors = row.directors || [];
  const stars = row.stars || [];
  return [
    formatRuntime(row.runtime),
    directors.length > 0 ? `Directed by ${directors.join(", ")}` : "",
    stars.length > 0 ? `Starring ${stars.join(", ")}` : "",
  ].filter(Boolean);
}

/** Rows that at least one of our services includes. */
export const availableRows = (rows) => rows.filter((r) => r.services.length > 0);

/** [{ service, items }] in the order of SERVICES, films sorted by title, empty services left out. */
export function groupByService(rows, services = SERVICES) {
  return Object.keys(services)
    .map((service) => ({ service, items: sortRows(rows.filter((r) => r.services.includes(service))) }))
    .filter((group) => group.items.length > 0);
}

/** The other services (besides `service`) that include this film, in the order of SERVICES. */
export function alsoOn(row, service, services = SERVICES) {
  return Object.keys(services).filter((name) => name !== service && row.services.includes(name));
}

/** Rows that more than one of our services include. */
export const duplicateRows = (rows) => rows.filter((r) => r.services.length > 1);

/**
 * Plain text for sharing: film titles only, so no key, file, links or account details leave the device.
 */
export function formatResultsText(rows, total) {
  const lines = [`Films from my watchlist included on UK streaming (${availableRows(rows).length} of ${total})`];
  for (const { service, items } of groupByService(rows)) {
    lines.push("", `${service} (${items.length})`);
    if (SERVICE_NOTES[service]) lines.push(`(${SERVICE_NOTES[service]})`);
    for (const row of items) {
      const { film } = row;
      const others = alsoOn(row, service);
      const duplicate = others.length > 0 ? ` [also on ${others.join(", ")}]` : "";
      const facts = filmFacts(row).map((fact) => ` · ${fact}`).join("");
      lines.push(`- ${film.year ? `${film.title} (${film.year})` : film.title}${facts}${duplicate}`);
    }
  }
  const duplicates = duplicateRows(rows).length;
  if (duplicates > 0) lines.push("", `${duplicates} ${duplicates === 1 ? "film is" : "films are"} on more than one service, so listed more than once.`);
  lines.push("", "Availability from JustWatch via TMDB.");
  return lines.join("\n");
}
