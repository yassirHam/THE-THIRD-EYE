"""Compute exact in-month counterfactual stability, k* tipping points, and leakage-free
multi-budget acquisition across all 96 open California & British Columbia months (2022–2025)
and 5 real 3-day-block replays.
"""

from __future__ import annotations

import json
import sys
from calendar import monthrange
from datetime import date
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from science.methods.counterfactual_evidence import (
    FOOTPRINT_CELLS,
    analyze_month_partition_counterfactuals,
    analyze_three_day_replay,
)

BENCHMARK_PATH = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
REPAIR_PATH = ROOT / "benchmark/equal_budget_repair_results.json"
MODEL_PATH = ROOT / "benchmark/residual_model.json"
CALENDARS = {
    "GAUL-3218": ROOT / "frontend/public/artifacts/artifacts/ieee-real-ca-bc-v1/GAUL-3218/stage_a_own_support_v1/own_support_all_conf/2002-07_to_2025-12_ex_sealed_2020_2021/calendar.1460b45833b3bd81.json",
    "GAUL-826": ROOT / "frontend/public/artifacts/artifacts/ieee-real-ca-bc-v1/GAUL-826/stage_a_own_support_v1/own_support_all_conf/2002-07_to_2025-12_ex_sealed_2020_2021/calendar.ed12ea05299a8f43.json",
}
FRONTEND_OUT = ROOT / "frontend/src/content/counterfactualEvidence.json"


def _all_viirs_weeks(calendar_data: dict) -> list[dict]:
    out = []
    for series in calendar_data["weekly_series"]:
        for rec in series["records"]:
            if rec.get("sensor") == "VIIRS_SNPP":
                out.append(rec)
    return out


def _interior_viirs_weeks(calendar_data: dict, year: int, month: int) -> list[dict]:
    """Return strictly interior ISO weeks (start_date >= month_start and end_date <= month_end)."""
    m_start = date(year, month, 1)
    m_end = date(year, month, monthrange(year, month)[1])
    hits = []
    for rec in _all_viirs_weeks(calendar_data):
        sd = date.fromisoformat(rec["start_date"])
        ed = date.fromisoformat(rec["end_date"])
        if sd >= m_start and ed <= m_end:
            hits.append(rec)
    hits.sort(key=lambda r: r["start_date"])
    return hits


def _p95_training_weekly_rate(calendar_data: dict) -> float:
    vals = sorted(
        float(rec["fire_activity_index"])
        for rec in _all_viirs_weeks(calendar_data)
        if rec.get("year") in (2016, 2017, 2018)
        and rec.get("availability") == "available"
        and rec.get("fire_activity_index") is not None
    )
    if not vals:
        raise ValueError("Missing 2016-2018 VIIRS weekly records")
    idx = min(len(vals) - 1, int(0.95 * len(vals)))
    return vals[idx]


