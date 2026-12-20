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

    # California July 2024 preserves all 20 observed VIIRS days across recorded + partially_recorded blocks
    jul24 = next(m for m in full["months"] if m["case_id"] == "GAUL-3218:2024-07")
    assert jul24["paired_comparison_eligible"] is False
    assert jul24["partial_blocks_count"] == 3
    assert jul24["unavailable_blocks_count"] == 0
    assert sum(b["days_in_period"] for b in jul24["blocks"]) == 31
    assert sum(b["days_with_file"] for b in jul24["blocks"] if b["status"] in ("recorded", "partially_recorded")) == 20
    assert "VIIRS missing daily files" in (jul24["ineligible_reason_plain"] or "")

    # Verify non-VIIRS exclusions cite Aqua missing files or footprint processing accurately
    apr22 = next(m for m in full["months"] if m["case_id"] == "GAUL-3218:2022-04")
    assert "Aqua missing daily files" in (apr22["ineligible_reason_plain"] or "")
    may25_bc = next(m for m in full["months"] if m["case_id"] == "GAUL-826:2025-05")
    assert "processed footprint coverage" in (may25_bc["ineligible_reason_plain"] or "")

    # Every single one of all 96 open months preserves exact observed VIIRS day count across active blocks
    for m in full["months"]:
        active_days = sum(b["days_with_file"] for b in m["blocks"] if b["status"] in ("recorded", "partially_recorded"))
        assert active_days == m["viirs_days_with_file"], m["case_id"]
        if m["k_star_blocks"] is not None:
            assert isinstance(m["d_star_days"], int) and m["d_star_days"] >= 2, m["case_id"]
        else:
            assert m["d_star_days"] is None, m["case_id"]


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


def test_minimum_days_and_blocks_via_independent_bitmask_search():
    from eval.baselines import predict_residual_ai_rate

    data = json.loads(cs.FRONTEND_OUT.read_text(encoding="utf8"))
    models = json.loads(cs.MODEL_PATH.read_text(encoding="utf8"))["by_region"]
    tested = 0
    for case in data["months"]:
        if not case["paired_comparison_eligible"] or case["published_ai_label"] not in ("increase", "decrease"):
            assert case["d_star_block_ids"] == []
            continue
        tested += 1
        blocks = case["blocks"]
        changing = []
        for mask in range(1, (1 << len(blocks)) - 1):
            retained = [b for i, b in enumerate(blocks) if mask & (1 << i)]
            lost = [b for i, b in enumerate(blocks) if not mask & (1 << i)]
            d = sum(b["viirs_d"] for b in retained)
            o = sum(b["viirs_o"] for b in retained)
            days = sum(b["days_with_file"] for b in retained)
            rid = case["region_id"]
            rate, _, sigma = predict_residual_ai_rate(
                1000 * d / o, o / (days * FOOTPRINT_CELLS[rid]),
                (case["month"] - 0.5) / 12, models[rid],
            )
            effect = rate - case["aqua_baseline_rate"]
            signed = effect if case["published_ai_label"] == "increase" else -effect
            if signed <= case["practical_margin_tau"] + sigma:
                changing.append((sum(b["days_in_period"] for b in lost),
                                 sorted(b["block_id"] for b in lost)))
        assert min((len(ids) for _, ids in changing), default=None) == case["k_star_blocks"]
        assert min(changing, default=(None, [])) == (case["d_star_days"], case["d_star_block_ids"])
    assert tested == 38
    bc = next(m for m in data["months"] if m["case_id"] == "GAUL-826:2025-09")
    assert (bc["d_star_days"], bc["d_star_block_ids"]) == (7, ["2025-W36"])
    assert data["issued_stability_summary"]["median_d_star_days_when_collapsible"] == 7


def test_boundary_blocks_expose_exact_non_contiguous_date_segments():
    data = json.loads(cs.FRONTEND_OUT.read_text(encoding="utf8"))
    by_id = {m["case_id"]: m for m in data["months"]}
    ca_jan25 = next(b for b in by_id["GAUL-3218:2025-01"]["blocks"] if b["kind"] == "boundary_remainder")
    assert ca_jan25["days_in_period"] == 10
    assert ca_jan25["is_contiguous"] is False
    assert ca_jan25["date_segments"] == [
        {"start_date": "2025-01-01", "end_date": "2025-01-05"},
        {"start_date": "2025-01-27", "end_date": "2025-01-31"},
    ]
    assert "non-contiguous" in ca_jan25["date_label"]
    assert "2025-01-01 to 2025-01-31" not in ca_jan25["date_label"]

    bc_may23 = next(b for b in by_id["GAUL-826:2023-05"]["blocks"] if b["kind"] == "boundary_remainder")
    assert bc_may23["days_in_period"] == 3
    assert bc_may23["is_contiguous"] is True
    assert bc_may23["date_segments"] == [{"start_date": "2023-05-29", "end_date": "2023-05-31"}]
    assert bc_may23["date_label"] == "2023-05-29 to 2023-05-31 (3d)"

    bc_nov23 = next(b for b in by_id["GAUL-826:2023-11"]["blocks"] if b["kind"] == "boundary_remainder")
    assert bc_nov23["days_in_period"] == 9
    assert bc_nov23["is_contiguous"] is False
    assert len(bc_nov23["date_segments"]) == 2
    assert "2023-11-01 to 2023-11-30" not in bc_nov23["date_label"]


def test_hindsight_minimum_sigma_for_every_budget():
    data = json.loads(cs.FRONTEND_OUT.read_text(encoding="utf8"))
    for replay in data["three_day_replays"]:
        for budget in replay["multi_budget_optimizer"]:
            subset = min((st["methods"]["residual_ai"]["sigma"], key)
                         for key, st in replay["subsets"].items()
                         if key.count("1") == budget["budget_blocks"])
            actual = budget["oracle_post_reveal_min_sigma"]
            assert (actual["sigma"], actual["mask_key"]) == subset
