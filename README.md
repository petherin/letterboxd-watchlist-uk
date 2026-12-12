# letterboxd-watchlist-uk

Which films on your Letterboxd watchlist can you watch right now without paying extra, in the UK?

Checks your watchlist against: **BBC iPlayer, ITVX, Channel 4, Sky Cinema, Disney+, Apple TV, Amazon Prime, Paramount+ and Netflix.**

"Free to watch" means free or included with a subscription you already have. Rent and buy options are ignored.

## Setup

1. Get a free TMDB API key at <https://www.themoviedb.org/settings/api> (either the v3 key or the v4 read access token works).
2. Export your Letterboxd data: **Settings → Data → Export your data**. You get a zip containing `watchlist.csv`.
3. Install and configure:

```bash
pip install -e .
cp .env.example .env   # then paste your key into .env
```

## Usage

```bash
watchlist-uk letterboxd-export.zip                    # grouped list in the terminal
watchlist-uk watchlist.csv --format markdown -o free.md
watchlist-uk watchlist.csv --format csv -o free.csv
watchlist-uk watchlist.csv --only Netflix ITVX        # a subset of services
watchlist-uk --list-providers                         # provider names TMDB uses for GB
```

Results are cached in `~/.cache/watchlist-uk/` (film lookups indefinitely, availability for 24 hours). Use `--no-cache` to skip it.

## Tweaking the services

Streaming names change. If a service shows nothing, run `watchlist-uk --list-providers` and add the name TMDB uses to the aliases in `src/watchlist_uk/providers.py`. Sky Cinema in particular appears as "Sky Go" on TMDB, which also covers non-Cinema content, so treat Sky results as approximate.

## Development

```bash
pip install -e ".[dev]"
pytest
```

## Credits

Availability data is provided by [JustWatch](https://www.justwatch.com) via the [TMDB](https://www.themoviedb.org) API. This product uses the TMDB API but is not endorsed or certified by TMDB.
