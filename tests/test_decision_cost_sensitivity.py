"""Tests for dimensionless decision-cost sensitivity analysis (open 72 & sealed 46)."""

from __future__ import annotations

import json
from pathlib import Path

from benchmark import decision_cost_sensitivity as dcs

ROOT = Path(__file__).resolve().parents[1]


def test_decision_cost_sensitivity_frontend_parity_and_crossovers():
    report = dcs.analyze()
    ui = json.loads((ROOT / "frontend/src/content/decisionCostSensitivity.json").read_text(encoding="utf-8"))

    assert ui == report
    assert report["open_72"]["n_eligible_months"] == 72
    assert report["sealed_46"]["n_eligible_months"] == 46

    open_x = report["open_72"]["crossover_lambda_for_residual_ai_gated"]
    assert open_x["raw_handover"] == 1.6667
    assert open_x["stage_a_point"] == 1.6667
    assert open_x["seasonal_ratio"] == 2.0
    assert open_x["residual_ablation_gated"] is None

    sealed_x = report["sealed_46"]["crossover_lambda_for_residual_ai_gated"]
    assert sealed_x["stage_a_point"] == 1.25
    assert sealed_x["stage_a_audit"] == 1.25
    assert sealed_x["raw_handover"] == 2.0
    assert sealed_x["residual_ablation_gated"] is None

    # High false-claim penalty (λ = 5) favors zero-false-claim gated reporting on both splits
    open_l5 = next(r for r in report["open_72"]["sweep"] if r["lambda_false_to_withheld"] == 5.0)
    assert open_l5["winning_methods"] == ["residual_ai_gated"]
    sealed_l5 = next(r for r in report["sealed_46"]["sweep"] if r["lambda_false_to_withheld"] == 5.0)
    assert sealed_l5["winning_methods"] == ["residual_ablation_gated"]
    assert sealed_l5["losses"]["residual_ai_gated"]["loss"] == 6.0
    assert sealed_l5["losses"]["stage_a_point"]["loss"] == 21.0


def test_lambda_two_preserves_ties_on_both_splits():
    report = dcs.analyze()
    for split, comparator, expected in (
        ("open_72", "seasonal_ratio", 10),
        ("sealed_46", "raw_handover", 6),
    ):
        row = next(r for r in report[split]["sweep"] if r["lambda_false_to_withheld"] == 2)
        assert row["losses"]["residual_ai_gated"]["loss"] == row["losses"][comparator]["loss"] == expected
        winners = {"seasonal_ratio", "residual_ai_gated"} if split == "open_72" else {"residual_ablation_gated"}
        assert set(row["winning_methods"]) == winners
