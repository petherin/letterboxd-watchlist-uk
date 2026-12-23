# letterboxd-watchlist-uk

A web page that shows which films on your Letterboxd watchlist are included on UK streaming services: **BBC iPlayer, ITVX, Channel 4, Sky Cinema, Disney+, Apple TV, Amazon Prime, Paramount+, Netflix and MUBI.**

"Free to watch" means free or included in a subscription you already have. Rent, buy and add-on channels are ignored.

## Using it

1. Get a free TMDB API key at <https://www.themoviedb.org/settings/api> (the API key or the read access token both work).
2. Export your Letterboxd data: **Settings → Data → Export your data** on letterboxd.com. You can use the downloaded `.zip` as it is, or its `watchlist.csv`.
3. Open the site, paste your TMDB key once, choose the export and tap **Check my watchlist**.

Your export is read in your browser and never uploaded. The TMDB key is saved only in your browser's storage, never in this repo. **Share results** (or **Copy as text**) sends a plain list of the matching films, with no key, file or account details, so it's safe to pass on. Each film shows its TMDB poster as a small thumbnail (a grey box if it has none), its length, director and top-billed stars, a synopsis you can expand, and links to its service's search page (UK sites, best effort), TMDB's "Where to watch" page, and its Letterboxd page. Each service's list can be sorted by title or by runtime (shortest first).

## Hosting your own copy

The repo must be public for free GitHub Pages. In **Settings → Pages → Build and deployment → Source**, choose **GitHub Actions**. The workflow in `.github/workflows/pages.yml` then tests and deploys `docs/` on every push to `main`, and stamps the version at the bottom of the page, for example `v0.3.0+a1b2c3d`.

## Channel 4 playable list

TMDB only says a film is *listed* on Channel 4, and some listed films have no episode to watch. So `.github/workflows/channel4.yml` runs every day (and on demand from the **Actions** tab, via **Run workflow**), reads Channel 4's own film page with a headless browser (`scripts/update-channel4.mjs`) and commits the result to `docs/data/channel4.json`. The page then keeps Channel 4 only for films on that list. If the list can't be loaded, the page says so and falls back to TMDB. The script refuses to publish a list that looks incomplete. In **Settings → Actions → General**, workflow permissions must allow the workflow to push (the workflow asks for `contents: write` and `actions: write`).

## Versioning

The version follows [semver](https://semver.org) and lives in the `VERSION` file. Bump the patch number for fixes, minor for new features and major for breaking changes. The `+a1b2c3d` part is the commit id (semver build metadata), added automatically so every deploy is distinguishable.

## Security

The page sets a Content-Security-Policy: scripts only from this site, and network requests only to this site (for the Channel 4 list) and `api.themoviedb.org`. Film titles are inserted as text, never as HTML. Your key and film list stay in your browser's storage. Browser storage is shared by every Pages site under the same `<username>.github.io` address, so don't host untrusted pages there. A test (`tests/web/site.test.js`) fails if an inline script is added, because the policy would block it.

## Notes

- Streaming names change. If a service never shows up, add the name TMDB uses to the aliases in `docs/js/services.js`.
- MUBI rotates its catalogue daily and its own search can show films that have left the service, so check a film is still there. The MUBI search link is an untested guess.
- Sky Cinema appears as "Sky Go" on TMDB, which also covers non-Cinema content, so Sky results are approximate.

## Development

No build step and no dependencies: the app is plain ES modules in `docs/js/`.

| File | What it does |
| --- | --- |
| `services.js` | Which services we look for, how TMDB names them, matching a film against them |
| `watchlist.js` | Reads the Letterboxd export (the zip or `watchlist.csv`) |
| `tmdb.js` | TMDB client with a cache |
| `check.js` | Checks a whole watchlist against TMDB |
| `links.js` | Where each film's links go |
| `results.js` | Grouping by service and the plain-text share summary |
| `render.js` | Draws the results |
| `storage.js` | What the site remembers on the device |
| `app.js` | Wires the page together |

Run the tests with Node 20 or newer, and serve the site locally (it needs `http://`, not `file://`, because it uses modules):

```bash
npm test
npm run serve   # then open http://localhost:8000
```

Every local import ends in `?v=__BUILD__`, which the deploy replaces with the commit id so phones never mix old and new files. A test checks that none is missed.

## Credits

Availability data is provided by [JustWatch](https://www.justwatch.com) via the [TMDB](https://www.themoviedb.org) API. This product uses the TMDB API but is not endorsed or certified by TMDB.