def report() -> dict:
    bench = json.loads(BENCHMARK_PATH.read_text(encoding="utf-8"))
    repair = json.loads(REPAIR_PATH.read_text(encoding="utf-8"))
    models = json.loads(MODEL_PATH.read_text(encoding="utf-8"))["by_region"]
    cals = {rid: json.loads(path.read_text(encoding="utf-8")) for rid, path in CALENDARS.items()}
    p95_by_region = {rid: _p95_training_weekly_rate(cal) for rid, cal in cals.items()}

    open_cases = [c for c in bench["cases"] if c["split"] == "open_applicability_2022_2025"]
    case_by_id = {c["case_id"]: c for c in open_cases}

    three_day_replays = []
    for rep in repair["replay_examples_2024_2025"]:
        case = case_by_id[rep["case_id"]]
        seasonal_factor = float(case["predictions"]["seasonal_ratio"]["factor_month"])
        three_day_replays.append(analyze_three_day_replay(rep, models[rep["region_id"]], seasonal_factor))

    pooled_budgets = []
    for idx, b_days in enumerate((0, 3, 6, 9)):
        entries = [r["multi_budget_optimizer"][idx] for r in three_day_replays]
        pooled_budgets.append({
            "budget_days": b_days,
            "budget_blocks": idx,
            "n_replays": len(entries),
            "random_exact_correct": round(sum(e["random_exact"]["correct_prob"] for e in entries), 3),
            "random_exact_mae": round(mean(e["random_exact"]["expected_abs_error"] for e in entries), 6),
            "earliest_correct": int(sum(e["earliest_available"]["correct"] for e in entries)),
            "earliest_mae": round(mean(e["earliest_available"]["abs_error"] for e in entries), 6),
            "highest_neighbor_correct": int(sum(e["highest_neighbor_activity"]["correct"] for e in entries)),
            "highest_neighbor_mae": round(mean(e["highest_neighbor_activity"]["abs_error"] for e in entries), 6),
            "pre_reveal_expected_sigma_correct": int(sum(e["pre_reveal_expected_sigma"]["correct"] for e in entries)),
            "pre_reveal_expected_sigma_mae": round(mean(e["pre_reveal_expected_sigma"]["abs_error"] for e in entries), 6),
            "uncertainty_aware_spread_correct": int(sum(e["uncertainty_aware_spread"]["correct"] for e in entries)),
            "uncertainty_aware_spread_mae": round(mean(e["uncertainty_aware_spread"]["abs_error"] for e in entries), 6),
            "oracle_post_reveal_min_sigma_correct": int(sum(e["oracle_post_reveal_min_sigma"]["correct"] for e in entries)),
            "oracle_post_reveal_min_sigma_mae": round(mean(e["oracle_post_reveal_min_sigma"]["abs_error"] for e in entries), 6),
        })

    monthly_profiles = []
    for case in sorted(open_cases, key=lambda c: c["case_id"]):
        rid = case["region_id"]
        interior = _interior_viirs_weeks(cals[rid], int(case["year"]), int(case["month"]))
        monthly_profiles.append(
            analyze_month_partition_counterfactuals(
                case=case,
                interior_weeks=interior,
                region_spec=models[rid],
                p95_weekly_viirs_rate=p95_by_region[rid],
            )
        )

    issued = [m for m in monthly_profiles if m["paired_comparison_eligible"] and m["published_ai_label"] in ("increase", "decrease")]
    k1 = sum(1 for m in issued if m["k_star_blocks"] == 1)
    k2 = sum(1 for m in issued if m["k_star_blocks"] == 2)
    k3_plus = sum(1 for m in issued if m["k_star_blocks"] is not None and m["k_star_blocks"] >= 3)
    rock_solid = sum(1 for m in issued if m["k_star_blocks"] is None)

    d_stars = sorted(m["d_star_days"] for m in issued if m["d_star_days"] is not None)
    return {
        "scope": "Exact in-month counterfactual partitions (strictly interior NASA ISO weeks + in-month boundary remainder) across all 96 open 2022–2025 California & British Columbia months, plus 5 real 3-day-block outage replays. Zero adjacent-month spill; frozen models unchanged.",
        "issued_stability_summary": {
            "n_issued_open_months": len(issued),
            "k_star_1_block_fragile": k1,
            "k_star_2_blocks": k2,
            "k_star_3_plus_blocks": k3_plus,
            "survives_all_nonempty_block_subsets": rock_solid,
            "mean_1_block_drop_stability_pct": round(mean(m["stability_1_block_drop_pct"] for m in issued if m["stability_1_block_drop_pct"] is not None), 1),
            "mean_2_block_drop_stability_pct": round(mean(m["stability_2_block_drop_pct"] for m in issued if m["stability_2_block_drop_pct"] is not None), 1),
            "median_d_star_days_when_collapsible": d_stars[len(d_stars) // 2] if d_stars else None,
            "median_analytical_min_days_bound": sorted(m["analytical_min_days_bound"] for m in issued if m["analytical_min_days_bound"] is not None)[len(issued) // 2],
        },
        "pooled_three_day_budgets": pooled_budgets,
        "three_day_replays": three_day_replays,
        "region_specs": {
            rid: {
                "a_h": models[rid]["a_h"],
                "usable_mean": models[rid]["usable_mean"],
                "intercept": models[rid]["intercept"],
                "weights": models[rid]["weights"],
                "feature_means": models[rid]["feature_means"],
                "feature_scales": models[rid]["feature_scales"],
                "abstention_z": models[rid]["abstention_z"],
                "error_model": models[rid]["error_model"],
                "footprint_cells": FOOTPRINT_CELLS[rid],
            }
            for rid in ("GAUL-3218", "GAUL-826")
        },
        "months": monthly_profiles,
    }


def frontend_summary(full: dict | None = None) -> dict:
    data = full if full is not None else report()
    return {
        "scope": data["scope"],
        "issued_stability_summary": data["issued_stability_summary"],
        "pooled_three_day_budgets": data["pooled_three_day_budgets"],
        "three_day_replays": data["three_day_replays"],
        "region_specs": data["region_specs"],
        "months": data["months"],
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-frontend", action="store_true", help="Write frontend/src/content/counterfactualEvidence.json")
    args = parser.parse_args()
    full = report()
    summary = frontend_summary(full)
    if args.write_frontend:
        FRONTEND_OUT.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    by_id = {m["case_id"]: m for m in summary["months"]}
    sample_ids = ["GAUL-3218:2024-07", "GAUL-3218:2025-06", "GAUL-3218:2025-09", "GAUL-826:2022-09", "GAUL-826:2022-11", "GAUL-826:2023-09", "GAUL-3218:2024-08"]
    print(json.dumps({
        "issued_stability_summary": summary["issued_stability_summary"],
        "pooled_three_day_budgets": summary["pooled_three_day_budgets"],
        "sample_months": [
            (cid, by_id[cid]["published_ai_label"], by_id[cid]["k_star_blocks"], by_id[cid]["stability_1_block_drop_pct"], by_id[cid]["analytical_min_days_bound"], by_id[cid]["recorded_blocks_count"], by_id[cid]["unavailable_blocks_count"])
            for cid in sample_ids
        ],
    }, indent=2))
