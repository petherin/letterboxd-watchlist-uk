"""Read a Letterboxd watchlist from the official data export."""

from __future__ import annotations

import csv
import io
import zipfile
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Film:
    title: str
    year: int | None
    uri: str = ""

    def __str__(self) -> str:
        return f"{self.title} ({self.year})" if self.year else self.title


def load_watchlist(path: str | Path) -> list[Film]:
    """Load films from `watchlist.csv`, or from the full Letterboxd export .zip."""
    path = Path(path)
    if path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path) as zf:
            match = next(
                (n for n in zf.namelist() if n.lower().endswith("watchlist.csv")), None
            )
            if match is None:
                raise ValueError(f"No watchlist.csv found inside {path}")
            text = zf.read(match).decode("utf-8-sig")
    else:
        text = path.read_text(encoding="utf-8-sig")
    return parse_watchlist_csv(text)


def parse_watchlist_csv(text: str) -> list[Film]:
    films: list[Film] = []
    for row in csv.DictReader(io.StringIO(text)):
        title = (row.get("Name") or "").strip()
        if not title:
            continue
        year_raw = (row.get("Year") or "").strip()
        films.append(
            Film(
                title=title,
                year=int(year_raw) if year_raw.isdigit() else None,
                uri=(row.get("Letterboxd URI") or "").strip(),
            )
        )
    return films
