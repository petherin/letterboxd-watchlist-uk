"""Which streaming services we care about, and how TMDB names them.

TMDB's watch-provider data comes from JustWatch. Names occasionally change
(e.g. "Apple TV Plus" became "Apple TV"), so each service lists aliases.
Run `watchlist-uk --list-providers` to see the exact names TMDB uses for
your region and add any that are missing.
"""

from __future__ import annotations

import re

# Display name -> normalised TMDB provider-name aliases.
SERVICES: dict[str, list[str]] = {
    "BBC iPlayer": ["bbc iplayer"],
    "ITVX": ["itvx", "itv hub", "itv player"],
    "Channel 4": ["channel 4", "all 4", "4od"],
    "Sky Cinema": ["sky cinema", "sky go", "now cinema"],
    "Disney+": ["disney plus", "disney+"],
    "Apple TV": ["apple tv plus", "apple tv+", "apple tv"],
    "Amazon Prime": ["amazon prime video", "amazon prime video with ads", "prime video"],
    "Paramount+": ["paramount plus", "paramount+"],
    "Netflix": ["netflix", "netflix standard with ads", "netflix basic with ads"],
}

# TMDB availability buckets that mean "no extra payment beyond a subscription".
# "rent" and "buy" are deliberately excluded.
INCLUDED_BUCKETS = ("flatrate", "free", "ads")


def normalise(name: str) -> str:
    return re.sub(r"\s+", " ", name.strip().lower())


def _alias_lookup(services: dict[str, list[str]]) -> dict[str, str]:
    return {normalise(a): display for display, aliases in services.items() for a in aliases}


def match_services(
    region_entry: dict, services: dict[str, list[str]] | None = None
) -> list[str]:
    """Given TMDB's `results[<region>]` dict, return matching service display names."""
    services = services or SERVICES
    lookup = _alias_lookup(services)
    found: list[str] = []
    for bucket in INCLUDED_BUCKETS:
        for provider in region_entry.get(bucket, []) or []:
            display = lookup.get(normalise(provider.get("provider_name", "")))
            if display and display not in found:
                found.append(display)
    order = list(services)
    return sorted(found, key=order.index)
