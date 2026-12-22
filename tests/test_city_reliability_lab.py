"""Tests for Stage 2A City Reliability, Conformal Prediction & Geographic Generalization Engine."""

from __future__ import annotations

import copy
import json
import re
from typing import Any

import numpy as np
import pytest

from benchmark import city_reliability_lab as lab


@pytest.fixture(scope="module")
def lab_result() -> dict[str, Any]:
    """Compute run_all() once per module for fast in-process parity & invariant checks."""
    return lab.run_all()


@pytest.fixture(scope="module")
def dataset_rows() -> list[dict[str, Any]]:
    return lab.build_dataset()


def test_baselines_sign_parity_and_training_scope() -> None:
    baselines = json.loads(lab.BASELINES_V2_PATH.read_text(encoding="utf-8"))
    assert baselines["training_years"] == [2016, 2017, 2018]
    assert baselines["sealed_years_excluded"] == [2020, 2021]
    assert baselines["evaluation_years_excluded"] == [2022, 2023, 2024, 2025]
    assert baselines["n_calibrated_cities"] == 42
    assert len(baselines["cities"]) == 42

    summary = json.loads(lab.SUMMARY_V2_PATH.read_text(encoding="utf-8"))
    audit_v2 = json.loads(lab.AUDIT_V2_PATH.read_text(encoding="utf-8"))
    audit_by_id = {c["city_id"]: c for c in audit_v2["cities"]}

    parity = lab.verify_sign_parity(summary, audit_by_id, baselines)
    assert parity == {"checked": 1571, "mismatches": 0}


def test_exact_consensus_counts(lab_result: dict[str, Any]) -> None:
    m1 = lab_result["module1_consensus_benchmark"]
    cons = m1["ai_raw_consensus"]
    assert cons["n"] == 1571
    assert cons["issued"] == 630
    assert cons["correct"] == 488
    assert cons["false"] == 142
    assert cons["opposite_reversals"] == 43
    assert cons["unsupported_claims"] == 99


def test_no_collinear_features_and_note_count_and_scale_table(
    lab_result: dict[str, Any],
    dataset_rows: list[dict[str, Any]],
) -> None:
    # P1-1: exact collinear duplicate removed (15 distinct non-collinear features)
    assert "margin_slack_ai" not in lab.RELIABILITY_FEATURES
    assert len(lab.RELIABILITY_FEATURES) == 15
    X = lab._extract_matrix(dataset_rows, lab.RELIABILITY_FEATURES)
    assert np.linalg.matrix_rank(X) == len(lab.RELIABILITY_FEATURES)

    # P1-2: descriptive note cites exact issued residual_ai count (722, not hardcoded 741)
    note = lab_result["module2_learned_reliability_and_router"]["descriptive_full_data_feature_weights"]["note"]
    assert "722" in note
    assert "741" not in note

    # P1-3: spatial_scale_table uses paired-eligible evaluated months (37 CA, 35 BC)
    scale_by_tier = {
        r["scale_tier"]: r["n_evaluated_months"]
        for r in lab_result["module4_targets_and_spatial_scale"]["spatial_scale_context"]["table"]
    }
    assert scale_by_tier["GAUL-3218 (California)"] == 37
    assert scale_by_tier["GAUL-826 (British Columbia)"] == 35


