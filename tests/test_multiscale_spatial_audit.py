"""Tests for Multi-Scale Spatial Evaluation Pipeline & Colab Notebook Guardrails."""

from __future__ import annotations

import ast
import calendar
import json
from pathlib import Path

import pytest

from benchmark import multiscale_spatial_audit as msa

NOTEBOOK_PATH = msa.ROOT / "notebooks/THE_THIRD_EYE_MultiScale_25km_50km_Colab.ipynb"


def test_buffer_bbox_km_monotonicity() -> None:
    plan = msa.build_multiscale_plan(cohort="all")
    assert plan["n_cities"] == 42
    for c in plan["cities"]:
        assert 0 < c["n_fp_0km"] < c["n_fp_25km"] < c["n_fp_50km"], c["city_id"]
        b0 = c["scales"]["0km"]["bbox_wsen"]
        b25 = c["scales"]["25km"]["bbox_wsen"]
        b50 = c["scales"]["50km"]["bbox_wsen"]
        assert b50[0] < b25[0] < b0[0]
        assert b50[1] < b25[1] < b0[1]
        assert b50[2] > b25[2] > b0[2]
        assert b50[3] > b25[3] > b0[3]


def test_priority_2_tiles_strict_tile_membership() -> None:
    plan = msa.build_multiscale_plan(cohort="priority")
    assert plan["cohort"] == "PRIORITY_2_TILES"
    assert set(plan["required_tiles"]) == {"h08v05", "h17v05"}
    assert plan["n_tiles"] == 2
    assert plan["n_cities"] == 15
    for c in plan["cities"]:
        assert set(c["tiles_union"]).issubset({"h08v05", "h17v05"})
        for label in ("0km", "25km", "50km"):
            assert set(c["scales"][label]["tiles"]).issubset({"h08v05", "h17v05"})


def _write_synthetic_v2_checkpoints(
    ckpt_dir: Path,
    plan: dict,
    include_sealed_date: bool = False,
) -> None:
    """Create minimal valid V2 open-years multi-scale checkpoints for priority tiles."""
    by_tile: dict[str, dict[str, dict[str, dict[str, int]]]] = {
        t: {} for t in plan["required_tiles"]
    }
    years = [2016, 2017, 2018, 2022, 2023, 2024, 2025]
    for c in plan["cities"]:
        for r_km in msa.SCALES_KM:
            s_info = c["scales"][f"{r_km}km"]
            skey = s_info["scale_key"]
            for tag, n_fp in s_info["tile_counts"].items():
                dates_map: dict[str, dict[str, int]] = {}
                for yr in years:
                    for mo in range(1, 13):
                        dip = calendar.monthrange(yr, mo)[1]
                        # Synthetic fire detections in summer months so local calibration succeeds
                        is_fire_mo = mo in (7, 8, 9)
                        for d in range(1, dip + 1):
                            d_iso = f"{yr}-{mo:02d}-{d:02d}"
                            da = 2 if (is_fire_mo and d % 5 == 0) else 0
                            dv = 3 if (is_fire_mo and d % 5 == 0) else 0
                            if yr >= 2022 and mo == 8 and d % 3 == 0:
                                da += 2
                                dv += 2
                            dates_map[d_iso] = {
                                "aqua_present": 1,
                                "viirs_present": 1,
                                "D_aqua": min(da, n_fp),
                                "O_aqua": n_fp,
                                "D_viirs": min(dv, n_fp),
                                "O_viirs": n_fp,
                            }
                if include_sealed_date:
                    dates_map["2020-07-01"] = {
                        "aqua_present": 1,
                        "viirs_present": 1,
                        "D_aqua": 0,
                        "O_aqua": n_fp,
                        "D_viirs": 0,
                        "O_viirs": n_fp,
                    }
                by_tile[tag][skey] = dates_map

    for tag, cities_map in by_tile.items():
        payload = {
            "checkpoint_schema_version": 2,
            "tile_tag": tag,
            "aqua_dates_deduplicated": True,
            "viirs_dates_deduplicated": True,
            "cities": cities_map,
        }
        (ckpt_dir / f"{tag}.json").write_text(json.dumps(payload), encoding="utf-8")


