"""Tests for counterfactual evidence simulator, k* tipping-point solver, and UI parity."""

import json
from pathlib import Path

from benchmark import counterfactual_stability as cs

ROOT = Path(__file__).resolve().parents[1]


def test_counterfactual_stability_and_frontend_parity():
    full = cs.report()
    summary = cs.frontend_summary(full)
    ui = json.loads((ROOT / "frontend/src/content/counterfactualEvidence.json").read_text(encoding="utf-8"))

    assert ui == summary
    iss = full["issued_stability_summary"]
    assert iss["n_issued_open_months"] == 38
    assert (
        iss["k_star_1_week_fragile"]
        + iss["k_star_2_weeks"]
        + iss["k_star_3_plus_weeks"]
        + iss["survives_all_nonempty_week_subsets"]
        == 38
    )
    assert len(full["months"]) == 96
    assert len(full["three_day_replays"]) == 5

    # Verify California July 2024 explicitly marks genuinely unavailable NASA archive weeks
    jul24 = next(m for m in full["months"] if m["case_id"] == "GAUL-3218:2024-07")
    assert jul24["paired_comparison_eligible"] is False
    assert jul24["unavailable_weeks_count"] >= 2
    assert any(w["status"] == "genuinely_unavailable" for w in jul24["weeks"])

    # Verify 3-day-block subsets reproduce exact full-month & 21-day counts
    for rep in full["three_day_replays"]:
        assert set(rep["subsets"].keys()) == {"000", "100", "010", "001", "110", "101", "011", "111"}
        assert rep["subsets"]["000"]["days_observed"] == 21
        assert rep["subsets"]["111"]["days_observed"] == rep["days_in_month"]
        assert rep["subsets"]["111"]["production_calendar_complete"] is True
        assert rep["subsets"]["000"]["production_calendar_complete"] is False
        assert len(rep["multi_budget_optimizer"]) == 4
