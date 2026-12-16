"""Official BC Wildfire Service burned-area (CURRENT_SIZE hectares) comparison vs satellite rates.

Uses the identical public BC WFS historical incidents layer and 2022–2025 calendar-year
window as benchmark/bc_incidents.py, adding CURRENT_SIZE (hectares) for every verified
exact-Fire record and checking exact annual count parity against benchmark/bc_incidents.json.
"""

from __future__ import annotations

import json
import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from itertools import combinations
from pathlib import Path
from urllib.parse import quote

if __package__:
    from . import bc_incidents as bc
    from . import environmental_comparison as ca
else:
    import bc_incidents as bc
    import environmental_comparison as ca

ROOT = ca.ROOT
SNAPSHOT = Path(__file__).with_name("bc_burned_area.json")
INCIDENTS = Path(__file__).with_name("bc_incidents.json")
FRONTEND_OUT = ROOT / "frontend/src/content/bcBurnedArea.json"
FIELDS_WITH_SIZE = bc.FIELDS + ",CURRENT_SIZE"
PEAK_MONTHS = {5, 6, 7, 8, 9, 10}


def query_with_size(year: int) -> str:
    if type(year) is not int or year not in bc.YEARS:
        raise ValueError("Outside open window")
    clause = f"IGNITION_DATE >= {year}-01-01 AND IGNITION_DATE < {year + 1}-01-01"
    return bc.WFS + quote(clause) + FIELDS_WITH_SIZE


def aggregate_burned_area(pages: dict[int, dict]) -> dict:
    if set(pages) != set(bc.YEARS):
        raise ValueError("Expected all four calendar years")
    seen: dict[tuple[int, str], date] = {}
    totals: dict[str, dict] = {}
    for year in bc.YEARS:
        page = pages[year]
        features = page["features"]
        if (
            page["type"] != "FeatureCollection"
            or not features
            or any(
                type(page[k]) is not int or page[k] != len(features)
                for k in ("numberMatched", "numberReturned", "totalFeatures")
            )
        ):
            raise ValueError("Truncated or missing BC incident inventory")
        counts = [0] * 12
        hectares = [0.0] * 12
        null_sizes = 0
        duplicates = 0
        for feature in features:
            item = feature["properties"]
            value = item["IGNITION_DATE"]
            if type(value) is not str or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}Z", value):
                raise ValueError("Missing or malformed ignition date")
            day = date.fromisoformat(value[:-1])
            if day.year != year:
                raise ValueError("Unexpected ignition year")
            if item["FIRE_TYPE"] != "Fire":
                continue
            season, number = item["FIRE_YEAR"], item["FIRE_NUMBER"]
            if (
                type(season) is not int
                or type(number) is not str
                or not number.strip()
                or item["FIRE_LABEL"] != f"{season}-{number}"
            ):
                raise ValueError("Invalid fire identity")
            key = (season, number)
            if key in seen:
                if seen[key] != day:
                    raise ValueError("Conflicting ignition dates for one fire")
                duplicates += 1
                continue
            seen[key] = day
            counts[day.month - 1] += 1
            size = item.get("CURRENT_SIZE")
            if size is None:
                null_sizes += 1
            else:
                val = float(size)
                if not math.isfinite(val) or val < 0:
                    raise ValueError(f"Invalid CURRENT_SIZE {size} for {season}-{number}")
                hectares[day.month - 1] += val
        totals[str(year)] = {
            "annual_fires": sum(counts),
            "duplicate_fires": duplicates,
            "null_size_fires": null_sizes,
            "annual_burned_ha": round(sum(hectares), 3),
            "burned_ha_by_month": [round(x, 3) for x in hectares],
        }
    return totals


def rebuild_snapshot() -> dict:
    with ThreadPoolExecutor(3) as pool:
        pages = dict(zip(bc.YEARS, pool.map(lambda y: json.loads(bc._fetch(query_with_size(y))), bc.YEARS)))
    return {
        "source": bc.SOURCE,
        "wfs_layer": "pub:WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_INCIDENTS_SP",
        "field": "CURRENT_SIZE (hectares, attributed to ignition month)",
        "years": aggregate_burned_area(pages),
    }


def _ranks(values: list[float]) -> list[float]:
    order = sorted(range(len(values)), key=lambda i: values[i])
    out = [0.0] * len(values)
    i = 0
    while i < len(values):
        j = i
        while j + 1 < len(values) and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg_rank = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            out[order[k]] = avg_rank
        i = j + 1
    return out


def _spearman(xs: list[float], ys: list[float]) -> float:
    rx, ry = _ranks(xs), _ranks(ys)
    mx = sum(rx) / len(rx)
    my = sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den = math.sqrt(sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry))
    return round(num / den, 4) if den > 0 else 0.0


