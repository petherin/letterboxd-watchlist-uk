// Turning check results into groups and into a plain-text summary.

import { SERVICES, SERVICE_NOTES } from "./services.js?v=__BUILD__";

const byTitle = (a, b) => a.film.title.localeCompare(b.film.title);

/** Rows that at least one of our services includes. */
export const availableRows = (rows) => rows.filter((r) => r.services.length > 0);

/** [{ service, items }] in the order of SERVICES, films sorted by title, empty services left out. */
export function groupByService(rows, services = SERVICES) {
  return Object.keys(services)
    .map((service) => ({ service, items: rows.filter((r) => r.services.includes(service)).sort(byTitle) }))
    .filter((group) => group.items.length > 0);
}

/**
 * Plain text for sharing: film titles only, so no key, file, links or account details leave the device.
 */
export function formatResultsText(rows, total) {
  const lines = [`Films from my watchlist included on UK streaming (${availableRows(rows).length} of ${total})`];
  for (const { service, items } of groupByService(rows)) {
    lines.push("", `${service} (${items.length})`);
    if (SERVICE_NOTES[service]) lines.push(`(${SERVICE_NOTES[service]})`);
    for (const { film } of items) lines.push(`- ${film.year ? `${film.title} (${film.year})` : film.title}`);
  }
  lines.push("", "Availability from JustWatch via TMDB.");
  return lines.join("\n");
}
