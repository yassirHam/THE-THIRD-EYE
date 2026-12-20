"""Tests for zero-preserving and retrospective regime-adaptive harmonization."""

import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_regime_adaptive_harmonizer_numbers_and_frontend_parity():
    from benchmark import regime_adaptive_harmonizer as rah

    full = rah.report()
    summary = rah.frontend_summary(full)
    ui = json.loads((ROOT / "frontend/src/content/regimeHarmonizer.json").read_text(encoding="utf-8"))

    assert ui == summary
    assert full["all_43_primary"]["n_geographies"] == 43
    assert full["all_43_primary"]["total_eligible_months"] == 1449
    assert full["zero_detection_audit"]["city_eligible_box_months"] == 1377
    assert full["zero_detection_audit"]["city_zero_viirs_box_months"] == 884
    assert full["zero_detection_audit"]["cities_improved_by_zero_gate"] == 37
    assert full["zero_detection_audit"]["cities_worse_by_zero_gate"] == 1
    assert full["zero_detection_audit"]["cities_residual_ai_beats_raw_before"] == 8
    assert full["zero_detection_audit"]["cities_residual_ai_beats_raw_after_zero_gate"] == 14

    mw = full["all_43_primary"]["month_weighted_mae"]
    assert mw["regime_adaptive"] < mw["raw"] < mw["a_h"] < mw["residual_ai_zp"] < mw["residual_ai"]
    assert full["all_43_primary"]["selected_for_ai_count"] == 6
    assert set(full["all_43_primary"]["selected_for_ai_ids"]) >= {"GAUL-3218", "GAUL-826"}


def test_regime_selection_is_invariant_to_evaluation_targets():
    """Perturbing 2022-2025 Aqua targets must never alter which method is selected."""
    from benchmark import regime_adaptive_harmonizer as rah

    cities = json.loads(rah.CITIES_PATH.read_text(encoding="utf-8"))
    bench = json.loads(rah.BENCHMARK_PATH.read_text(encoding="utf-8"))
    model = json.loads(rah.MODEL_PATH.read_text(encoding="utf-8"))

    baseline = rah.analyze(cities, bench, model)

    perturbed_cities = copy.deepcopy(cities)
    for c in perturbed_cities["cities"]:
        for m in c.get("monthly_2022_2025", []):
            if m.get("r_aqua") is not None:
                m["r_aqua"] = float(m["r_aqua"]) + 1.25

    perturbed_bench = copy.deepcopy(bench)
    for case in perturbed_bench["cases"]:
        if "observations" in case and "aqua_target_rate" in case["observations"]:
            case["observations"]["aqua_target_rate"] = float(case["observations"]["aqua_target_rate"]) + 1.25

    after = rah.analyze(perturbed_cities, perturbed_bench, model)
    assert after["all_43_primary"]["selected_for_ai_ids"] == baseline["all_43_primary"]["selected_for_ai_ids"]
    for g1, g2 in zip(baseline["geographies"], after["geographies"], strict=True):
        assert g1["selected_primary"] == g2["selected_primary"]


def test_city_disagreements_and_simple_baselines():
    from benchmark import regime_adaptive_harmonizer as rah

    data = rah.frontend_summary()
    audit = data["zero_detection_audit"]["zero_viirs_by_aqua"]
    assert audit["aqua_positive"] == {
        "months": 125, "original_mae": 0.038974, "zero_rule_mae": 0.04455, "worse": 89, "better": 0,
    }
    assert audit["aqua_zero"]["months"] == 759 and audit["aqua_zero"]["better"] == 521
    mw = data["all_43"]["month_weighted_mae"]
    assert mw["raw_cities_regional_residual_ai"] == 0.017908
    assert mw["raw_cities_regional_a_h"] == 0.017929
    assert mw["raw_cities_regional_a_h"] < mw["regime_adaptive"]
    cities = data["cities_41"]["month_weighted_mae"]
    assert sorted(cities, key=cities.get) == ["raw", "regime_adaptive", "a_h", "residual_ai_zp", "residual_ai"]
    routed = [g for g in data["selected_for_ai"] if g["scope"] == "city"]
    assert len(routed) == 4
    assert all(g["mae"]["raw"] < g["mae"]["residual_ai_zp"] for g in routed)