def compare(cases: list[dict], burned: dict, incidents: dict) -> dict:
    if burned["source"] != bc.SOURCE or set(burned["years"]) != set(map(str, bc.YEARS)):
        raise ValueError("Invalid BC burned-area provenance or years")
    for y in bc.YEARS:
        b_yr = burned["years"][str(y)]
        i_yr = incidents["years"][str(y)]
        if b_yr["annual_fires"] != i_yr["annual_total"]:
            raise ValueError(f"Fire count mismatch for {y}")
        if len(b_yr["burned_ha_by_month"]) != 12 or any(x < 0 for x in b_yr["burned_ha_by_month"]):
            raise ValueError(f"Invalid monthly burned hectares for {y}")

    rates: dict[tuple[int, int], dict[str, float] | None] = {}
    for case in cases:
        if case["region_id"] != "GAUL-826" or case["year"] not in bc.YEARS:
            continue
        y, m = case["year"], case["month"]
        if not case["paired_comparison_eligible"]:
            rates[y, m] = None
            continue
        vals = {"aqua": float(case["observations"]["aqua_target_rate"])}
        vals.update({k: float(case["predictions"][k]["target_rate"]) for k in ca.METHODS[1:]})
        rates[y, m] = vals

    if len(rates) != 48:
        raise ValueError("Expected 48 BC region-months")

    elig_keys = sorted(k for k, v in rates.items() if v is not None)
    ha_series = [burned["years"][str(y)]["burned_ha_by_month"][m - 1] for y, m in elig_keys]
    count_series = [float(incidents["years"][str(y)]["fires_by_month"][m - 1]) for y, m in elig_keys]

    spearman_ha = {k: _spearman([rates[ym][k] for ym in elig_keys], ha_series) for k in ca.METHODS}
    spearman_counts = {k: _spearman([rates[ym][k] for ym in elig_keys], count_series) for k in ca.METHODS}

    pairs = []
    for a, b in combinations(bc.YEARS, 2):
        for m in range(1, 13):
            if rates[a, m] is None or rates[b, m] is None:
                continue
            dh = round(burned["years"][str(b)]["burned_ha_by_month"][m - 1] - burned["years"][str(a)]["burned_ha_by_month"][m - 1], 3)
            changes = {k: round(rates[b, m][k] - rates[a, m][k], 6) for k in ca.METHODS}
            pairs.append({
                "years": [a, b],
                "month": m,
                "is_peak_season": m in PEAK_MONTHS,
                "burned_ha_change": dh,
                "rate_changes": changes,
                "comparison": {
                    k: "unresolved" if abs(dh) <= 1e-6 or abs(v) <= 1e-6 else ("same" if v * dh > 0 else "opposite")
                    for k, v in changes.items()
                },
            })

    peak_pairs = [p for p in pairs if p["is_peak_season"]]
    return {
        "source": burned["source"],
        "field": burned["field"],
        "eligible_months": len(elig_keys),
        "paired_contrasts": len(pairs),
        "peak_season_contrasts": len(peak_pairs),
        "total_fires": sum(burned["years"][str(y)]["annual_fires"] for y in bc.YEARS),
        "total_burned_ha": round(sum(burned["years"][str(y)]["annual_burned_ha"] for y in bc.YEARS), 2),
        "null_size_fires": sum(burned["years"][str(y)]["null_size_fires"] for y in bc.YEARS),
        "annual_burned_ha": {str(y): burned["years"][str(y)]["annual_burned_ha"] for y in bc.YEARS},
        "spearman_vs_burned_ha": spearman_ha,
        "spearman_vs_ignition_counts": spearman_counts,
        "summary_all": {
            k: {lbl: sum(p["comparison"][k] == lbl for p in pairs) for lbl in ("same", "opposite", "unresolved")}
            for k in ca.METHODS
        },
        "summary_peak_may_oct": {
            k: {lbl: sum(p["comparison"][k] == lbl for p in peak_pairs) for lbl in ("same", "opposite", "unresolved")}
            for k in ca.METHODS
        },
    }


def report() -> dict:
    return compare(
        json.loads(ca.BUNDLE.read_text(encoding="utf-8"))["cases"],
        json.loads(SNAPSHOT.read_text(encoding="utf-8")),
        json.loads(INCIDENTS.read_text(encoding="utf-8")),
    )


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Fetch fresh CURRENT_SIZE snapshot from BC WFS")
    parser.add_argument("--write-frontend", action="store_true", help="Write frontend/src/content/bcBurnedArea.json")
    args = parser.parse_args()
    if args.fetch:
        snap = rebuild_snapshot()
        SNAPSHOT.write_text(json.dumps(snap, indent=2) + "\n", encoding="utf-8")
    rep = report()
    if args.write_frontend:
        FRONTEND_OUT.write_text(json.dumps(rep, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(rep, indent=2))
