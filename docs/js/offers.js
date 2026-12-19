// Sign-up offers for a service, read from offers.json. The best one that is valid today is shown; if none is, nothing is.

import { SERVICES } from "./services.js?v=__BUILD__";

const DAY_MS = 24 * 3600 * 1000;
const MAX_AGE_DAYS = 60; // an offer nobody has re-checked for this long is no longer trusted, so it disappears

const isHttps = (url) => /^https:\/\//.test(url || "");
const startOfDay = (iso) => Date.parse(`${iso}T00:00:00Z`);
const endOfDay = (iso) => Date.parse(`${iso}T23:59:59Z`);

/**
 * Valid today: it has text, was checked within MAX_AGE_DAYS, has started and hasn't ended, and is open to everyone
 * (offers for students and so on are not picked, as most people can't use them).
 */
export function isActive(offer, now = Date.now()) {
  if (!offer || typeof offer.text !== "string" || !offer.text.trim()) return false;
  if (offer.audience && offer.audience !== "everyone") return false;
  const checked = startOfDay(offer.checked);
  if (isNaN(checked) || now - checked > MAX_AGE_DAYS * DAY_MS) return false;
  if (offer.from && !(now >= startOfDay(offer.from))) return false;
  if (offer.until && !(now <= endOfDay(offer.until))) return false;
  return true;
}

/** The best valid offer: the longest free trial, then the lowest monthly price. Null if there is none. */
export function bestOffer(offers, now = Date.now()) {
  const valid = (Array.isArray(offers) ? offers : []).filter((offer) => isActive(offer, now));
  valid.sort((a, b) => (b.freeDays || 0) - (a.freeDays || 0) || (a.monthlyPrice ?? Infinity) - (b.monthlyPrice ?? Infinity));
  if (valid.length === 0) return null;
  const { text, links } = valid[0];
  return { text: text.trim(), links: (Array.isArray(links) ? links : []).filter((l) => l && l.label && isHttps(l.url)) };
}

/** { service: { text, links } } for each of our services that has a valid offer. */
export function offersByService(data, now = Date.now(), services = SERVICES) {
  const result = {};
  for (const service of Object.keys(services)) {
    const offer = bestOffer(data && data[service], now);
    if (offer) result[service] = offer;
  }
  return result;
}

/** Fetch offers.json from this site. Any problem (offline, missing, malformed) just means no offers. */
export async function loadOffers(now = Date.now(), fetchImpl = (...args) => globalThis.fetch(...args)) {
  try {
    const response = await fetchImpl("offers.json?v=__BUILD__", { cache: "no-cache" });
    if (!response.ok) return {};
    return offersByService(await response.json(), now);
  } catch {
    return {};
  }
}
