"""Tests for exploratory counterfactual fragility validation across 38 issued open months."""

from __future__ import annotations

import json
from pathlib import Path

from benchmark import fragility_validation as fv

ROOT = Path(__file__).resolve().parents[1]


def test_fragility_validation_frontend_parity_and_invariants():
    report = fv.analyze()
    ui = json.loads((ROOT / "frontend/src/content/fragilityValidation.json").read_text(encoding="utf-8"))

    assert ui == report
    assert report["n_issued_months"] == 38
    assert report["n_collapsing_under_2blk"] == 12
    assert sum(g["n_months"] for g in report["tier_breakdown"]) == 38

    by_pred = {p["predictor"]: p for p in report["predictor_comparison"]}
    assert by_pred["fragility_1blk_instability"]["auc_predicting_2blk_collapse"] > by_pred["narrow_margin_slack"]["auc_predicting_2blk_collapse"]
    assert by_pred["model_uncertainty_sigma"]["spearman_vs_full_month_abs_error"] > 0.5
    # Verify matched-slack overlap captures non-circular error amplification difference
    ov = report["matched_slack_overlap"]
    assert ov["k1_months_in_overlap"] == 10
    assert ov["non_k1_months_in_overlap"] >= 15
    assert ov["k1_mean_2blk_error_amplification"] > ov["non_k1_overlap_mean_2blk_error_amplification"]
    assert ov["k1_mean_peak_block_share"] > ov["non_k1_overlap_mean_peak_block_share"]
