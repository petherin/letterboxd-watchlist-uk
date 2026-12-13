// Which streaming services we look for, how TMDB names them, and matching a film's TMDB listing against them.

export const REGION = "GB";

// Display name -> aliases for the provider name TMDB uses (lowercase; TMDB renames things now and then).
export const SERVICES = {
  "BBC iPlayer": ["bbc iplayer"],
  "ITVX": ["itvx", "itv hub", "itv player"],
  "Channel 4": ["channel 4", "all 4", "4od"],
  "Sky Cinema": ["sky cinema", "sky go", "now cinema"],
  "Disney+": ["disney plus", "disney+"],
  "Apple TV": ["apple tv plus", "apple tv+", "apple tv"],
  "Amazon Prime": ["amazon prime video", "amazon prime video with ads", "prime video"],
  // The plan names are Paramount+'s own tiers (JustWatch lists them in some regions); the "... Amazon/Apple TV Channel" add-ons are not.
  "Paramount+": ["paramount plus", "paramount+", "paramount plus premium", "paramount plus basic with ads"],
  "Netflix": ["netflix", "netflix standard with ads", "netflix basic with ads"],
  "MUBI": ["mubi"],
};

// Shown with a service's results when its data needs a caveat.
export const SERVICE_NOTES = {
  "MUBI": "MUBI adds and removes a film every day, and its own search can list films that aren't on the service right now. Check a film is currently available before you plan to watch it.",
};

// TMDB buckets that mean "no payment beyond a subscription". "rent" and "buy" are deliberately left out.
const INCLUDED_BUCKETS = ["flatrate", "free", "ads"];

const normalise = (name) => String(name || "").trim().toLowerCase().replace(/\s+/g, " ");

function aliasLookup(services) {
  const lookup = new Map();
  for (const [display, aliases] of Object.entries(services))
    for (const alias of aliases) lookup.set(normalise(alias), display);
  return lookup;
}

/**
 * Which of our services include this film, and which TMDB provider name and bucket said so.
 * Add-on channels (e.g. "Starz Amazon Channel") have their own names, so they never match.
 */
export function matchDetails(regionEntry, services = SERVICES) {
  const lookup = aliasLookup(services);
  const found = new Map();
  for (const bucket of INCLUDED_BUCKETS)
    for (const provider of (regionEntry && regionEntry[bucket]) || []) {
      const service = lookup.get(normalise(provider.provider_name));
      if (service && !found.has(service)) found.set(service, { service, provider: provider.provider_name, bucket });
    }
  const order = Object.keys(services);
  return [...found.values()].sort((a, b) => order.indexOf(a.service) - order.indexOf(b.service));
}

export function matchServices(regionEntry, services = SERVICES) {
  return matchDetails(regionEntry, services).map((d) => d.service);
}
