"""Render results as text, Markdown or CSV."""

from __future__ import annotations

import csv
import io

from .letterboxd import Film

Result = dict[Film, list[str]]  # film -> services it is included on


def by_service(results: Result, order: list[str]) -> dict[str, list[Film]]:
    grouped: dict[str, list[Film]] = {s: [] for s in order}
    for film, services in results.items():
        for s in services:
            grouped[s].append(film)
    return {s: sorted(f, key=lambda x: x.title.lower()) for s, f in grouped.items() if f}


def render_text(results: Result, order: list[str], total: int, missing: list[Film]) -> str:
    grouped = by_service(results, order)
    available = sum(1 for s in results.values() if s)
    lines = [f"{available} of {total} watchlist films are included on your services.\n"]
    for service, films in grouped.items():
        lines.append(f"{service} ({len(films)})")
        lines += [f"  - {f}" for f in films]
        lines.append("")
    if missing:
        lines.append(f"Could not match on TMDB ({len(missing)}):")
        lines += [f"  - {f}" for f in missing]
    return "\n".join(lines).rstrip() + "\n"


def render_markdown(results: Result, order: list[str], total: int, missing: list[Film]) -> str:
    grouped = by_service(results, order)
    available = sum(1 for s in results.values() if s)
    out = ["# Watchlist: free to watch in the UK\n",
           f"{available} of {total} films are included on your services.\n"]
    for service, films in grouped.items():
        out.append(f"## {service} ({len(films)})\n")
        for f in films:
            out.append(f"- [{f}]({f.uri})" if f.uri else f"- {f}")
        out.append("")
    if missing:
        out.append(f"## Not matched on TMDB ({len(missing)})\n")
        out += [f"- {f}" for f in missing]
        out.append("")
    out.append("_Availability data from TMDB / JustWatch._")
    return "\n".join(out) + "\n"


def render_csv(results: Result, order: list[str]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Name", "Year", "Services", "Letterboxd URI"])
    for film, services in sorted(results.items(), key=lambda kv: kv[0].title.lower()):
        if services:
            w.writerow([film.title, film.year or "", "; ".join(services), film.uri])
    return buf.getvalue()
