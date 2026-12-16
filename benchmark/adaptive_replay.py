"""Replay prior-year estimator selection on previously examined open months."""

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
OPEN = "open_applicability_2022_2025"
YEARS = tuple(range(2022, 2026))
REGIONS = ("GAUL-3218", "GAUL-826")
METHODS = ("raw_handover", "stage_a_point", "seasonal_ratio", "residual_ai")
FALLBACK = "stage_a_point"
MIN_PRIOR_YEARS = 2
MIN_PRIOR_MONTHS = 12
SCALE = 1_000_000


def _rate_units(rate):
    if type(rate) not in (int, float) or not math.isfinite(rate) or rate < 0:
        raise ValueError("Expected a finite, nonnegative public rate")
    units = round(rate * SCALE)
    if rate != units / SCALE:
        raise ValueError("Expected public rates rounded to six decimal places")
    return units


def public_errors(cases):
    """Read errors on the common public cohort and preserve its year boundaries."""
    errors = {(region, year): [] for region in REGIONS for year in YEARS}
    seen = set()
    for case in cases:
        if case["split"] != OPEN:
            continue
        region, year, month = case["region_id"], case["year"], case["month"]
        if (region, year) not in errors or month not in range(1, 13):
            raise ValueError("Unexpected open case coordinates")
        case_id = f"{region}:{year}-{month:02d}"
        if case["case_id"] != case_id or case_id in seen:
            raise ValueError(f"Duplicate or mismatched case identifier {case_id}")
        seen.add(case_id)
        if type(case["paired_comparison_eligible"]) is not bool:
            raise ValueError(f"Missing eligibility flag for {case_id}")
        if not case["paired_comparison_eligible"]:
            continue
        target = _rate_units(case["observations"]["aqua_target_rate"])
        errors[region, year].append({
            method: abs(_rate_units(case["predictions"][method]["target_rate"]) - target)
            for method in METHODS
        })

    if len(seen) != len(errors) * 12 or sum(map(len, errors.values())) != 72:
        raise ValueError("Expected 96 public open region-months and 72 eligible region-months")
    return errors


def choose(prior):
    """Choose on pooled eligible months in preceding years from one region."""
    training = [row for block in prior for row in block]
    if sum(bool(block) for block in prior) < MIN_PRIOR_YEARS or len(training) < MIN_PRIOR_MONTHS:
        return FALLBACK, True
    return min(METHODS, key=lambda method: sum(row[method] for row in training)), False


def replay(cases):
    errors = public_errors(cases)
    selection_log = []
    scored = []
    for region in REGIONS:
        prior = []
        for year in YEARS:
            selection, fallback = choose(prior)
            current = errors[region, year]
            selection_log.append({
                "region": region, "year": year, "method": selection, "fallback": fallback,
                "prior_eligible_months": sum(map(len, prior)),
                "prior_years": [prior_year for prior_year, block in zip(YEARS, prior) if block],
                "scored_months": len(current),
            })
            scored.extend((row, selection, fallback) for row in current)
            prior.append(current)

    def summarize(rows):
        if not rows:
            return {"months": 0, "mae": None}
        totals = {method: sum(row[method] for row, _, _ in rows) for method in METHODS}
        totals["adaptive"] = sum(row[selection] for row, selection, _ in rows)
        return {
            "months": len(rows),
            "mae": {method: round(total / (SCALE * len(rows)), 8)
                    for method, total in totals.items()},
        }

    return {
        "selections": selection_log,
        "all_years_including_fallback": summarize(scored),
        "years_with_sufficient_history": summarize([row for row in scored if not row[2]]),
    }


if __name__ == "__main__":
    bundle = json.loads(SOURCE.read_text(encoding="utf-8"))
    print(json.dumps(replay(bundle["cases"]), indent=2))
