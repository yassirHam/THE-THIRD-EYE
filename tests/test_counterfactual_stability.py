"""Tests for exact in-month counterfactual partitions, k* solver, and leakage-free acquisition."""

import copy
import json
from pathlib import Path

from benchmark import counterfactual_stability as cs
from science.methods.counterfactual_evidence import (
    FOOTPRINT_CELLS,
    analyze_three_day_replay,
    evaluate_counterfactual_state,
)

ROOT = Path(__file__).resolve().parents[1]


def test_exact_in_month_partition_zero_hidden_parity_and_ui_sync():
    full = cs.report()
    summary = cs.frontend_summary(full)
    ui = json.loads((ROOT / "frontend/src/content/counterfactualEvidence.json").read_text(encoding="utf-8"))
    models = json.loads((ROOT / "benchmark/residual_model.json").read_text(encoding="utf-8"))["by_region"]

    assert ui == summary
    assert len(full["months"]) == 96
    assert len(full["three_day_replays"]) == 5

    iss = full["issued_stability_summary"]
    assert iss["n_issued_open_months"] == 38
    assert (
        iss["k_star_1_block_fragile"]
        + iss["k_star_2_blocks"]
        + iss["k_star_3_plus_blocks"]
        + iss["survives_all_nonempty_block_subsets"]
        == 38
    )

    # Every single one of the 72 complete months must have 0 unavailable blocks,
    # exact calendar-day partition sum, and identical 0-hidden verdict vs published benchmark.
    complete_months = [m for m in full["months"] if m["paired_comparison_eligible"]]
    assert len(complete_months) == 72
    for m in complete_months:
        assert m["unavailable_blocks_count"] == 0, m["case_id"]
        assert sum(b["days_in_period"] for b in m["blocks"]) == m["days_in_month"], m["case_id"]
        assert sum(b["days_with_file"] for b in m["blocks"]) == m["days_in_month"], m["case_id"]
        st = evaluate_counterfactual_state(
            viirs_d=sum(b["viirs_d"] for b in m["blocks"]),
            viirs_o=sum(b["viirs_o"] for b in m["blocks"]),
            days_observed=sum(b["days_with_file"] for b in m["blocks"]),
            days_in_period=m["days_in_month"],
            footprint_cells=FOOTPRINT_CELLS[m["region_id"]],
            month=m["month"],
            baseline_rate=m["aqua_baseline_rate"],
            tau=m["practical_margin_tau"],
            region_spec=models[m["region_id"]],
            seasonal_factor=m["seasonal_factor"],
        )
        assert st["methods"]["residual_ai"]["label"] == m["published_ai_label"], m["case_id"]
        assert abs(st["methods"]["residual_ai"]["effect"] - m["published_ai_effect"]) <= 2e-6, m["case_id"]

    # California July 2024 remains strictly incomplete with genuinely unavailable blocks locked
    jul24 = next(m for m in full["months"] if m["case_id"] == "GAUL-3218:2024-07")
    assert jul24["paired_comparison_eligible"] is False
    assert jul24["unavailable_blocks_count"] >= 2
    assert sum(b["days_in_period"] for b in jul24["blocks"]) == 31
    assert sum(b["days_with_file"] for b in jul24["blocks"]) == 20


def test_pre_retrieval_selectors_have_zero_hidden_block_leakage():
    """Perturbing hidden block detections/support must never change pre-retrieval choices."""
    repair = json.loads((ROOT / "benchmark/equal_budget_repair_results.json").read_text(encoding="utf-8"))
    bench = json.loads((ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json").read_text(encoding="utf-8"))
    models = json.loads((ROOT / "benchmark/residual_model.json").read_text(encoding="utf-8"))["by_region"]
    case_by_id = {c["case_id"]: c for c in bench["cases"]}

    pre_retrieval_keys = (
        "earliest_available",
        "highest_neighbor_activity",
        "pre_reveal_expected_sigma",
        "uncertainty_aware_spread",
    )

    for rep in repair["replay_examples_2024_2025"]:
        sf = float(case_by_id[rep["case_id"]]["predictions"]["seasonal_ratio"]["factor_month"])
        base = analyze_three_day_replay(rep, models[rep["region_id"]], sf)

        perturbed = copy.deepcopy(rep)
        for i, bl in enumerate(perturbed["candidate_blocks"]):
            # Strongly reverse hidden block fire counts to detect any leakage
            bl["revealed_viirs_d"] = float(bl["revealed_viirs_d"]) * (5.0 if i == 0 else 0.1) + (50.0 if i == 2 else 0.0)
            bl["revealed_viirs_o"] = max(1000.0, float(bl["revealed_viirs_o"]) * (0.6 if i == 1 else 1.0))

        after = analyze_three_day_replay(perturbed, models[rep["region_id"]], sf)
        for b_base, b_after in zip(base["multi_budget_optimizer"], after["multi_budget_optimizer"], strict=True):
            for sel in pre_retrieval_keys:
                assert b_base[sel]["mask_key"] == b_after[sel]["mask_key"], (rep["replay_id"], b_base["budget_days"], sel)
