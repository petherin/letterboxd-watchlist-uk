# letterboxd-watchlist-uk

Which films on your Letterboxd watchlist can you watch right now without paying extra, in the UK?

Checks your watchlist against: **BBC iPlayer, ITVX, Channel 4, Sky Cinema, Disney+, Apple TV, Amazon Prime, Paramount+ and Netflix.**

"Free to watch" means free or included with a subscription you already have. Rent and buy options are ignored.

## Web version (works on your phone)

`docs/` is a single-page app that does the same thing in the browser. Your export is read locally and never uploaded, and your TMDB key is saved only in your browser's storage.

To host it free on GitHub Pages (the repo must be public): **Settings → Pages → Build and deployment → Source: GitHub Actions**. The workflow in `.github/workflows/pages.yml` then tests and deploys `docs/` on every push to `main`, and stamps the version at the bottom of the page, for example `v0.1.0+a1b2c3d`.

### Links in the web version

Each film's title opens that service's search page for it (UK sites only, best effort, so it lands on search results and not the film page). Under it, **Where to watch** opens TMDB's page listing the services, and **Letterboxd** opens the film on Letterboxd.

### Versioning

The version follows [semver](https://semver.org) and lives in one place: `version` in `pyproject.toml`. Bump the patch number for fixes, minor for new features and major for breaking changes. The `+a1b2c3d` part is the commit id (semver build metadata), added automatically so every deploy is distinguishable. Then open `https://<your-username>.github.io/letterboxd-watchlist-uk/` on your phone, and use Share → Add to Home Screen if you like. Note that the TMDB key is entered in the page and is never stored in this repo.

## Command-line setup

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
pytest                              # Python
node --test tests/web/core.test.js  # web version
```

## Credits

Availability data is provided by [JustWatch](https://www.justwatch.com) via the [TMDB](https://www.themoviedb.org) API. This product uses the TMDB API but is not endorsed or certified by TMDB.