def test_synthetic_evaluate_end_to_end_and_rejects_sealed_years(tmp_path: Path) -> None:
    plan = msa.build_multiscale_plan(cohort="priority")
    good_dir = tmp_path / "open_v2"
    good_dir.mkdir()
    _write_synthetic_v2_checkpoints(good_dir, plan, include_sealed_date=False)

    res = msa.evaluate_multiscale(good_dir, cohort="priority", verify_0km_parity=False)
    assert res["cohort"] == "PRIORITY_2_TILES"
    assert res["open_years_only"] == [2016, 2017, 2018, 2022, 2023, 2024, 2025]
    assert res["observed_checkpoint_years"] == [2016, 2017, 2018, 2022, 2023, 2024, 2025]
    assert 2019 not in res["open_years_only"]
    assert res["non_extracted_years"] == [2019, 2020, 2021]
    assert res["sealed_years_excluded"] == [2020, 2021]
    assert res["matched_panel"]["all_three_scales_identical"] is True
    assert res["matched_panel"]["n_matched_cities"] == 15
    assert res["uncertainty_intervals"]["n_resamples"] == msa.BOOTSTRAP_RESAMPLES
    for label in ("0km", "25km", "50km"):
        s = res["scales"][label]
        assert s["n_cities"] == 15
        assert s["n_calibrated"] == 15
        assert s["ungated_direction"]["residual_ai"]["n"] > 0
        assert s["ungated_direction"]["residual_ai"]["accuracy_ci95_wilson"] is not None
        assert s["ai_raw_consensus"]["n"] > 0
        assert s["training_allowance_80pct_ai"]["n"] > 0

    bad_dir = tmp_path / "sealed_leak"
    bad_dir.mkdir()
    _write_synthetic_v2_checkpoints(bad_dir, plan, include_sealed_date=True)
    with pytest.raises(ValueError, match="Sealed year 2020"):
        msa.evaluate_multiscale(bad_dir, cohort="priority", verify_0km_parity=False)


def test_colab_notebook_ast_and_guardrails() -> None:
    assert NOTEBOOK_PATH.is_file()
    nb = json.loads(NOTEBOOK_PATH.read_text(encoding="utf-8"))
    code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
    assert len(code_cells) == 4

    all_source = ""
    for idx, cell in enumerate(code_cells):
        src = "".join(cell["source"])
        all_source += "\n" + src
        ast.parse(src, filename=f"{NOTEBOOK_PATH.name}#cell{idx}")

    assert "OPEN_YEARS = [2016, 2017, 2018, 2022, 2023, 2024, 2025]" in all_source
    assert "SEALED_YEARS = {2020, 2021}" in all_source
    assert "'checkpoint_schema_version': 2" in all_source
    assert "'aqua_dates_deduplicated': True" in all_source
    assert "'viirs_dates_deduplicated': True" in all_source
    assert "multiscale_25km_50km_bundle_{COHORT}.zip" in all_source
    assert "verify_0km_parity=True" in all_source
    assert "remaining_tile_years_for_footprints" in all_source
    assert "'completed_years_by_key'" in all_source
    assert "hf.visititems(" in all_source
    assert "(qa & 3) == 2" in all_source
    assert "search_with_retry(" in all_source
    assert "download_with_retry(" in all_source
    assert "VNP_Grid_Fire" not in all_source
    assert "VALID_OBS_VALUES" not in all_source


