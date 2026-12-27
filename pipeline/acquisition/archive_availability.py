"""List which daily files NASA holds for a tile. Reads catalogue metadata only: no fire counts, no sign-in.

A month needs every file to be scored, so this gives the largest number of months a region can reach
before anyone downloads a granule. Incomplete coverage inside a file is not visible here.
"""

from __future__ import annotations

import argparse
import calendar
import json
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from pipeline.acquisition.regional_transfer_earthdata import PRODUCTS, REGISTERED_YEARS, SEALED_YEARS, tile_and_day

CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"


def granules(sensor: str, tile: str, year: int) -> list[dict]:
    product, _, concept_id, _ = PRODUCTS[sensor]
    query = urllib.parse.urlencode({
        "concept_id": concept_id, "page_size": 2000,
        "readable_granule_name[]": f"{product}.A{year}*.{tile}.*",
        "options[readable_granule_name][pattern]": "true",
    })
    with urllib.request.urlopen(f"{CMR}?{query}", timeout=60) as response:
        entries = json.load(response)["feed"]["entry"]
    if not entries:
        raise RuntimeError(f"The catalogue returned nothing for {sensor} {tile} {year}. Retry before calling it missing.")
    return entries


def days_covered(sensor: str, names: list[str], year: int) -> set[date]:
    """An Aqua file holds up to eight days from its start day; a VIIRS file holds one."""
    span = 8 if sensor == "aqua" else 1
    days = {tile_and_day(name)[1] + timedelta(days=i) for name in names for i in range(span)}
    return {day for day in days if day.year == year}


def year_report(tile: str, year: int) -> dict:
    out = {"year": year}
    for sensor in PRODUCTS:
        found = granules(sensor, tile, year)
        have = days_covered(sensor, [g["producer_granule_id"] if g.get("producer_granule_id") else g["title"] for g in found], year)
        missing = {}
        for month in range(1, 13):
            absent = [d for d in range(1, calendar.monthrange(year, month)[1] + 1) if date(year, month, d) not in have]
            if absent:
                missing[f"{year}-{month:02d}"] = len(absent)
        out[sensor] = {"files": len(found), "megabytes": round(sum(float(g.get("granule_size") or 0) for g in found)),
                       "missing_days_by_month": missing}
    return out


def tile_report(tile: str) -> dict:
    with ThreadPoolExecutor(4) as pool:
        years = list(pool.map(lambda year: year_report(tile, year), sorted(REGISTERED_YEARS + SEALED_YEARS)))

    def blocked_in(wanted) -> list[str]:
        return sorted({month for row in years if wanted(row["year"]) for s in PRODUCTS
                       for month in row[s]["missing_days_by_month"]})

    blocked = blocked_in(lambda year: year >= 2022)
    sealed = blocked_in(lambda year: year in SEALED_YEARS)
    return {
        "tile": tile, "years": years, "open_months_with_a_missing_file": blocked,
        "largest_possible_eligible_months": 48 - len(blocked),
        "sealed_months_with_a_missing_file": sealed, "largest_possible_sealed_months": 24 - len(sealed),
        "download_gigabytes": round(sum(row[s]["megabytes"] for row in years for s in PRODUCTS) / 1000, 1),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tiles", nargs="+")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    report = {"checked_on": date.today().isoformat(), "source": CMR, "contains_fire_counts": False,
              "tiles": [tile_report(tile) for tile in args.tiles]}
    if args.out:
        args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    for row in report["tiles"]:
        print(row["tile"], row["largest_possible_eligible_months"], "of 48 possible;", row["download_gigabytes"], "GB;",
              "missing:", ", ".join(row["open_months_with_a_missing_file"]))
        print("  2020-2021:", row["largest_possible_sealed_months"], "of 24 possible; missing:",
              ", ".join(row["sealed_months_with_a_missing_file"]) or "none")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
