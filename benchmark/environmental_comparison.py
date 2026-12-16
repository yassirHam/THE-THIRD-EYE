"""Descriptive comparison of statewide California rates with CAL FIRE SRA fire counts."""

import json
from itertools import combinations
from math import isfinite
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
COUNTS = ROOT / "benchmark/cal_fire_sra.json"
YEARS = (2022, 2023, 2024, 2025)
RATE_UNIT = "detected fire cell-days per 1,000 usable land cell-days"
METHODS = ("aqua", "raw_handover", "stage_a_point", "seasonal_ratio", "residual_ai")


def compare(cases, data):
    if data["scope"] != "CAL FIRE State Responsibility Area" or set(data["years"]) != set(map(str, YEARS)):
        raise ValueError("Unexpected fire record scope or years")
    counts = {}
    for year in YEARS:
        source = data["years"][str(year)]
        monthly = source["fires_by_month"]
        if (type(source["annual_total"]) is not int or not isinstance(monthly, list)
                or len(monthly) != 12 or any(type(v) is not int or v < 0 for v in monthly)
                or sum(monthly) != source["annual_total"]):
            raise ValueError(f"Check monthly transcription and annual total for {year}")
        counts[year] = monthly

    rates = {}
    for c in cases:
        if c["region_id"] != "GAUL-3218" or c["year"] not in YEARS:
            continue
        year, month = c["year"], c["month"]
        key = (year, month)
        if (type(year) is not int or type(month) is not int
                or key in rates or month not in range(1, 13)
                or c["unit"] != RATE_UNIT
                or c["case_id"] != f"GAUL-3218:{year}-{month:02d}"
                or c["split"] != "open_applicability_2022_2025"
                or type(c["paired_comparison_eligible"]) is not bool):
            raise ValueError(f"Invalid or duplicate open month: {key}")
        rates[key] = None
        if not c["paired_comparison_eligible"]:
            continue
        values = {"aqua": c["observations"]["aqua_target_rate"]}
        values.update({m: c["predictions"][m]["target_rate"] for m in METHODS[1:]})
        if any(type(v) not in (int, float) or not isfinite(v) or v < 0 for v in values.values()):
            raise ValueError(f"Invalid rate: {key}")
        # Published rates have six decimal places. Work in integer millionths.
        rates[key] = {m: round(v * 1_000_000) for m, v in values.items()}
    if len(rates) != 12 * len(YEARS):
        raise ValueError("Expected all California region-months, including exclusions")

    pairs = []
    for a, b in combinations(YEARS, 2):
        for month in range(1, 13):
            first, last = rates[a, month], rates[b, month]
            if first is None or last is None:
                continue
            count_change = counts[b][month - 1] - counts[a][month - 1]
            changes = {m: last[m] - first[m] for m in METHODS}
            pairs.append({
                "years": [a, b], "month": month, "sra_count_change": count_change,
                "rate_changes": {m: x / 1_000_000 for m, x in changes.items()},
                "comparison": {
                    m: "unresolved" if not count_change or abs(x) <= 1 else
                    "same" if x * count_change > 0 else "opposite"
                    for m, x in changes.items()
                },
            })

    return {
        "scope": "Exploratory same-month ordering across years, statewide rates vs SRA counts",
        "years": list(YEARS),
        "rate_unit": RATE_UNIT,
        "count_scope": data["scope"],
        "limitations": [
            "SRA fire counts and statewide satellite rates differ in geography and units.",
            "Pairs reuse months. These are descriptive contrasts, not independent trials.",
            "Point estimates include abstentions. This does not score issued claims.",
        ],
        "eligible_by_year": {
            str(y): sum(rates[y, m] is not None for m in range(1, 13)) for y in YEARS
        },
        "eligible_months": sum(v is not None for v in rates.values()),
        "excluded_months": [f"{y}-{m:02d}" for (y, m), v in sorted(rates.items()) if v is None],
        "paired_contrasts": len(pairs),
        "summary": {m: {label: sum(p["comparison"][m] == label for p in pairs)
                        for label in ("same", "opposite", "unresolved")} for m in METHODS},
        "pairs": pairs,
    }


def report():
    return compare(json.loads(BUNDLE.read_text(encoding="utf-8"))["cases"],
                   json.loads(COUNTS.read_text(encoding="utf-8")))


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