def test_checkpoint_completeness_prevents_priority_to_all_skip() -> None:
    """Switching from priority (15 cities) to all (42 cities) must NOT skip h08v05."""
    open_years = [2016, 2017, 2018, 2022, 2023, 2024, 2025]
    prio_plan = msa.build_multiscale_plan(cohort="priority")
    all_plan = msa.build_multiscale_plan(cohort="all")

    def keys_for_tile(plan: dict, tile: str) -> set[str]:
        return {
            s_info["scale_key"]
            for c in plan["cities"]
            for s_info in c["scales"].values()
            if tile in s_info["tile_counts"]
        }

    prio_h08 = keys_for_tile(prio_plan, "h08v05")
    all_h08 = keys_for_tile(all_plan, "h08v05")
    extra_h08 = all_h08 - prio_h08
    assert extra_h08, "Expected additional cities (e.g., El Paso, Paradise, Redding) on h08v05 in all cohort"
    assert any(k.startswith("US-ELPASO__") for k in extra_h08)
    assert any(k.startswith("US-PARADISE__") for k in extra_h08)
    assert any(k.startswith("US-REDDING__") for k in extra_h08)

    # Simulate a completed priority checkpoint for h08v05
    prio_doc = {
        "checkpoint_schema_version": 2,
        "tile_tag": "h08v05",
        "aqua_dates_deduplicated": True,
        "viirs_dates_deduplicated": True,
        "completed_years": open_years,
        "cities": {
            skey: {f"{y}-07-01": {"aqua_present": 1, "viirs_present": 1} for y in open_years}
            for skey in prio_h08
        },
    }
    # Under priority cohort, h08v05 is complete and can be skipped
    rem_prio, miss_prio = msa.remaining_tile_years_for_footprints(prio_doc, prio_h08, open_years)
    assert rem_prio == []
    assert miss_prio == []

    # Under all cohort, h08v05 is incomplete and must NOT be skipped
    rem_all, miss_all = msa.remaining_tile_years_for_footprints(prio_doc, all_h08, open_years)
    assert rem_all == open_years
    assert set(miss_all) == extra_h08

    # Once all keys are populated with completed_years_by_key, h08v05 can be skipped
    full_doc = {
        "checkpoint_schema_version": 2,
        "tile_tag": "h08v05",
        "aqua_dates_deduplicated": True,
        "viirs_dates_deduplicated": True,
        "completed_years": open_years,
        "completed_years_by_key": {skey: open_years for skey in all_h08},
        "cities": {
            skey: {f"{y}-07-01": {"aqua_present": 1} for y in open_years}
            for skey in all_h08
        },
    }
    rem_full, miss_full = msa.remaining_tile_years_for_footprints(full_doc, all_h08, open_years)
    assert rem_full == []
    assert miss_full == []


def test_expansion_cohort_disjoint_from_priority_and_unions_to_all() -> None:
    prio = msa.build_multiscale_plan(cohort="priority")
    exp = msa.build_multiscale_plan(cohort="expansion")
    full = msa.build_multiscale_plan(cohort="all")
    prio_ids = {c["city_id"] for c in prio["cities"]}
    exp_ids = {c["city_id"] for c in exp["cities"]}
    full_ids = {c["city_id"] for c in full["cities"]}
    assert len(prio_ids) == 15
    assert len(exp_ids) == 27
    assert prio_ids.isdisjoint(exp_ids)
    assert prio_ids | exp_ids == full_ids


def test_checked_in_multiscale_artifact_integrity() -> None:
    """Cohort-aware check for multiscaleSpatialAudit.json (works for priority, expansion, or all)."""
    assert msa.FRONTEND_OUT_PATH.is_file()
    doc = json.loads(msa.FRONTEND_OUT_PATH.read_text(encoding="utf-8"))
    assert doc["cohort"] in ("PRIORITY_2_TILES", "EXPANSION_27_CITIES", "ALL_42_CALIBRATED")
    assert doc["cohort_label"]
    assert doc["open_years_only"] == [2016, 2017, 2018, 2022, 2023, 2024, 2025]
    assert doc["observed_checkpoint_years"] == [2016, 2017, 2018, 2022, 2023, 2024, 2025]
    assert 2019 not in doc["open_years_only"]
    assert 2019 not in doc["observed_checkpoint_years"]
    assert doc["parity_0km_report"]["mismatches"] == 0
    assert doc["parity_0km_report"]["checked_cities"] == doc["matched_panel"]["n_planned_cities"]
    assert doc["matched_panel"]["equal_n_across_all_methods"] is True
    n_matched = doc["matched_panel"]["n_matched_city_months"]
    assert n_matched > 0
    for sk in ("0km", "25km", "50km"):
        sc = doc["scales"][sk]
        assert sc["mean_rate_mae"]["seasonal_ratio"] is not None
        # Every method must be evaluated on the exact same N matched city-months
        for block in (
            sc["ungated_direction"]["raw_handover"],
            sc["ungated_direction"]["stage_a_point"],
            sc["ungated_direction"]["residual_ai"],
            sc["ai_raw_consensus"],
            sc["training_allowance_80pct_ai"],
            sc["ai_raw_consensus_plus_allowance"],
        ):
            assert block["n"] == n_matched
            assert block["issued"] + block["withheld"] == n_matched
            assert block["accuracy_ci95_wilson"] is not None
    if doc["cohort"] == "ALL_42_CALIBRATED":
        assert doc["cohort_breakdown"] is not None
        assert "priority_15" in doc["cohort_breakdown"]
        assert "expansion_27" in doc["cohort_breakdown"]

    # Pillar A: Adaptive spatial resolution
    asr = doc["adaptive_spatial_resolution"]
    assert "fixed_scales_local_0km_reference" in asr
    for sk in ("25km", "50km"):
        assert asr["fixed_scales_local_0km_reference"][sk]["n"] == n_matched
    for v_key in ("allowance_ai", "consensus_plus_allowance"):
        v_blk = asr["variants"][v_key]
        assert v_blk["own_scale_reference"]["n"] == n_matched
        assert v_blk["local_0km_reference"]["n"] == n_matched
        esc_n = v_blk["scale_selection_counts"]["25km"] + v_blk["scale_selection_counts"]["50km"]
        assert v_blk["escalated_only_own_scale"]["n"] == esc_n
        assert v_blk["escalated_only_local_0km"]["n"] == esc_n
        assert sum(v_blk["scale_selection_counts"].values()) == n_matched

    # Pillar D: Spatial dependence & non-overlapping sensitivity
    sd = doc["spatial_dependence"]
    assert sd["spatial_clusters_50km"]["n_clusters"] >= 1
    assert "all_pairs" in sd["overlap_by_scale"]["50km"]
    assert len(sd["overlap_by_scale"]["50km"]["all_pairs"]) == sd["overlap_by_scale"]["50km"]["n_overlapping_pairs"]
    assert "cross_cohort_overlap_50km" in sd
    assert sd["cross_cohort_overlap_50km"]["n_pairs"] >= 1
    no_ov = sd["non_overlapping_sensitivity_50km"]
    assert no_ov["n_cities"] >= 1
    assert set(no_ov["city_ids"]).isdisjoint(set(no_ov["excluded_due_to_overlap"]))
    assert sd["country_breakdown"]

    # Pillar C: Diagnostic cases across all 5 categories
    dc = doc["diagnostic_cases"]
    for cat in ("ai_corrects_raw", "ai_introduces_error", "expansion_helps", "expansion_hurts", "all_must_abstain"):
        assert cat in dc and isinstance(dc[cat], list) and len(dc[cat]) >= 1


