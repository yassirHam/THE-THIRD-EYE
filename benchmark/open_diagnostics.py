"""Descriptive checks on the frozen monthly open cohort. No fitting or threshold search."""

import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eval.baselines import predict_residual_ai_rate

OPEN = "open_applicability_2022_2025"


def _direction(effect, margin):
    return int(effect > margin) - int(effect < -margin)


def _measure(case, model):
    def rate(d, o):
        if not 0 <= d <= o or o <= 0:
            raise ValueError(f"Invalid counts for {case['case_id']}")
        return 1000 * d / o

    v = rate(case["viirs_d"], case["viirs_o"])
    baseline = rate(case["aqua_d_baseline"], case["aqua_o_baseline"])
    target = rate(case["aqua_d_target"], case["aqua_o_target"])
    tau = case["practical_margin_tau"]
    ref = _direction(target - baseline, tau)
    if ref != case["reference_direction"]:
        raise ValueError(f"Reference mismatch for {case['case_id']}")
    inputs = v, case["viirs_usable_fraction"], case["season_phase"], model
    ai, _, sigma = predict_residual_ai_rate(*inputs)
    factor, _, factor_sigma = predict_residual_ai_rate(*inputs, ablate_residual=True)
    if not all(math.isfinite(x) and x >= 0 for x in (ai, factor, sigma, factor_sigma)):
        raise ValueError(f"Invalid prediction for {case['case_id']}")
    z = model["abstention_z"]
    return {
        "ai_error": abs(ai - target),
        "factor_error": abs(factor - target),
        "sigma": sigma,
        "factor_sigma": factor_sigma,
        "reference": ref,
        "ai_margin_only": _direction(ai - baseline, tau),
        "ai_gated": _direction(ai - baseline, tau + z * sigma),
        "factor_shared_scale": _direction(factor - baseline, tau + z * sigma),
        "factor_recomputed_scale": _direction(factor - baseline, tau + z * factor_sigma),
    }


def _summary(rows):
    ai = mean(r["ai_error"] for r in rows)
    factor = mean(r["factor_error"] for r in rows)
    return {
        "months": len(rows),
        "factor_mae": round(factor, 8),
        "ai_mae": round(ai, 8),
        "mae_reduction_pct": round(100 * (1 - ai / factor), 2) if factor else None,
        "ai_closer": sum(r["ai_error"] < r["factor_error"] for r in rows),
        "within_one_scale": sum(r["ai_error"] <= r["sigma"] for r in rows),
    }


def diagnose(cases, models):
    groups = defaultdict(list)
    seen = set()
    rows = []
    for case in cases:
        if case["split"] != OPEN or not case["paired_comparison_eligible"]:
            continue
        rid, year, month = case["region_id"], case["year"], case["month"]
        key = rid, year, month
        if year not in range(2022, 2026) or month not in range(1, 13) or key in seen:
            raise ValueError(f"Invalid or duplicate open month {key}")
        seen.add(key)
        row = _measure(case, models[rid])
        rows.append(row)
        groups[f"{case['region_name']} {year}"].append(row)
    if len(rows) != 72:
        raise ValueError("Expected 72 eligible open region-months")

    decisions = {}
    for method in ("ai_margin_only", "ai_gated", "factor_shared_scale", "factor_recomputed_scale"):
        issued = [r for r in rows if r[method]]
        decisions[method] = {
            "issued": len(issued),
            "agree": sum(r[method] == r["reference"] for r in issued),
            "unsupported": sum(r["reference"] == 0 for r in issued),
            "reversed": sum(r[method] == -r["reference"] for r in issued),
        }
    return {
        "pooled": _summary(rows),
        "region_year": {key: _summary(groups[key]) for key in sorted(groups)},
        "decisions": decisions,
        "factor_scale_changes": sum(r["factor_sigma"] != r["sigma"] for r in rows),
        "factor_decision_changes": sum(
            r["factor_shared_scale"] != r["factor_recomputed_scale"] for r in rows
        ),
    }


def report():
    def load(name):
        return json.loads((ROOT / "benchmark" / name).read_text(encoding="utf-8"))

    return diagnose(load("cases_open_dev_applicability.json"), load("residual_model.json")["by_region"])


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
