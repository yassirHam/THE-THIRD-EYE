"""Rebuild only compact 2022–2025 BC ignition-date counts from the public WFS."""

import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from http.client import IncompleteRead
from urllib.parse import quote
from urllib.request import urlopen
from xml.etree import ElementTree

YEARS = (2022, 2023, 2024, 2025)
SOURCE = "https://open.canada.ca/data/en/dataset/e2dadc60-292f-4d98-b42b-56ca9e4fe694"
WFS = ("https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=pub:WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_INCIDENTS_SP"
       "&outputFormat=application%2Fjson&CQL_FILTER=")
FIELDS = "&propertyName=FIRE_YEAR,FIRE_NUMBER,IGNITION_DATE,FIRE_TYPE,FIRE_LABEL"
SEASONS = "FIRE_YEAR BETWEEN 2022 AND 2025"
CHECKS = {
    "records": SEASONS, "null_dates": SEASONS + " AND IGNITION_DATE IS NULL",
    "fires": SEASONS + " AND FIRE_TYPE = 'Fire'",
    "fires_null_dates": SEASONS + " AND FIRE_TYPE = 'Fire' AND IGNITION_DATE IS NULL",
}


def query(year):
    if type(year) is not int or year not in YEARS:
        raise ValueError("Outside open window")
    clause = f"IGNITION_DATE >= {year}-01-01 AND IGNITION_DATE < {year + 1}-01-01"
    return WFS + quote(clause) + FIELDS


def _fetch(url):
    for attempt in range(3):
        try:
            with urlopen(url, timeout=35) as response:
                return response.read()
        except (IncompleteRead, OSError):
            if attempt == 2:
                raise


def _hits(clause):
    xml = _fetch(WFS + quote(clause) + FIELDS + "&resultType=hits")
    return int(ElementTree.fromstring(xml).attrib["numberMatched"])


def aggregate(pages):
    if set(pages) != set(YEARS):
        raise ValueError("Expected all four calendar years")
    seen, totals = {}, {}
    for year in YEARS:
        page = pages[year]
        features = page["features"]
        if (page["type"] != "FeatureCollection" or not features
                or any(type(page[k]) is not int or page[k] != len(features)
                       for k in ("numberMatched", "numberReturned", "totalFeatures"))):
            raise ValueError("Truncated or missing incident inventory")
        counts, types = Counter(), Counter()
        duplicate, off_season = 0, Counter()
        for feature in features:
            item = feature["properties"]
            value = item["IGNITION_DATE"]
            if type(value) is not str or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}Z", value):
                raise ValueError("Missing or malformed ignition date")
            day = date.fromisoformat(value[:-1])
            if day.year != year:
                raise ValueError("Unexpected ignition year")
            kind = item["FIRE_TYPE"]
            if type(kind) is not str or not kind.strip():
                raise ValueError("Unknown incident type")
            types[kind] += 1
            if kind != "Fire":
                continue
            season, number = item["FIRE_YEAR"], item["FIRE_NUMBER"]
            if (type(season) is not int or type(number) is not str or not number.strip()
                    or item["FIRE_LABEL"] != f"{season}-{number}"):
                raise ValueError("Invalid fire identity")
            key = season, number
            if key in seen:
                if seen[key] != day:
                    raise ValueError("Conflicting ignition dates for one fire")
                duplicate += 1
                continue
            seen[key] = day
            counts[day.month] += 1
            if season != year - int(day.month <= 3):
                off_season[day.month] += 1
        totals[str(year)] = {
            "returned": len(features), "by_type": dict(sorted(types.items())),
            "duplicate_fires": duplicate,
            "outside_nominal_season": [off_season[i] for i in range(1, 13)],
            "annual_total": sum(counts.values()),
            "fires_by_month": [counts[i] for i in range(1, 13)],
        }
    return totals


def rebuild():
    with ThreadPoolExecutor(3) as pool:
        pages = dict(zip(YEARS, pool.map(lambda y: json.loads(_fetch(query(y))), YEARS)))
        checks = dict(zip(CHECKS, pool.map(_hits, CHECKS.values())))
    return {"source": SOURCE, "scope": "BC Wildfire Service Fire incidents by ignition month",
            "fire_year_checks": checks, "years": aggregate(pages)}


if __name__ == "__main__":
    print(json.dumps(rebuild(), indent=2))
