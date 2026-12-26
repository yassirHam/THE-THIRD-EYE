"""Check jury-facing claims against published data without opening holdout inputs."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUMMARY = (ROOT / "docs/submission/ONE_PAGE_RESULTS.md").read_text(encoding="utf-8").replace("**", "")


def load(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def test_holdout_table_and_relative_gain():
    results = load("eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json")
    methods = {
        "Raw handover": "baseline_a_raw_handover",
        "Single factor": "baseline_b_point_a_h",
        "Single factor with uncertainty gate": "baseline_e_residual_ablation",
        "Residual AI with uncertainty gate": "baseline_e_residual_ai",
    }
    for label, key in methods.items():
        counts = results[key]["confusion_breakdown"]
        mae = results[key]["all_predictions_rate_error"]["mae"]
        correct = counts["correct_directional"]
        unsupported = counts["unsupported_directional_claims"]
        assert counts["n_total"] == 46
        assert f"| {label} | {mae:.5f} | {correct} | {unsupported} |" in SUMMARY
    ai = results["baseline_e_residual_ai"]
    ablation = results["baseline_e_residual_ablation"]
    gain = 1 - ai["all_predictions_rate_error"]["mae"] / ablation["all_predictions_rate_error"]["mae"]
    assert f"reduced mean absolute error by {gain:.1%}" in SUMMARY
    assert ai["confusion_breakdown"]["abstentions_on_decisive_ref"] == 6
    assert ai["confusion_breakdown"]["abstentions_on_within_margin_ref"] == 15


def test_open_thresholds_and_default_are_distinct():
    audit = load("benchmark/risk_coverage_results.json")
    maxima = audit["zero_error_max_claims"]
    assert maxima["raw_handover_gated"] == maxima["seasonal_competitor_gated"]
    assert f"each reached {maxima['raw_handover_gated']} claims" in SUMMARY
    assert f"{maxima['residual_ai']} for Residual AI and {maxima['ablation_a_h_gated']} without" in SUMMARY
    default = load("benchmark/reproduced_eval_summary.json")["baseline_e_residual_ai"]["confusion_breakdown"]
    assert f"answered {default['correct_directional']} of {audit['n_decisive_reference']}" in SUMMARY


def test_case_and_transfer_limits():
    cases = load("frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json")["cases"]
    july = next(c for c in cases if c["case_id"] == "GAUL-3218:2024-07")
    diagnostic = july["matched_date_diagnostic"]
    matched = diagnostic["view_2_matched_dates_fixed_aqua"]
    assert f"{matched['share_of_total_gap_percent']:.1f}% of the gap" in SUMMARY
    report = load("benchmark/regional_transfer_top_end.json")
    assert report["status"] == "insufficient_overlap"
    assert f"only {report['eligible_evaluation_months']} months" in SUMMARY
    assert len(report["source_sha256"]) == 7
    assert all("/" not in name and "\\" not in name for name in report["source_sha256"])
    for base in ("frontend/public/artifacts", "artifact_pipeline/build/bundle"):
        assert load(f"{base}/ieee_benchmark/regional_transfer_top_end.json") == report

    morocco_rif = load("benchmark/regional_transfer_morocco_rif.json")
    assert morocco_rif["region"]["id"] == "MA-RIF-MIDDLE-ATLAS-V1"
    assert morocco_rif["status"] == "evaluated"
    assert morocco_rif["eligible_evaluation_months"] == 28
    assert morocco_rif["methods"]["local_residual"]["correct"] == 3
    assert morocco_rif["methods"]["local_residual"]["wrong"] == 0
    assert morocco_rif["methods"]["shared_residual"]["correct"] == 2
    assert morocco_rif["methods"]["shared_residual"]["wrong"] == 0
    for base in ("frontend/public/artifacts", "artifact_pipeline/build/bundle"):
        assert load(f"{base}/ieee_benchmark/regional_transfer_morocco_rif.json") == morocco_rif


def test_appendix_matches_city_and_year_evidence():
    from benchmark.year_block_sensitivity import estimate

    appendix = (ROOT / "docs/SCIENTIFIC_APPENDIX.md").read_text(encoding="utf-8")
    city = load("frontend/public/artifacts/global_cities/global_cities_summary.json")["method_comparison_summary"]
    counts = city["lowest_mae_winner_counts"]
    assert f"Across {city['n_calibrated_cities_scored']} locally calibrated boxes" in appendix
    assert f"raw VIIRS had the lowest MAE in {counts['raw_handover']}" in appendix
    assert f"single-factor calibration in {counts['stage_a_point']}" in appendix
    assert f"seasonal ratio in {counts['seasonal_ratio']} and Residual AI in {counts['residual_ai']}" in appendix
    result = estimate()
    assert result["year_resamples"] == 256
    assert f"{result['paired_mae_reduction']:.6f}" in appendix
    low, high = result["central_95_percent"]
    assert f"{low:+.6f} to {high:+.6f}".replace("-", "−") in appendix
    assert f"{result['omit_year'][2022]:.6f}".replace("-", "−") in appendix


def test_stage_a_decisions():
    counts = load("benchmark/reproduced_eval_summary.json")["baseline_d_stage_a_finite_audit"]["confusion_breakdown"]
    details = (ROOT / "docs/DETAILED_RESULTS.md").read_text(encoding="utf-8")
    correct = counts["correct_directional"]
    wrong = counts["opposite_direction_reversals"]
    assert f"answered `{correct + wrong}` of 48 decisive cases, with **{correct} correct directions**" in details
    assert f"`{wrong}` opposite reversal" in details


def test_sensor_product_labels_and_footprints():
    import re

    src = ROOT / "frontend/src"
    # FIRMS point products may use 375 m. These views compare daily gridded products.
    for name in ("lab/GuidedLab.tsx", "mission/GuidedFireCases.tsx", "pages/Lab.tsx",
                 "story/ScienceBriefing.tsx", "story/Intro.tsx", "three/SensorGrid.tsx"):
        text = (src / name).read_text(encoding="utf-8")
        assert not re.search(r"\b375[ -]*m|0[.]375[ -]*km", text, re.I), name
    methods = (src / "pages/Methods.tsx").read_text(encoding="utf-8")
    assert re.search(r"VNP14A1.*750 m.*1 km", methods)
    grid = (src / "three/SensorGrid.tsx").read_text(encoding="utf-8")
    assert "1000.0 / 750.0" in grid


def test_moroccan_calibration_counts():
    cities = load("frontend/public/artifacts/global_cities/global_cities_summary.json")["cities"]
    morocco = [city for city in cities if city["country"] == "Morocco"]
    assert len(morocco) == 21
    assert sum(city["status"] == "calibrated_local" for city in morocco) == 7
    assert sum(city["status"] == "raw_only" for city in morocco) == 14


def test_public_decision_flags_and_pilot_keys():
    bench = load("frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json")
    assert bench["pilot_study"] == load("benchmark/pilot_sets.json")
    for case in bench["cases"]:
        ai = case["predictions"]["residual_ai"]
        reference = case["reference_aqua_to_aqua"]["label"]
        published = ai["label"] in ("increase", "decrease")
        assert case["flags"]["ai_correct_direction"] == (published and ai["label"] == reference)
        if not case["paired_comparison_eligible"]:
            assert not published
        if case["case_id"] == bench["featured_failure_case_id"]:
            assert abs(ai["effect"]) < case["practical_margin_tau"]
            assert "inside the practical margin" in bench["featured_failure_reason"]


def test_signed_date_components_close_for_all_partial_months():
    bench = load("frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json")
    diagnostics = [c["matched_date_diagnostic"] for c in bench["cases"] if not c["paired_comparison_eligible"]]
    assert len(diagnostics) == 24
    for diagnostic in diagnostics:
        a = diagnostic["view_2_matched_dates_fixed_aqua"]
        v = diagnostic["view_3_same_date_sensor_and_common_pixel"]
        total = a["date_selection_shift"] + v["sensor_shift_on_shared_dates"] + v["viirs_calendar_shift"]
        assert abs(total - diagnostic["total_raw_gap_viirs_minus_aqua"]) <= 3e-6


def test_nomination_draft_matches_verified_numbers():
    draft = (ROOT / "docs/submission/IEEE_NOMINATION_DRAFT.md").read_text(encoding="utf-8")
    sealed = load("eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json")
    open_summary = load("benchmark/reproduced_eval_summary.json")
    cities = load("frontend/public/artifacts/global_cities/global_cities_summary.json")
    top_end = load("benchmark/regional_transfer_top_end.json")

    ai_sealed = sealed["baseline_e_residual_ai"]
    ab_sealed = sealed["baseline_e_residual_ablation"]
    gain = 1 - ai_sealed["all_predictions_rate_error"]["mae"] / ab_sealed["all_predictions_rate_error"]["mae"]
    assert f"**{gain:.1%}**" in draft
    assert f"`{ai_sealed['all_predictions_rate_error']['mae']:.5f}`" in draft
    assert f"`{ab_sealed['all_predictions_rate_error']['mae']:.5f}`" in draft
    assert f"`{ai_sealed['confusion_breakdown']['correct_directional']}/31`" in draft

    ai_open = open_summary["baseline_e_residual_ai"]
    assert f"`{ai_open['confusion_breakdown']['correct_directional']}/48`" in draft
    assert f"`MAE {ai_open['all_predictions_rate_error']['mae']:.5f}`" in draft
    total_top_end = len(top_end["evaluation_years"]) * 12
    assert f"**{top_end['eligible_evaluation_months']} of {total_top_end}**" in draft
    assert f"**{len(cities['cities'])} city boxes**" in draft
    assert "https://github.com/yassirHam/THE-THIRD-EYE)" in draft

    # Parity checks for counterfactual stability, 43-geo regime harmonizer, and CA/BC burned areas
    cf = load("frontend/src/content/counterfactualEvidence.json")["issued_stability_summary"]
    assert f"`{cf['k_star_1_block_fragile']}` collapse on 1 lost block" in draft
    assert f"`{cf['k_star_2_blocks']}` on 2 blocks" in draft
    assert f"`{cf['survives_all_nonempty_block_subsets']}` survive every non-empty in-month subset" in draft
    assert f"`{cf['mean_1_block_drop_stability_pct']}%`" in draft

    rh = load("frontend/src/content/regimeHarmonizer.json")
    zd = rh["zero_detection_audit"]
    assert f"`{zd['city_zero_viirs_box_months']}/{zd['city_eligible_box_months']:,}`" in draft
    assert f"`{zd['cities_improved_by_zero_gate']}/{rh['cities_41']['n_geographies']}`" in draft
    assert f"`{rh['all_43']['month_weighted_mae']['regime_adaptive']:.6f}`" in draft

    ca_ba = load("frontend/src/content/caBurnedArea.json")
    assert f"`{ca_ba['total_burned_acres']:,}` acres" in draft
    assert f"`{ca_ba['summary_all']['residual_ai']['same']}/{ca_ba['paired_contrasts']}`" in draft
    assert f"`ρ = {ca_ba['spearman_vs_burned_acres']['residual_ai']:.4f}`" in draft

    bc_ba = load("frontend/src/content/bcBurnedArea.json")
    assert f"`{bc_ba['total_burned_ha']:,.2f} ha`" in draft
    assert f"`{bc_ba['summary_peak_may_oct']['residual_ai']['same']}/{bc_ba['peak_season_contrasts']}`" in draft
    assert f"`ρ = {bc_ba['spearman_vs_burned_ha']['residual_ai']:.4f}`" in draft
    assert f"`ρ = {bc_ba['spearman_vs_ignition_counts']['residual_ai']:.4f}`" in draft

