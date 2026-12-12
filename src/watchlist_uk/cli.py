"""Command-line entry point."""

from __future__ import annotations

import argparse
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import report
from .letterboxd import Film, load_watchlist
from .providers import SERVICES, match_services
from .tmdb import TMDB, TMDBError

DEFAULT_CACHE = Path.home() / ".cache" / "watchlist-uk" / "cache.json"


def _load_dotenv() -> None:
    env = Path(".env")
    if not env.exists():
        return
    for line in env.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip("\"'"))


def check_films(
    films: list[Film], client: TMDB, region: str, services: dict[str, list[str]]
) -> tuple[dict[Film, list[str]], list[Film]]:
    """Return (film -> matching services, films TMDB couldn't find)."""

    def one(film: Film):
        movie_id = client.find_movie_id(film.title, film.year)
        if movie_id is None:
            return film, None
        return film, match_services(client.region_providers(movie_id, region), services)

    results: dict[Film, list[str]] = {}
    missing: list[Film] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for film, matched in pool.map(one, films):
            if matched is None:
                missing.append(film)
            else:
                results[film] = matched
    return results, missing


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        prog="watchlist-uk",
        description="Which films on your Letterboxd watchlist are included on UK streaming services?",
    )
    p.add_argument("watchlist", nargs="?", help="watchlist.csv or the Letterboxd export .zip")
    p.add_argument("--region", default="GB", help="TMDB watch region (default: GB)")
    p.add_argument("--format", choices=["text", "markdown", "csv"], default="text")
    p.add_argument("-o", "--output", help="write to this file instead of stdout")
    p.add_argument("--only", nargs="+", metavar="SERVICE",
                   help=f"limit to some services: {', '.join(SERVICES)}")
    p.add_argument("--no-cache", action="store_true", help="ignore and don't write the cache")
    p.add_argument("--list-providers", action="store_true",
                   help="print the provider names TMDB uses for the region, then exit")
    args = p.parse_args(argv)

    _load_dotenv()
    token = os.environ.get("TMDB_API_KEY")
    if not token:
        print("Set TMDB_API_KEY (env var or .env). See README.", file=sys.stderr)
        return 2

    client = TMDB(token, None if args.no_cache else DEFAULT_CACHE)

    try:
        if args.list_providers:
            print("\n".join(client.list_region_providers(args.region)))
            return 0

        if not args.watchlist:
            p.error("watchlist path is required")

        services = SERVICES
        if args.only:
            wanted = {s.lower() for s in args.only}
            services = {k: v for k, v in SERVICES.items() if k.lower() in wanted}
            unknown = wanted - {k.lower() for k in services}
            if unknown:
                p.error(f"unknown service(s): {', '.join(sorted(unknown))}")

        films = load_watchlist(args.watchlist)
        print(f"Checking {len(films)} films in {args.region}...", file=sys.stderr)
        results, missing = check_films(films, client, args.region, services)
    except (TMDBError, OSError, ValueError) as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1
    finally:
        client.save()

    order = list(services)
    if args.format == "markdown":
        out = report.render_markdown(results, order, len(films), missing)
    elif args.format == "csv":
        out = report.render_csv(results, order)
    else:
        out = report.render_text(results, order, len(films), missing)

    if args.output:
        Path(args.output).write_text(out, encoding="utf-8")
        print(f"Wrote {args.output}", file=sys.stderr)
    else:
        sys.stdout.write(out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