def test_zero_leakage_target_perturbation_single_fold(dataset_rows: list[dict[str, Any]]) -> None:
    """Flipping reference labels in held-out city/year/country must not alter predictions bit-for-bit."""
    rows = dataset_rows
    X_rel = lab._extract_matrix(rows, lab.RELIABILITY_FEATURES)
    X_conf = lab._extract_matrix(rows, lab.CONFORMAL_FEATURES)
    y_orig = np.array([r["reference"] for r in rows], dtype=int)

    # 1. Single held-out city (MA-CASABLANCA) for LOCO reliability + LOCO conformal
    target_city = "MA-CASABLANCA"
    city_idx = [i for i, r in enumerate(rows) if r["city_id"] == target_city]
    rows_flip_city = copy.deepcopy(rows)
    for i in city_idx:
        rows_flip_city[i]["reference"] = -rows_flip_city[i]["reference"] if rows_flip_city[i]["reference"] != 0 else 1

    tr_issued = [i for i, r in enumerate(rows) if r["city_id"] != target_city and r["sign_ai"] != 0]
    te_issued = [i for i in city_idx if rows[i]["sign_ai"] != 0]
    y_tr_orig = np.array([1 if rows[i]["sign_ai"] == rows[i]["reference"] else 0 for i in tr_issued], dtype=int)
    y_tr_flip = np.array([1 if rows_flip_city[i]["sign_ai"] == rows_flip_city[i]["reference"] else 0 for i in tr_issued], dtype=int)
    p_orig = lab._fit_predict_reliability_fold(X_rel[tr_issued], y_tr_orig, X_rel[te_issued])
    p_flip = lab._fit_predict_reliability_fold(X_rel[tr_issued], y_tr_flip, X_rel[te_issued])
    assert np.array_equal(p_orig, p_flip)

    all_cities = sorted({r["city_id"] for r in rows})
    ma_cities = sorted({r["city_id"] for r in rows if r["country"] == "Morocco"})
    usa_cities = sorted({r["city_id"] for r in rows if r["country"] == "USA"})
    fold_idx = all_cities.index(target_city)
    rem_ma = [c for c in ma_cities if c != target_city]
    rem_us = [c for c in usa_cities if c != target_city]
    rot_ma = rem_ma[fold_idx % len(rem_ma):] + rem_ma[:fold_idx % len(rem_ma)]
    rot_us = rem_us[fold_idx % len(rem_us):] + rem_us[:fold_idx % len(rem_us)]
    tr_c = set(rot_ma[:round(0.6 * len(rot_ma))] + rot_us[:round(0.6 * len(rot_us))])
    cal_c = set(rot_ma[round(0.6 * len(rot_ma)):] + rot_us[round(0.6 * len(rot_us)):])
    tr_l = [i for i, r in enumerate(rows) if r["city_id"] in tr_c]
    cal_l = [i for i, r in enumerate(rows) if r["city_id"] in cal_c]
    y_flip_city = np.array([r["reference"] for r in rows_flip_city], dtype=int)
    assert lab._conformal_predict_split(X_conf[tr_l], y_orig[tr_l], X_conf[cal_l], y_orig[cal_l], X_conf[city_idx]) == (
        lab._conformal_predict_split(X_conf[tr_l], y_flip_city[tr_l], X_conf[cal_l], y_flip_city[cal_l], X_conf[city_idx])
    )

    # 2. Single held-out year (2025) for causal temporal reliability + temporal conformal
    yr_idx = [i for i, r in enumerate(rows) if r["year"] == 2025]
    rows_flip_yr = copy.deepcopy(rows)
    for i in yr_idx:
        rows_flip_yr[i]["reference"] = -rows_flip_yr[i]["reference"] if rows_flip_yr[i]["reference"] != 0 else 1

    tr_t_iss = [i for i, r in enumerate(rows) if r["year"] < 2025 and r["sign_ai"] != 0]
    te_t_iss = [i for i in yr_idx if rows[i]["sign_ai"] != 0]
    y_t_orig = np.array([1 if rows[i]["sign_ai"] == rows[i]["reference"] else 0 for i in tr_t_iss], dtype=int)
    y_t_flip = np.array([1 if rows_flip_yr[i]["sign_ai"] == rows_flip_yr[i]["reference"] else 0 for i in tr_t_iss], dtype=int)
    assert np.array_equal(
        lab._fit_predict_reliability_fold(X_rel[tr_t_iss], y_t_orig, X_rel[te_t_iss]),
        lab._fit_predict_reliability_fold(X_rel[tr_t_iss], y_t_flip, X_rel[te_t_iss]),
    )

    tr_t = [i for i, r in enumerate(rows) if r["year"] == 2022]
    cal_t = [i for i, r in enumerate(rows) if r["year"] == 2023]
    y_flip_yr = np.array([r["reference"] for r in rows_flip_yr], dtype=int)
    assert lab._conformal_predict_split(X_conf[tr_t], y_orig[tr_t], X_conf[cal_t], y_orig[cal_t], X_conf[yr_idx]) == (
        lab._conformal_predict_split(X_conf[tr_t], y_flip_yr[tr_t], X_conf[cal_t], y_flip_yr[cal_t], X_conf[yr_idx])
    )

    # 3. Held-out country (Morocco) under USA -> Morocco reliability + geographic conformal
    ma_idx = [i for i, r in enumerate(rows) if r["country"] == "Morocco"]
    rows_flip_ma = copy.deepcopy(rows)
    for i in ma_idx:
        rows_flip_ma[i]["reference"] = -rows_flip_ma[i]["reference"] if rows_flip_ma[i]["reference"] != 0 else 1

    tr_g_iss = [i for i, r in enumerate(rows) if r["country"] == "USA" and r["sign_ai"] != 0]
    te_g_iss = [i for i in ma_idx if rows[i]["sign_ai"] != 0]
    y_g_orig = np.array([1 if rows[i]["sign_ai"] == rows[i]["reference"] else 0 for i in tr_g_iss], dtype=int)
    y_g_flip = np.array([1 if rows_flip_ma[i]["sign_ai"] == rows_flip_ma[i]["reference"] else 0 for i in tr_g_iss], dtype=int)
    assert np.array_equal(
        lab._fit_predict_reliability_fold(X_rel[tr_g_iss], y_g_orig, X_rel[te_g_iss]),
        lab._fit_predict_reliability_fold(X_rel[tr_g_iss], y_g_flip, X_rel[te_g_iss]),
    )

    perm = list(np.random.default_rng(0).permutation(usa_cities))
    tr_g = [i for i, r in enumerate(rows) if r["city_id"] in set(perm[:20])]
    cal_g = [i for i, r in enumerate(rows) if r["city_id"] in set(perm[20:])]
    y_flip_ma = np.array([r["reference"] for r in rows_flip_ma], dtype=int)
    assert lab._conformal_predict_split(X_conf[tr_g], y_orig[tr_g], X_conf[cal_g], y_orig[cal_g], X_conf[ma_idx]) == (
        lab._conformal_predict_split(X_conf[tr_g], y_flip_ma[tr_g], X_conf[cal_g], y_flip_ma[cal_g], X_conf[ma_idx])
    )


