import io
import zipfile

from watchlist_uk.cli import check_films
from watchlist_uk.letterboxd import Film, load_watchlist, parse_watchlist_csv
from watchlist_uk.providers import match_services
from watchlist_uk import report

CSV = """Date,Name,Year,Letterboxd URI
2024-01-01,Heat,1995,https://boxd.it/aaa
2024-01-02,Some Film,,https://boxd.it/bbb
2024-01-03,,2000,https://boxd.it/ccc
"""


def test_parse_csv():
    films = parse_watchlist_csv(CSV)
    assert films == [
        Film("Heat", 1995, "https://boxd.it/aaa"),
        Film("Some Film", None, "https://boxd.it/bbb"),
    ]


def test_load_from_zip(tmp_path):
    z = tmp_path / "export.zip"
    with zipfile.ZipFile(z, "w") as zf:
        zf.writestr("watchlist.csv", "﻿" + CSV)
        zf.writestr("ratings.csv", "x")
    assert len(load_watchlist(z)) == 2


def test_match_services_ignores_rent_and_buy():
    entry = {
        "flatrate": [{"provider_name": "Netflix"}, {"provider_name": "Disney Plus"}],
        "free": [{"provider_name": "BBC iPlayer"}],
        "ads": [{"provider_name": "Channel 4"}],
        "rent": [{"provider_name": "Apple TV"}, {"provider_name": "Amazon Video"}],
        "buy": [{"provider_name": "Paramount Plus"}],
    }
    assert match_services(entry) == ["BBC iPlayer", "Channel 4", "Disney+", "Netflix"]


def test_match_services_empty():
    assert match_services({}) == []


class FakeClient:
    def find_movie_id(self, title, year):
        return None if title == "Unknown" else hash(title) % 1000

    def region_providers(self, movie_id, region):
        return {"flatrate": [{"provider_name": "Netflix"}]}


def test_check_films_splits_missing():
    films = [Film("Heat", 1995), Film("Unknown", 2001)]
    results, missing = check_films(films, FakeClient(), "GB", {"Netflix": ["netflix"]})
    assert results == {Film("Heat", 1995): ["Netflix"]}
    assert missing == [Film("Unknown", 2001)]


def test_reports():
    heat = Film("Heat", 1995, "https://boxd.it/aaa")
    results = {heat: ["Netflix"], Film("Other", 2000): []}
    order = ["BBC iPlayer", "Netflix"]
    text = report.render_text(results, order, 2, [])
    assert "1 of 2" in text and "Netflix (1)" in text and "Heat (1995)" in text
    md = report.render_markdown(results, order, 2, [])
    assert "[Heat (1995)](https://boxd.it/aaa)" in md
    csv_out = report.render_csv(results, order)
    assert "Heat,1995,Netflix" in csv_out and "Other" not in csv_out


def test_package_version_matches_pyproject():
    import re
    from pathlib import Path
    import watchlist_uk

    text = (Path(__file__).parent.parent / "pyproject.toml").read_text()
    declared = re.search(r'^version\s*=\s*"([^"]+)"', text, re.M).group(1)
    assert watchlist_uk.__version__ == declared
    assert re.fullmatch(r"\d+\.\d+\.\d+", declared)


def test_add_on_channels_are_not_counted():
    entry = {
        "flatrate": [
            {"provider_name": "Paramount Plus Apple TV Channel"},
            {"provider_name": "Starz Amazon Channel"},
            {"provider_name": "MGM Plus Amazon Channel"},
            {"provider_name": "Netflix Kids"},
        ],
    }
    assert match_services(entry) == []