def test_adaptive_spatial_resolution_logic_and_scope_divergence() -> None:
    """Deterministic unit test for target-free 0 -> 25 -> 50 -> Abstain escalation and scope divergence."""
    matched_cities = ["TEST-CITY"]
    matched_by_city = {"TEST-CITY": ["2024-07", "2024-08", "2024-09"]}

    def _rec(allow: float, rows: dict[str, tuple[int, int, int, float]]) -> dict:
        # rows: ym -> (ref, raw_dir, ai_dir, r_ai); baseline=0.10
        return {
            "allowance": allow,
            "baselines": {7: {"rate": 0.10}, 8: {"rate": 0.10}, 9: {"rate": 0.10}},
            "monthly_by_ym": {ym: {"r_ai": r_ai} for ym, (_, _, _, r_ai) in rows.items()},
            "scored_by_ym": {
                ym: {"reference": ref, "raw_handover": r_dir, "residual_ai": a_dir}
                for ym, (ref, r_dir, a_dir, _) in rows.items()
            },
        }

    # Month 07: clears 0km (+1, ref=+1)
    # Month 08: fails 0km (ref=0), clears +25km (+1, ref_25km=+1 -> own-scale right, local 0km wrong!)
    # Month 09: fails all 3 scales -> Abstain
    raw_records = {
        "0km": {"TEST-CITY": _rec(0.05, {"2024-07": (1, 1, 1, 0.25), "2024-08": (0, 1, 1, 0.12), "2024-09": (1, 1, 1, 0.11)})},
        "25km": {"TEST-CITY": _rec(0.05, {"2024-07": (1, 1, 1, 0.25), "2024-08": (1, 1, 1, 0.22), "2024-09": (1, 1, 1, 0.12)})},
        "50km": {"TEST-CITY": _rec(0.05, {"2024-07": (1, 1, 1, 0.25), "2024-08": (1, 1, 1, 0.22), "2024-09": (1, 1, 1, 0.12)})},
    }
    res = msa._evaluate_adaptive_spatial_resolution(matched_cities, matched_by_city, raw_records)
    blk = res["variants"]["allowance_ai"]
    assert blk["scale_selection_counts"] == {"0km": 1, "25km": 1, "50km": 0, "abstain": 1}
    assert blk["own_scale_reference"]["correct"] == 2
    assert blk["own_scale_reference"]["issued"] == 2
    assert blk["local_0km_reference"]["correct"] == 1
    assert blk["local_0km_reference"]["false"] == 1
    assert blk["escalated_only_own_scale"]["correct"] == 1
    assert blk["escalated_only_local_0km"]["correct"] == 0