def test_frontend_parity_conformal_validity_and_doc_table_parity(lab_result: dict[str, Any]) -> None:
    # Byte-for-byte parity against checked-in cityReliabilityLab.json
    existing = lab.FRONTEND_OUT_PATH.read_bytes().replace(b"\r\n", b"\n")
    assert existing == lab._canonical_bytes(lab_result)

    # Conformal validity & 25-split metadata
    conformal_protos = lab_result["module3_split_conformal"]["protocols"]
    for proto_name, proto in conformal_protos.items():
        assert proto["n_test"] > 0
        for lvl, stats in proto["levels"].items():
            if proto_name == "geographic_usa_to_morocco":
                assert stats["n_repeated_splits"] == 25
                assert len(stats["empirical_coverage_iqr"]) == 2
                assert 0.0 <= stats["splits_meeting_nominal_pct"] <= 100.0
                assert stats["empty_set_count"] <= 1
            else:
                assert stats["empty_set_count"] == 0, f"Empty sets in {proto_name}@{lvl}"
            assert 0.0 <= stats["empirical_coverage"] <= 1.0
            assert 1.0 <= stats["avg_set_size"] <= 3.0

    # Exact doc-table parity for every Module 1 row in docs/CITY_RELIABILITY_LAB.md
    doc_text = (lab.ROOT / "docs/CITY_RELIABILITY_LAB.md").read_text(encoding="utf-8")
    m1 = lab_result["module1_consensus_benchmark"]
    for method, stats in m1.items():
        pattern = rf"\|\s*`{re.escape(method)}`\s*\|\s*\*?\*?(\d+)\*?\*?\s*\|\s*[^|]+\|\s*\*?\*?(\d+)\*?\*?\s*\|\s*\*?\*?(\d+)\*?\*?\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|"
        m = re.search(pattern, doc_text)
        assert m is not None, f"Missing Module 1 row for {method} in docs/CITY_RELIABILITY_LAB.md"
        issued, correct, false_cnt, opp, unsup, missed = (int(g) for g in m.groups())
        assert issued == stats["issued"]
        assert correct == stats["correct"]
        assert false_cnt == stats["false"]
        assert opp == stats["opposite_reversals"]
        assert unsup == stats["unsupported_claims"]
        assert missed == stats["missed_changes"]
