"""Measure Aqua's daytime overpass time over each study region from FIRMS timestamps.

Only the acquisition time and longitude of Aqua detections are used. FIRMS points never enter
D, O, rates, factors or verdicts (docs/DECISIONS.md). The sealed years 2020-2021 are not read.

    python benchmark/aqua_overpass_time.py          # read NASA's yearly archives and rewrite the JSON

Local solar time = UTC + longitude / 15. Each overpass (date, UTC minute) counts once, so one large
fire cannot dominate. Regions use the simplified outlines published with the Lab map.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "benchmark/aqua_overpass_time.json"
REGIONS = ROOT / "frontend/src/lab/canonical_regions.geojson"
URL = "https://firms.modaps.eosdis.nasa.gov/data/country/modis/{year}/modis_{year}_{country}.csv"
AREAS = {"GAUL-3218": "United_States", "GAUL-826": "Canada"}
YEARS = [*range(2013, 2020), *range(2022, 2026)]  # sealed 2020-2021 deliberately absent


def inside(lon: float, lat: float, ring: list[list[float]]) -> bool:
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def solar_hour(utc_hhmm: str, lon: float) -> float:
    t = int(utc_hhmm)
    return (t // 100 + t % 100 / 60 + lon / 15) % 24


def summarise(text: str, ring: list[list[float]]) -> dict:
    passes: dict[tuple[str, str], list[float]] = defaultdict(list)
    for row in csv.DictReader(io.StringIO(text)):
        if row["satellite"] != "Aqua" or row["daynight"] != "D":
            continue
        lon, lat = float(row["longitude"]), float(row["latitude"])
        if inside(lon, lat, ring):
            passes[(row["acq_date"], row["acq_time"])].append(solar_hour(row["acq_time"], lon))
    hours = sorted(median(v) for v in passes.values())
    if len(hours) < 30:
        raise ValueError("Too few daytime overpasses to summarise")
    pick = lambda q: round(hours[round(q * (len(hours) - 1))], 3)  # noqa: E731
    return {"n_overpasses": len(hours), "median_solar_hour": round(median(hours), 3),
            "p10": pick(0.1), "p90": pick(0.9)}


def main() -> None:
    rings = {f["id"]: f["geometry"]["coordinates"][0]
             for f in json.loads(REGIONS.read_text(encoding="utf-8"))["features"] if f.get("id") in AREAS}

    def one(job: tuple[str, int]) -> tuple[str, int, dict]:
        rid, year = job
        url = URL.format(year=year, country=AREAS[rid])
        with urllib.request.urlopen(url, timeout=90) as res:  # noqa: S310 - fixed NASA https address
            raw = res.read()
        return rid, year, {**summarise(raw.decode("utf-8-sig"), rings[rid]), "source_url": url,
                           "source_sha256": hashlib.sha256(raw).hexdigest()}

    with ThreadPoolExecutor(4) as pool:
        rows = list(pool.map(one, [(r, y) for r in AREAS for y in YEARS]))
    doc = {"schema_version": "tte-aqua-overpass-v1", "quantity": "local solar time of Aqua daytime overpasses with a detection, hours",
           "not_read": "2020-2021 (sealed)", "by_region": {r: {} for r in AREAS}}
    for rid, year, row in rows:
        doc["by_region"][rid][str(year)] = row
    OUT.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8", newline="\n")
    for rid, years in doc["by_region"].items():
        print(rid, {y: v["median_solar_hour"] for y, v in years.items()})


if __name__ == "__main__":
    main()
