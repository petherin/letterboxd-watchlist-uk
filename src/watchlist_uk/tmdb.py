"""Minimal TMDB client with a small on-disk cache."""

from __future__ import annotations

import json
import time
from pathlib import Path

import requests

API = "https://api.themoviedb.org/3"
PROVIDER_TTL = 24 * 3600  # availability changes; refresh daily


class TMDBError(RuntimeError):
    pass


class TMDB:
    def __init__(self, token: str, cache_path: Path | None = None, session=None):
        self.session = session or requests.Session()
        self.params: dict = {}
        # v4 read-access tokens are JWTs; v3 keys are 32 hex chars.
        if token.startswith("eyJ"):
            self.session.headers["Authorization"] = f"Bearer {token}"
        else:
            self.params["api_key"] = token
        self.cache_path = cache_path
        self.cache: dict = {"ids": {}, "providers": {}}
        if cache_path and cache_path.exists():
            try:
                self.cache.update(json.loads(cache_path.read_text()))
            except (json.JSONDecodeError, OSError):
                pass

    # -- HTTP -----------------------------------------------------------
    def _get(self, path: str, **params):
        for attempt in range(4):
            resp = self.session.get(
                f"{API}{path}", params={**self.params, **params}, timeout=20
            )
            if resp.status_code == 429:
                time.sleep(float(resp.headers.get("Retry-After", 1 + attempt)))
                continue
            if resp.status_code == 401:
                raise TMDBError("TMDB rejected the API key (401). Check TMDB_API_KEY.")
            resp.raise_for_status()
            return resp.json()
        raise TMDBError(f"TMDB rate limit persisted for {path}")

    # -- Lookups --------------------------------------------------------
    def find_movie_id(self, title: str, year: int | None) -> int | None:
        key = f"{title}|{year}"
        if key in self.cache["ids"]:
            return self.cache["ids"][key]
        movie_id = self._search(title, year)
        self.cache["ids"][key] = movie_id
        return movie_id

    def _search(self, title: str, year: int | None) -> int | None:
        results = self._get("/search/movie", query=title, year=year or "")["results"]
        if not results and year:
            results = self._get("/search/movie", query=title)["results"]
        if not results:
            return None
        if year:
            for r in results:
                released = (r.get("release_date") or "")[:4]
                if released.isdigit() and abs(int(released) - year) <= 1:
                    return r["id"]
        return results[0]["id"]

    def region_providers(self, movie_id: int, region: str) -> dict:
        key = f"{movie_id}|{region}"
        hit = self.cache["providers"].get(key)
        if hit and time.time() - hit["at"] < PROVIDER_TTL:
            return hit["data"]
        data = self._get(f"/movie/{movie_id}/watch/providers")["results"].get(region, {})
        self.cache["providers"][key] = {"at": time.time(), "data": data}
        return data

    def list_region_providers(self, region: str) -> list[str]:
        data = self._get("/watch/providers/movie", watch_region=region)["results"]
        return sorted(p["provider_name"] for p in data)

    def save(self) -> None:
        if self.cache_path:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(json.dumps(self.cache))
