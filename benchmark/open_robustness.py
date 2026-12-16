"""Sensitivity of open-benchmark error and coverage to fixed perturbations."""

import json
import sys
from collections import defaultdict
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from benchmark.open_diagnostics import OPEN, _measure

MULTIPLIERS = (0, 0.5, 1, 1.5, 2)


def analyze(cases, models):
    blocks = defaultdict(list)
    counts = {z: dict(issued=0, agrees=0, unsupported=0, reversed=0) for z in MULTIPLIERS}
    seen = set()
    decisive = 0
    for case in cases:
        if case["split"] != OPEN or not case["paired_comparison_eligible"]:
            continue
        region, year, month = case["region_id"], case["year"], case["month"]
        key = (year, month, region)
        if year not in range(2022, 2026) or month not in range(1, 13) or key in seen:
            raise ValueError(f"Invalid or duplicate eligible open case {key}")
        seen.add(key)
        model = models[region]
        frozen = _measure(case, model)
        blocks[(year, month)].append(frozen["factor_error"] - frozen["ai_error"])
        reference = frozen["reference"]
        decisive += reference != 0

        for z, results in counts.items():
            if z == 0:
                direction = frozen["ai_margin_only"]
            elif z == model["abstention_z"]:
                direction = frozen["ai_gated"]
            else:
                direction = _measure(case, {**model, "abstention_z": z})["ai_gated"]
            if direction:
                results["issued"] += 1
                results["agrees"] += direction == reference
                results["unsupported"] += reference == 0
                results["reversed"] += direction == -reference

    n = len(seen)
    if n != 72:
        raise ValueError(f"Expected 72 eligible open region-months, got {n}")
    all_gains = [gain for block in blocks.values() for gain in block]
    pooled = mean(all_gains)
    omissions = []
    for (year, month), removed in sorted(blocks.items()):
        gain = (sum(all_gains) - sum(removed)) / (n - len(removed))
        omissions.append({
            "omitted_month": f"{year}-{month:02d}",
            "removed_region_months": len(removed),
            "mae_gain": round(gain, 10),
            "change_from_pooled": round(gain - pooled, 10),
        })

    return {
        "eligible_region_months": n,
        "decisive_reference_months": decisive,
        "paired_mae_gain": round(pooled, 10),
        "leave_calendar_month_out": omissions,
        "allowance_stress": [
            {"sigma_multiplier": z, **row,
             "withheld": n - row["issued"],
             "eligible_coverage": round(row["issued"] / n, 6),
             "decisive_coverage": round((row["agrees"] + row["reversed"]) / decisive, 6)
             if decisive else None}
            for z, row in counts.items()
        ],
    }


def report():
    def load(name):
        return json.loads((ROOT / "benchmark" / name).read_text(encoding="utf-8"))

    return analyze(load("cases_open_dev_applicability.json"), load("residual_model.json")["by_region"])


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
