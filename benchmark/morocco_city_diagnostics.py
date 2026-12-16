"""Compare published monthly Aqua-scale rate MAEs for Moroccan map boxes."""

import json
from collections import Counter
from math import isfinite
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend/public/artifacts/global_cities/global_cities_summary.json"
METHOD_FIELDS = {
    "raw_handover": "raw_mae",
    "stage_a_point": "stage_a_mae",
    "seasonal_ratio": "seasonal_mae",
    "residual_ai": "residual_ai_mae",
}
OPEN_MONTHS = {f"{year}-{month:02d}" for year in range(2022, 2026) for month in range(1, 13)}


def summarize(bundle):
    cities = sorted(
        (c for c in bundle["cities"] if c["country"] == "Morocco"),
        key=lambda c: c["city_id"],
    )
    if not cities or len({c["city_id"] for c in cities}) != len(cities):
        raise ValueError("Expected a nonempty Moroccan cohort with unique city IDs")

    records = []
    excluded_months = Counter()
    winners = Counter({method: 0 for method in METHOD_FIELDS})
    for city in cities:
        ev = city["eval_2022_2025"]
        monthly = city["monthly_2022_2025"]
        excluded = [m["ym"] for m in monthly if not m["elig"]]
        if (
            len(monthly) != ev["n_months_total"] or len(monthly) != len(OPEN_MONTHS)
            or {m["ym"] for m in monthly} != OPEN_MONTHS
            or len(excluded) != ev["n_partial_withheld"]
            or len(monthly) - len(excluded) != ev["n_paired_eligible"]
        ):
            raise ValueError(f"Inconsistent open monthly cohort for {city['city_id']}")
        excluded_months.update(excluded)
        status = city["status"]
        if status not in ("raw_only", "calibrated_local"):
            raise ValueError(f"Unexpected city status for {city['city_id']}")
        values = {method: ev[field] for method, field in METHOD_FIELDS.items()}
        available = [method for method, value in values.items() if value is not None]
        expected = list(METHOD_FIELDS) if status == "calibrated_local" else ["raw_handover"]
        if not ev["n_paired_eligible"]:
            expected = []
        if available != expected or any(
            not isfinite(values[method]) or values[method] < 0 for method in available
        ):
            raise ValueError(f"Invalid published MAEs for {city['city_id']}")

        lowest = []
        if status == "calibrated_local" and available:
            best_mae = min(values.values())
            lowest = [method for method in values if values[method] == best_mae]
            if ev["best_mae_method"] != lowest[0]:
                raise ValueError(f"Inconsistent published winner for {city['city_id']}")
            if len(lowest) == 1:
                winners[lowest[0]] += 1
        elif ev["best_mae_method"] is not None:
            raise ValueError(f"Unexpected winner for {city['city_id']}")

        records.append({
            "city_id": city["city_id"],
            "name": city["name"],
            "status": status,
            "raw_only_reason": city["raw_only_reason"],
            "eligible_months": ev["n_paired_eligible"],
            "excluded_months": len(excluded),
            "mae": values,
            "lowest_mae_methods": lowest,
        })

    comparable = [r for r in records if r["lowest_mae_methods"]]
    if not comparable:
        raise ValueError("No city boxes with comparable MAEs")

    def city_mean(rows, method):
        return mean(r["mae"][method] for r in rows)

    eligible = sum(r["eligible_months"] for r in comparable)
    return {
        "box_status_counts": dict(Counter(r["status"] for r in records)),
        "eligible_box_months": sum(r["eligible_months"] for r in records),
        "excluded_box_months": sum(excluded_months.values()),
        "excluded_boxes_by_month": dict(sorted(excluded_months.items())),
        "compared_boxes": len(comparable),
        "compared_eligible_box_months": eligible,
        "unique_lowest_mae_counts": winners,
        "tied_boxes": sum(len(r["lowest_mae_methods"]) > 1 for r in comparable),
        "equal_box_mean_mae": {
            method: round(city_mean(comparable, method), 8) for method in METHOD_FIELDS
        },
        "equal_box_month_mean_mae": {
            method: round(sum(r["eligible_months"] * r["mae"][method] for r in comparable) / eligible, 8)
            for method in METHOD_FIELDS
        },
        "lowest_equal_box_mae_without_each_box": {
            omitted["city_id"]: min(
                METHOD_FIELDS,
                key=lambda method: city_mean([r for r in comparable if r is not omitted], method),
            )
            for omitted in comparable
        } if len(comparable) > 1 else {},
        "boxes": records,
    }


def annual_check(bundle):
    """Cross-check published box MAEs and show variation by year where monthly rates exist."""
    fields = {"raw_handover": "r_viirs", "stage_a_point": "r_stage_a", "residual_ai": "r_ai"}
    by_year = {str(year): [] for year in range(2022, 2026)}
    for city in bundle["cities"]:
        if city["country"] != "Morocco" or city["status"] != "calibrated_local":
            continue
        rows = [m for m in city["monthly_2022_2025"] if m["elig"]]
        for row in rows:
            if any(row[k] is None or not isfinite(row[k]) or row[k] < 0
                   for k in ("r_aqua", *fields.values())):
                raise ValueError(f"Missing or invalid eligible rate for {city['city_id']}")
            by_year[row["ym"][:4]].append(row)
        for method, field in fields.items():
            replay = mean(abs(r[field] - r["r_aqua"]) for r in rows)
            published = city["eval_2022_2025"][METHOD_FIELDS[method]]
            # Two six-decimal rates and the reported MAE each contribute half a unit.
            if abs(replay - published) > 1.5e-6 + 1e-12:
                raise ValueError(f"Monthly MAE mismatch for {city['city_id']} {method}")
    return {
        year: {
            "box_months": len(rows),
            "distinct_months": len({r["ym"] for r in rows}),
            "mae": {method: round(mean(abs(r[field] - r["r_aqua"]) for r in rows), 8)
                    for method, field in fields.items()},
        }
        for year, rows in by_year.items() if rows
    }


if __name__ == "__main__":
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    print(json.dumps({**summarize(data), "annual_from_monthly_rates": annual_check(data)}, indent=2))
