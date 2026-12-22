"""Stage 2A: Scientific Reliability, Conformal Prediction & Geographic Generalization Engine.

Reproducible from checked-in public files alone:
  - frontend/public/artifacts/global_cities/global_cities_summary_v2.json
  - frontend/public/artifacts/global_cities/city_direction_audit_open_v2.json
  - benchmark/city_training_baselines_v2.json

Strictly research/exploratory over the 42 calibrated city boxes (1,571 paired
box-months in 2022-2025). Never modifies frozen CA/BC production models or
touches sealed 2020-2021 observations.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from benchmark import city_direction_audit as audit
from benchmark import city_uncertainty

ROOT = Path(__file__).resolve().parent.parent
SUMMARY_V2_PATH = ROOT / "frontend/public/artifacts/global_cities/global_cities_summary_v2.json"
AUDIT_V2_PATH = ROOT / "frontend/public/artifacts/global_cities/city_direction_audit_open_v2.json"
BASELINES_V2_PATH = ROOT / "benchmark/city_training_baselines_v2.json"
FRONTEND_OUT_PATH = ROOT / "frontend/src/content/cityReliabilityLab.json"

TAU = audit.TAU  # 0.01
HALF_UNIT = audit.HALF_UNIT  # 0.000005

RELIABILITY_FEATURES = [
    "abs_ai_minus_raw",
    "abs_ai_minus_stage_a",
    "fold_rel_spread",
    "a_h_full",
    "log1p_r_viirs",
    "abs_effect_ai",
    "abs_effect_raw",
    "z_score_ai",
    "consensus_raw_ai",
    "consensus_3way",
    "oof_mae_2016_2018",
    "training_allowance",
    "sin1",
    "cos1",
    "log1p_n_fp",
]

CONFORMAL_FEATURES = [
    "effect_raw",
    "effect_stage_a",
    "effect_ai",
    "signed_margin_ai",
    "signed_margin_raw",
    "abs_ai_minus_raw",
    "fold_rel_spread",
    "log1p_r_viirs",
    "training_allowance",
    "oof_sigma_hat",
    "sin1",
    "cos1",
    "log1p_n_fp",
]

THRESHOLD_SWEEP = [0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90]
CONFORMAL_LEVELS = [0.80, 0.85, 0.90]
CLASSES = (-1, 0, 1)


def _canonical_bytes(payload: Any) -> bytes:
    return (json.dumps(payload, sort_keys=True, indent=2, allow_nan=False) + "\n").encode("utf-8")


def _sign_from_effect(effect: float) -> int:
    if effect > TAU:
        return 1
    if effect < -TAU:
        return -1
    return 0


def _signed_margin(effect: float) -> float:
    mag = abs(effect) - TAU
    if mag <= 0.0:
        return 0.0
    return mag if effect > 0.0 else -mag


def export_training_baselines(open_v2_dir: Path, out_path: Path = BASELINES_V2_PATH) -> dict[str, Any]:
    """Export strictly 2016-2018 training baselines and 80pct sensor allowances for 42 calibrated cities."""
    summary = json.loads(SUMMARY_V2_PATH.read_text(encoding="utf-8"))
    audit_v2 = json.loads(AUDIT_V2_PATH.read_text(encoding="utf-8"))
    audit_by_id = {c["city_id"]: c for c in audit_v2["cities"]}

    tiles: dict[str, Any] = {}
    cities_out: dict[str, Any] = {}

    for city in summary["cities"]:
        if city["status"] != "calibrated_local":
            continue
        cid = city["city_id"]
        for tag in city["tiles"]:
            if tag not in tiles:
                tiles[tag] = audit._load_tile(open_v2_dir / f"{tag}.json")
        _, baselines = audit._local_record(city, tiles)
        allowance = city_uncertainty._training_allowance(tiles, city)
        monthly_rates = {str(m): float(baselines[m]["rate"]) for m in range(1, 13)}
        cities_out[cid] = {
            "city_id": cid,
            "country": city["country"],
            "name": city["name"],
            "monthly_aqua_baselines_2016_2018": monthly_rates,
            "training_sensor_allowance_80pct": float(allowance),
        }

    if len(cities_out) != 42:
        raise ValueError(f"Expected 42 calibrated cities, got {len(cities_out)}")

    payload = {
        "schema_version": 2,
        "training_years": [2016, 2017, 2018],
        "sealed_years_excluded": [2020, 2021],
        "evaluation_years_excluded": [2022, 2023, 2024, 2025],
        "n_calibrated_cities": len(cities_out),
        "cities": cities_out,
    }

    # Verify 100% sign parity against city_direction_audit_open_v2.json
    parity = verify_sign_parity(summary, audit_by_id, payload)
    if parity["mismatches"] != 0 or parity["checked"] != 1571:
        raise ValueError(f"Sign parity check failed: {parity}")

    out_path.write_bytes(_canonical_bytes(payload))
    return payload


def verify_sign_parity(
    summary: dict[str, Any],
    audit_by_id: dict[str, Any],
    baselines_doc: dict[str, Any],
) -> dict[str, int]:
    """Verify 100% sign parity (1,571/1,571) for raw_handover, stage_a_point, residual_ai."""
    checked = 0
    mismatches = 0
    for city in summary["cities"]:
        if city["status"] != "calibrated_local":
            continue
        cid = city["city_id"]
        b_city = baselines_doc["cities"][cid]
        monthly_base = b_city["monthly_aqua_baselines_2016_2018"]
        audit_rows = {r["ym"]: r for r in audit_by_id[cid]["scored_months"]}

        for row in city["monthly_2022_2025"]:
            if not row["elig"]:
                continue
            ym = row["ym"]
            m_str = str(int(ym[-2:]))
            base = monthly_base[m_str]
            a_row = audit_rows[ym]

            s_raw = _sign_from_effect(row["r_viirs"] - base)
            s_sa = _sign_from_effect(row["r_stage_a"] - base)
            s_ai = _sign_from_effect(row["r_ai"] - base)

            checked += 1
            if (
                s_raw != a_row["raw_handover"]
                or s_sa != a_row["stage_a_point"]
                or s_ai != a_row["residual_ai"]
            ):
                mismatches += 1
    return {"checked": checked, "mismatches": mismatches}


def build_dataset(
    summary: dict[str, Any] | None = None,
    audit_v2: dict[str, Any] | None = None,
    baselines_doc: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Build the 1,571-row decision-time feature table for the 42 calibrated cities."""
    if summary is None:
        summary = json.loads(SUMMARY_V2_PATH.read_text(encoding="utf-8"))
    if audit_v2 is None:
        audit_v2 = json.loads(AUDIT_V2_PATH.read_text(encoding="utf-8"))
    if baselines_doc is None:
        baselines_doc = json.loads(BASELINES_V2_PATH.read_text(encoding="utf-8"))

    audit_by_id = {c["city_id"]: c for c in audit_v2["cities"]}
    parity = verify_sign_parity(summary, audit_by_id, baselines_doc)
    if parity["mismatches"] != 0 or parity["checked"] != 1571:
        raise ValueError(f"Sign parity check failed: {parity}")

    rows: list[dict[str, Any]] = []
    for city in summary["cities"]:
        if city["status"] != "calibrated_local":
            continue
        cid = city["city_id"]
        cal = city["calibration"]
        b_city = baselines_doc["cities"][cid]
        monthly_base = b_city["monthly_aqua_baselines_2016_2018"]
        allowance = float(b_city["training_sensor_allowance_80pct"])
        audit_rows = {r["ym"]: r for r in audit_by_id[cid]["scored_months"]}

        fold_vals = [float(v) for v in cal["loyo_fold_a_h"].values()]
        a_h_full = float(cal["stage_a_variants"]["full_training"])
        fold_rel_spread = (max(fold_vals) - min(fold_vals)) / max(a_h_full, 1e-6)
        oof_base_sigma = float(cal["oof_base_sigma"])
        oof_rate_slope = float(cal["oof_rate_slope"])
        oof_mae = float(cal["oof_mae_2016_2018"])
        n_fp = int(city["n_fp"])

        for mrow in city["monthly_2022_2025"]:
            if not mrow["elig"]:
                continue
            ym = mrow["ym"]
            year = int(ym[:4])
            month = int(ym[-2:])
            base = float(monthly_base[str(month)])

            r_viirs = float(mrow["r_viirs"])
            r_stage_a = float(mrow["r_stage_a"])
            r_ai = float(mrow["r_ai"])

            effect_raw = r_viirs - base
            effect_stage_a = r_stage_a - base
            effect_ai = r_ai - base

            sign_raw = _sign_from_effect(effect_raw)
            sign_stage_a = _sign_from_effect(effect_stage_a)
            sign_ai = _sign_from_effect(effect_ai)
            reference = int(audit_rows[ym]["reference"])

            oof_sigma_hat = oof_base_sigma + oof_rate_slope * r_viirs
            angle = 2.0 * math.pi * month / 12.0

            rec = {
                "city_id": cid,
                "name": city["name"],
                "country": city["country"],
                "ym": ym,
                "year": year,
                "month": month,
                "n_fp": n_fp,
                "r_viirs": r_viirs,
                "r_stage_a": r_stage_a,
                "r_ai": r_ai,
                "baseline_2016_2018": base,
                "effect_raw": effect_raw,
                "effect_stage_a": effect_stage_a,
                "effect_ai": effect_ai,
                "sign_raw": sign_raw,
                "sign_stage_a": sign_stage_a,
                "sign_ai": sign_ai,
                "reference": reference,
                # Strictly decision-time features (zero r_aqua / reference leakage)
                "abs_ai_minus_raw": abs(r_ai - r_viirs),
                "abs_ai_minus_stage_a": abs(r_ai - r_stage_a),
                "fold_rel_spread": fold_rel_spread,
                "a_h_full": a_h_full,
                "log1p_r_viirs": math.log1p(max(0.0, r_viirs)),
                "abs_effect_ai": abs(effect_ai),
                "abs_effect_raw": abs(effect_raw),
                "margin_slack_ai": abs(effect_ai) - TAU,
                "z_score_ai": abs(effect_ai) / max(oof_sigma_hat, 1e-6),
                "consensus_raw_ai": 1.0 if (sign_ai != 0 and sign_ai == sign_raw) else 0.0,
                "consensus_3way": 1.0 if (sign_ai != 0 and sign_ai == sign_raw == sign_stage_a) else 0.0,
                "oof_mae_2016_2018": oof_mae,
                "training_allowance": allowance,
                "oof_sigma_hat": oof_sigma_hat,
                "signed_margin_ai": _signed_margin(effect_ai),
                "signed_margin_raw": _signed_margin(effect_raw),
                "sin1": math.sin(angle),
                "cos1": math.cos(angle),
                "log1p_n_fp": math.log1p(n_fp),
            }
            rows.append(rec)
    return rows


def score_predictions(refs: list[int], preds: list[int]) -> dict[str, Any]:
    """Compute standard directional & 3-class metrics."""
    n = len(refs)
    issued = sum(p != 0 for p in preds)
    correct = sum(p != 0 and p == r for r, p in zip(refs, preds))
    opposite = sum(p != 0 and p == -r for r, p in zip(refs, preds))
    unsupported = sum(p != 0 and r == 0 for r, p in zip(refs, preds))
    false_calls = opposite + unsupported
    missed = sum(p == 0 and r != 0 for r, p in zip(refs, preds))
    three_class = sum(p == r for r, p in zip(refs, preds))
    return {
        "n": n,
        "issued": issued,
        "coverage": round(issued / n, 6) if n else None,
        "correct": correct,
        "false": false_calls,
        "opposite_reversals": opposite,
        "unsupported_claims": unsupported,
        "missed_changes": missed,
        "accuracy": round(correct / issued, 6) if issued else None,
        "three_class_accuracy": round(three_class / n, 6) if n else None,
    }


def run_module1_consensus(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Module 1: Consensus Benchmark across all 1,571 calibrated box-months."""
    refs = [r["reference"] for r in rows]

    def _pred(name: str) -> list[int]:
        out = []
        for r in rows:
            s_raw = r["sign_raw"]
            s_sa = r["sign_stage_a"]
            s_ai = r["sign_ai"]
            allow_ok = abs(r["effect_ai"]) > TAU + r["training_allowance"] + HALF_UNIT
            if name == "raw_handover":
                out.append(s_raw)
            elif name == "stage_a_point":
                out.append(s_sa)
            elif name == "residual_ai":
                out.append(s_ai)
            elif name == "ai_raw_consensus":
                out.append(s_ai if (s_ai != 0 and s_ai == s_raw) else 0)
            elif name == "ai_stage_a_consensus":
                out.append(s_ai if (s_ai != 0 and s_ai == s_sa) else 0)
            elif name == "three_way_consensus":
                out.append(s_ai if (s_ai != 0 and s_ai == s_raw == s_sa) else 0)
            elif name == "training_allowance_ai":
                out.append(s_ai if (s_ai != 0 and allow_ok) else 0)
            elif name == "ai_raw_consensus_plus_allowance":
                out.append(s_ai if (s_ai != 0 and s_ai == s_raw and allow_ok) else 0)
            else:
                raise ValueError(name)
        return out

    methods = [
        "raw_handover",
        "stage_a_point",
        "residual_ai",
        "ai_raw_consensus",
        "ai_stage_a_consensus",
        "three_way_consensus",
        "training_allowance_ai",
        "ai_raw_consensus_plus_allowance",
    ]
    return {m: score_predictions(refs, _pred(m)) for m in methods}


def _extract_matrix(rows: list[dict[str, Any]], feature_names: list[str]) -> np.ndarray:
    return np.array([[float(r[f]) for f in feature_names] for r in rows], dtype=np.float64)


def _fit_predict_reliability_fold(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_test: np.ndarray,
) -> np.ndarray:
    """Fit StandardScaler + LogisticRegression strictly on training fold issued calls."""
    if len(X_test) == 0:
        return np.array([], dtype=np.float64)
    if len(y_train) == 0:
        return np.full(len(X_test), 0.5, dtype=np.float64)
    uniq = np.unique(y_train)
    if len(uniq) == 1:
        return np.full(len(X_test), float(uniq[0]), dtype=np.float64)
    clf = make_pipeline(
        StandardScaler(),
        LogisticRegression(C=0.5, max_iter=1000, random_state=42),
    )
    clf.fit(X_train, y_train)
    return clf.predict_proba(X_test)[:, 1]


def _get_protocol_splits(rows: list[dict[str, Any]], protocol: str) -> list[tuple[list[int], list[int]]]:
    """Return list of (train_indices, test_indices) for each strict out-of-sample protocol."""
    n = len(rows)
    if protocol == "loco_42_cities":
        cities = sorted({r["city_id"] for r in rows})
        return [
            ([i for i in range(n) if rows[i]["city_id"] != c], [i for i in range(n) if rows[i]["city_id"] == c])
            for c in cities
        ]
    if protocol == "causal_temporal_2023_2025":
        return [
            ([i for i in range(n) if rows[i]["year"] < y], [i for i in range(n) if rows[i]["year"] == y])
            for y in (2023, 2024, 2025)
        ]
    if protocol == "spatiotemporal_double_holdout":
        cities = sorted({r["city_id"] for r in rows})
        splits = []
        for y in (2023, 2024, 2025):
            for c in cities:
                test_idx = [i for i in range(n) if rows[i]["city_id"] == c and rows[i]["year"] == y]
                if not test_idx:
                    continue
                train_idx = [i for i in range(n) if rows[i]["city_id"] != c and rows[i]["year"] < y]
                splits.append((train_idx, test_idx))
        return splits
    if protocol == "usa_to_morocco":
        return [
            (
                [i for i in range(n) if rows[i]["country"] == "USA"],
                [i for i in range(n) if rows[i]["country"] == "Morocco"],
            )
        ]
    if protocol == "morocco_to_usa":
        return [
            (
                [i for i in range(n) if rows[i]["country"] == "Morocco"],
                [i for i in range(n) if rows[i]["country"] == "USA"],
            )
        ]
    raise ValueError(f"Unknown protocol: {protocol}")


def _method_sign(row: dict[str, Any], method: str) -> int:
    if method == "residual_ai":
        return row["sign_ai"]
    if method == "raw_handover":
        return row["sign_raw"]
    if method == "stage_a_point":
        return row["sign_stage_a"]
    if method == "ai_raw_consensus":
        return row["sign_ai"] if (row["sign_ai"] != 0 and row["sign_ai"] == row["sign_raw"]) else 0
    raise ValueError(method)


def evaluate_protocol_meta(
    rows: list[dict[str, Any]],
    protocol: str,
) -> tuple[dict[str, Any], dict[int, float]]:
    """Run all 4 learned-gate strategies on a protocol. Returns (results_dict, ai_probs_by_idx)."""
    X_all = _extract_matrix(rows, RELIABILITY_FEATURES)
    splits = _get_protocol_splits(rows, protocol)

    # Collect out-of-sample predicted P(correct | issued, X) for each method on test indices
    methods = ("residual_ai", "raw_handover", "stage_a_point", "ai_raw_consensus")
    oos_probs: dict[str, dict[int, float]] = {m: {} for m in methods}
    test_indices_all: list[int] = []

    for train_idx, test_idx in splits:
        test_indices_all.extend(test_idx)
        for m in methods:
            tr_issued = [i for i in train_idx if _method_sign(rows[i], m) != 0]
            te_issued = [i for i in test_idx if _method_sign(rows[i], m) != 0]
            if not te_issued:
                continue
            X_tr = X_all[tr_issued]
            y_tr = np.array([1 if _method_sign(rows[i], m) == rows[i]["reference"] else 0 for i in tr_issued], dtype=int)
            X_te = X_all[te_issued]
            probs = _fit_predict_reliability_fold(X_tr, y_tr, X_te)
            for idx, p in zip(te_issued, probs):
                oos_probs[m][idx] = float(p)

    test_indices_all = sorted(set(test_indices_all))
    refs = [rows[i]["reference"] for i in test_indices_all]

    def _prob_quality(method: str) -> dict[str, Any]:
        issued_idx = [i for i in test_indices_all if _method_sign(rows[i], method) != 0]
        y_true = np.array([1 if _method_sign(rows[i], method) == rows[i]["reference"] else 0 for i in issued_idx], dtype=int)
        y_prob = np.array([oos_probs[method][i] for i in issued_idx], dtype=np.float64)
        auc = float(roc_auc_score(y_true, y_prob)) if len(np.unique(y_true)) == 2 else None
        brier = float(brier_score_loss(y_true, y_prob)) if len(y_true) > 0 else None
        return {
            "n_issued_evaluated": len(issued_idx),
            "roc_auc": round(auc, 6) if auc is not None else None,
            "brier_score": round(brier, 6) if brier is not None else None,
        }

    def _sweep_single(method: str) -> dict[str, Any]:
        sweep = []
        for p_min in THRESHOLD_SWEEP:
            preds = []
            for i in test_indices_all:
                s = _method_sign(rows[i], method)
                if s != 0 and oos_probs[method][i] >= p_min:
                    preds.append(s)
                else:
                    preds.append(0)
            entry = score_predictions(refs, preds)
            entry["p_min"] = p_min
            sweep.append(entry)
        return {
            "calibration_quality": _prob_quality(method),
            "threshold_sweep": sweep,
        }

    # Adaptive method router
    router_sweep = []
    router_candidates = ("raw_handover", "stage_a_point", "residual_ai")
    for p_min in THRESHOLD_SWEEP:
        preds = []
        sel_counts = Counter({"raw_handover": 0, "stage_a_point": 0, "residual_ai": 0, "abstain": 0})
        for i in test_indices_all:
            best_m = None
            best_p = -1.0
            for m in router_candidates:
                s = _method_sign(rows[i], m)
                if s != 0:
                    p = oos_probs[m][i]
                    if p > best_p:
                        best_p = p
                        best_m = m
            if best_m is not None and best_p >= p_min:
                preds.append(_method_sign(rows[i], best_m))
                sel_counts[best_m] += 1
            else:
                preds.append(0)
                sel_counts["abstain"] += 1
        entry = score_predictions(refs, preds)
        entry["p_min"] = p_min
        entry["method_selection_counts"] = dict(sel_counts)
        router_sweep.append(entry)

    out = {
        "n_test_box_months": len(test_indices_all),
        "residual_ai_learned_gate": _sweep_single("residual_ai"),
        "raw_viirs_learned_gate": _sweep_single("raw_handover"),
        "consensus_learned_gate": _sweep_single("ai_raw_consensus"),
        "adaptive_method_router": {"threshold_sweep": router_sweep},
    }
    return out, oos_probs["residual_ai"]


def run_module2_meta_models(
    rows: list[dict[str, Any]],
    summary: dict[str, Any],
) -> dict[str, Any]:
    """Module 2: Learned Reliability Meta-Model & Selective Method Router."""
    loco_res, loco_ai_probs = evaluate_protocol_meta(rows, "loco_42_cities")
    temporal_res, _ = evaluate_protocol_meta(rows, "causal_temporal_2023_2025")
    spatiotemporal_res, _ = evaluate_protocol_meta(rows, "spatiotemporal_double_holdout")
    usa_to_ma_res, _ = evaluate_protocol_meta(rows, "usa_to_morocco")
    ma_to_usa_res, _ = evaluate_protocol_meta(rows, "morocco_to_usa")

    # Full-data descriptive standardized Logistic Regression weights for residual_ai
    issued_rows = [r for r in rows if r["sign_ai"] != 0]
    X_full = _extract_matrix(issued_rows, RELIABILITY_FEATURES)
    y_full = np.array([1 if r["sign_ai"] == r["reference"] else 0 for r in issued_rows], dtype=int)
    pipe = make_pipeline(StandardScaler(), LogisticRegression(C=0.5, max_iter=1000, random_state=42))
    pipe.fit(X_full, y_full)
    lr = pipe.named_steps["logisticregression"]
    weights = [
        {"feature": feat, "standardized_coef": round(float(coef), 6)}
        for feat, coef in sorted(
            zip(RELIABILITY_FEATURES, lr.coef_[0]),
            key=lambda kv: abs(kv[1]),
            reverse=True,
        )
    ]

    # Per-city summary (42 calibrated cities)
    summary_by_id = {c["city_id"]: c for c in summary["cities"] if c["status"] == "calibrated_local"}
    rows_by_city: dict[str, list[tuple[int, dict[str, Any]]]] = {}
    for idx, r in enumerate(rows):
        rows_by_city.setdefault(r["city_id"], []).append((idx, r))

    per_city = []
    for cid in sorted(rows_by_city):
        c_items = rows_by_city[cid]
        c_rows = [r for _, r in c_items]
        refs = [r["reference"] for r in c_rows]
        raw_m = score_predictions(refs, [r["sign_raw"] for r in c_rows])
        ai_m = score_predictions(refs, [r["sign_ai"] for r in c_rows])
        cons_m = score_predictions(
            refs, [r["sign_ai"] if (r["sign_ai"] != 0 and r["sign_ai"] == r["sign_raw"]) else 0 for r in c_rows]
        )
        gate_preds = [
            r["sign_ai"] if (r["sign_ai"] != 0 and loco_ai_probs.get(idx, 0.0) >= 0.75) else 0
            for idx, r in c_items
        ]
        gate_m = score_predictions(refs, gate_preds)

        # Dominant reason for abstention at p_min=0.75
        n_within_margin = sum(r["sign_ai"] == 0 for r in c_rows)
        n_low_prob = sum(r["sign_ai"] != 0 and loco_ai_probs.get(idx, 0.0) < 0.75 for idx, r in c_items)
        if n_within_margin >= n_low_prob:
            dom_reason = "within_tau_margin"
        else:
            dom_reason = "low_predicted_reliability"

        ev = summary_by_id[cid]["eval_2022_2025"]
        s_city = summary_by_id[cid]
        cov = gate_m["coverage"]
        per_city.append(
            {
                "city_id": cid,
                "name": c_rows[0]["name"],
                "country": c_rows[0]["country"],
                "lat": float(s_city["lat"]),
                "lon": float(s_city["lon"]),
                "n_paired": len(c_rows),
                "n_fp": c_rows[0]["n_fp"],
                "fold_rel_spread": round(float(c_rows[0]["fold_rel_spread"]), 6),
                "raw_accuracy": raw_m["accuracy"],
                "raw_mae": ev["raw_mae"],
                "ai_accuracy": ai_m["accuracy"],
                "ai_mae": ev["residual_ai_mae"],
                "consensus_accuracy": cons_m["accuracy"],
                "consensus_coverage": cons_m["coverage"],
                "loco_gate_p75_accuracy": gate_m["accuracy"],
                "loco_gate_p75_coverage": cov,
                "loco_gate_p75_abstention_rate": round(1.0 - cov, 6) if cov is not None else None,
                "loco_gate_p75_issued": gate_m["issued"],
                "dominant_abstention_reason": dom_reason,
            }
        )

    return {
        "features": RELIABILITY_FEATURES,
        "classifier": "StandardScaler + LogisticRegression(C=0.5, max_iter=1000, random_state=42)",
        "protocols": {
            "loco_42_cities": loco_res,
            "causal_temporal_2023_2025": temporal_res,
            "spatiotemporal_double_holdout": spatiotemporal_res,
            "cross_country_transfer": {
                "usa_to_morocco": usa_to_ma_res,
                "morocco_to_usa": ma_to_usa_res,
            },
        },
        "descriptive_full_data_feature_weights": {
            "note": f"Descriptive only (fitted on all {len(issued_rows)} issued residual_ai calls); never used for out-of-sample evaluation.",
            "intercept": round(float(lr.intercept_[0]), 6),
            "weights": weights,
        },
        "per_city_summary": per_city,
    }


def _conformal_predict_split(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_cal: np.ndarray,
    y_cal: np.ndarray,
    X_test: np.ndarray,
) -> dict[float, list[list[int]]]:
    """Fit 3-class multinomial LogisticRegression on train, calibrate on cal, return sets on test."""
    clf = make_pipeline(
        StandardScaler(),
        LogisticRegression(C=0.5, max_iter=1000, random_state=42),
    )
    clf.fit(X_train, y_train)
    cls_to_col = {int(c): j for j, c in enumerate(clf.classes_)}

    cal_probs = clf.predict_proba(X_cal)
    cal_scores = np.array(
        [1.0 - (cal_probs[i, cls_to_col[int(y)]] if int(y) in cls_to_col else 0.0) for i, y in enumerate(y_cal)],
        dtype=np.float64,
    )
    sorted_scores = np.sort(cal_scores)
    n_cal = len(sorted_scores)

    test_probs = clf.predict_proba(X_test)
    sets_by_level: dict[float, list[list[int]]] = {}
    for level in CONFORMAL_LEVELS:
        k = math.ceil((n_cal + 1) * level)
        q = 1.0 if k > n_cal else float(sorted_scores[k - 1])
        pred_sets = []
        for i in range(len(X_test)):
            pset = []
            for c in CLASSES:
                p_c = float(test_probs[i, cls_to_col[c]]) if c in cls_to_col else 0.0
                if (1.0 - p_c) <= q + 1e-12:
                    pset.append(c)
            pred_sets.append(pset)
        sets_by_level[level] = pred_sets
    return sets_by_level


def _summarize_conformal_sets(
    refs: list[int],
    sets_by_level: dict[float, list[list[int]]],
) -> dict[str, Any]:
    n = len(refs)
    levels_out = {}
    for level in CONFORMAL_LEVELS:
        pred_sets = sets_by_level[level]
        covered = sum(r in s for r, s in zip(refs, pred_sets))
        emp_cov = covered / n if n else 0.0
        avg_size = sum(len(s) for s in pred_sets) / n if n else 0.0

        sing_dir = [(r, s[0]) for r, s in zip(refs, pred_sets) if len(s) == 1 and s[0] != 0]
        sing_dir_correct = sum(r == p for r, p in sing_dir)
        sing_dir_false = len(sing_dir) - sing_dir_correct

        sing_zero = [(r, s[0]) for r, s in zip(refs, pred_sets) if len(s) == 1 and s[0] == 0]
        sing_zero_correct = sum(r == p for r, p in sing_zero)

        ambiguous = sum(len(s) >= 2 for s in pred_sets)
        empty = sum(len(s) == 0 for s in pred_sets)

        levels_out[f"{level:.2f}"] = {
            "nominal_coverage": level,
            "empirical_coverage": round(emp_cov, 6),
            "coverage_gap": round(emp_cov - level, 6),
            "avg_set_size": round(avg_size, 6),
            "singleton_directional_count": len(sing_dir),
            "singleton_directional_accuracy": round(sing_dir_correct / len(sing_dir), 6) if sing_dir else None,
            "false_directional_singletons": sing_dir_false,
            "singleton_within_margin_count": len(sing_zero),
            "singleton_within_margin_accuracy": round(sing_zero_correct / len(sing_zero), 6) if sing_zero else None,
            "ambiguous_set_count": ambiguous,
            "empty_set_count": empty,
        }
    return {"n_test": n, "levels": levels_out}


def run_module3_conformal(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Module 3: Split Conformal Prediction for 3-class directional sets {-1, 0, +1}."""
    X_all = _extract_matrix(rows, CONFORMAL_FEATURES)
    y_all = np.array([r["reference"] for r in rows], dtype=int)
    n = len(rows)

    # 1. Temporal split: train 2022, calibrate 2023, test 2024-2025
    tr_t = [i for i in range(n) if rows[i]["year"] == 2022]
    cal_t = [i for i in range(n) if rows[i]["year"] == 2023]
    te_t = [i for i in range(n) if rows[i]["year"] in (2024, 2025)]
    sets_t = _conformal_predict_split(X_all[tr_t], y_all[tr_t], X_all[cal_t], y_all[cal_t], X_all[te_t])
    temporal_res = _summarize_conformal_sets([rows[i]["reference"] for i in te_t], sets_t)
    temporal_res["split_description"] = "Train 2022 -> Calibrate 2023 -> Test 2024-2025"

    # 2. Geographic USA -> Morocco: 25-seed deterministic random 20/15 USA train/calibrate splits -> 7 unseen Morocco cities
    usa_cities = sorted({r["city_id"] for r in rows if r["country"] == "USA"})
    te_g = [i for i in range(n) if rows[i]["country"] == "Morocco"]
    te_g_refs = [rows[i]["reference"] for i in te_g]
    n_geo_splits = 25
    geo_split_summaries = []
    for seed in range(n_geo_splits):
        rng = np.random.default_rng(seed)
        perm = list(rng.permutation(usa_cities))
        tr_cities_geo = set(perm[:20])
        cal_cities_geo = set(perm[20:])
        tr_g = [i for i in range(n) if rows[i]["city_id"] in tr_cities_geo]
        cal_g = [i for i in range(n) if rows[i]["city_id"] in cal_cities_geo]
        sets_g = _conformal_predict_split(X_all[tr_g], y_all[tr_g], X_all[cal_g], y_all[cal_g], X_all[te_g])
        geo_split_summaries.append(_summarize_conformal_sets(te_g_refs, sets_g))

    geo_levels_out = {}
    for level in CONFORMAL_LEVELS:
        key = f"{level:.2f}"
        lvls = [s["levels"][key] for s in geo_split_summaries]
        emp_covs = [x["empirical_coverage"] for x in lvls]
        avg_sizes = [x["avg_set_size"] for x in lvls]
        sing_dir_counts = [x["singleton_directional_count"] for x in lvls]
        sing_dir_accs = [x["singleton_directional_accuracy"] for x in lvls if x["singleton_directional_accuracy"] is not None]
        sing_dir_falses = [x["false_directional_singletons"] for x in lvls]
        sing_zero_counts = [x["singleton_within_margin_count"] for x in lvls]
        sing_zero_accs = [x["singleton_within_margin_accuracy"] for x in lvls if x["singleton_within_margin_accuracy"] is not None]
        ambiguous_counts = [x["ambiguous_set_count"] for x in lvls]
        empty_counts = [x["empty_set_count"] for x in lvls]
        mean_cov = float(np.mean(emp_covs))
        q25, q75 = np.percentile(emp_covs, [25, 75])
        geo_levels_out[key] = {
            "nominal_coverage": level,
            "empirical_coverage": round(mean_cov, 6),
            "coverage_gap": round(mean_cov - level, 6),
            "avg_set_size": round(float(np.mean(avg_sizes)), 6),
            "singleton_directional_count": round(float(np.mean(sing_dir_counts)), 2),
            "singleton_directional_accuracy": round(float(np.mean(sing_dir_accs)), 6) if sing_dir_accs else None,
            "false_directional_singletons": round(float(np.mean(sing_dir_falses)), 2),
            "singleton_within_margin_count": round(float(np.mean(sing_zero_counts)), 2),
            "singleton_within_margin_accuracy": round(float(np.mean(sing_zero_accs)), 6) if sing_zero_accs else None,
            "ambiguous_set_count": round(float(np.mean(ambiguous_counts)), 2),
            "empty_set_count": int(sum(empty_counts)),
            "n_repeated_splits": n_geo_splits,
            "empirical_coverage_iqr": [round(float(q25), 6), round(float(q75), 6)],
            "splits_meeting_nominal_pct": round(100.0 * sum(c >= level for c in emp_covs) / n_geo_splits, 2),
        }
    geo_res = {
        "n_test": len(te_g),
        "n_repeated_splits": n_geo_splits,
        "levels": geo_levels_out,
        "split_description": "25-seed repeated random 20/15 USA train/calibrate splits -> 7 unseen Morocco cities (mean across 25 splits)",
    }

    # 3. LOCO conformal: deterministic country-stratified cyclic rotation (~60% train / ~40% calibrate per country)
    all_cities = sorted({r["city_id"] for r in rows})
    ma_cities = sorted({r["city_id"] for r in rows if r["country"] == "Morocco"})
    loco_refs: list[int] = []
    loco_sets: dict[float, list[list[int]]] = {lvl: [] for lvl in CONFORMAL_LEVELS}
    for fold_idx, held in enumerate(all_cities):
        rem_ma = [c for c in ma_cities if c != held]
        rem_us = [c for c in usa_cities if c != held]
        shift_ma = fold_idx % len(rem_ma)
        shift_us = fold_idx % len(rem_us)
        rot_ma = rem_ma[shift_ma:] + rem_ma[:shift_ma]
        rot_us = rem_us[shift_us:] + rem_us[:shift_us]
        n_tr_ma = round(0.6 * len(rot_ma))
        n_tr_us = round(0.6 * len(rot_us))
        tr_c = set(rot_ma[:n_tr_ma] + rot_us[:n_tr_us])
        cal_c = set(rot_ma[n_tr_ma:] + rot_us[n_tr_us:])
        tr_l = [i for i in range(n) if rows[i]["city_id"] in tr_c]
        cal_l = [i for i in range(n) if rows[i]["city_id"] in cal_c]
        te_l = [i for i in range(n) if rows[i]["city_id"] == held]
        fold_sets = _conformal_predict_split(X_all[tr_l], y_all[tr_l], X_all[cal_l], y_all[cal_l], X_all[te_l])
        loco_refs.extend(rows[i]["reference"] for i in te_l)
        for lvl in CONFORMAL_LEVELS:
            loco_sets[lvl].extend(fold_sets[lvl])
    loco_res = _summarize_conformal_sets(loco_refs, loco_sets)
    loco_res["split_description"] = "42-fold LOCO (country-stratified cyclic rotation): ~60% train / ~40% calibrate per country -> 1 held-out city"

    return {
        "features": CONFORMAL_FEATURES,
        "classifier": "StandardScaler + Multinomial LogisticRegression(C=0.5, max_iter=1000, random_state=42)",
        "nonconformity_score": "1 - P_hat(y | x)",
        "protocols": {
            "temporal_split": temporal_res,
            "geographic_usa_to_morocco": geo_res,
            "loco_conformal": loco_res,
        },
    }


def run_module4_targets_and_scale(
    rows: list[dict[str, Any]],
    m1: dict[str, Any],
    m2: dict[str, Any],
) -> dict[str, Any]:
    """Module 4: Honest assessment against research targets & spatial-scale context."""
    targets = {
        "accuracy_min": 0.85,
        "coverage_min": 0.35,
        "false_directions_max": 90,
    }

    def _best_operating_point(sweep: list[dict[str, Any]]) -> dict[str, Any]:
        # Check if any threshold simultaneously meets all 3 targets
        both = [
            s
            for s in sweep
            if s["accuracy"] is not None
            and s["accuracy"] >= targets["accuracy_min"]
            and s["coverage"] >= targets["coverage_min"]
            and s["false"] <= targets["false_directions_max"]
        ]
        if both:
            best = max(both, key=lambda s: (s["coverage"], s["accuracy"]))
            return {"all_targets_met": True, "operating_point": best}
        # Otherwise pick highest-coverage point meeting accuracy >= 0.85, or highest accuracy
        acc_ok = [s for s in sweep if s["accuracy"] is not None and s["accuracy"] >= targets["accuracy_min"]]
        if acc_ok:
            best = max(acc_ok, key=lambda s: (s["coverage"], s["accuracy"]))
        else:
            best = max(sweep, key=lambda s: (s["accuracy"] or 0.0, s["coverage"]))
        return {"all_targets_met": False, "operating_point": best}

    loco_ai = _best_operating_point(m2["protocols"]["loco_42_cities"]["residual_ai_learned_gate"]["threshold_sweep"])
    loco_cons = _best_operating_point(m2["protocols"]["loco_42_cities"]["consensus_learned_gate"]["threshold_sweep"])
    loco_router = _best_operating_point(m2["protocols"]["loco_42_cities"]["adaptive_method_router"]["threshold_sweep"])

    multiscale_path = ROOT / "frontend/src/content/multiscaleSpatialAudit.json"
    fps = sorted({r["city_id"]: r["n_fp"] for r in rows}.values())
    spatial_scale_table = [
        {
            "scale_tier": "42 Calibrated Small Cities (US + Morocco)",
            "footprint_cells": f"{min(fps):,} - {max(fps):,} (median {int(np.median(fps)):,})",
            "n_evaluated_months": len(rows),
            "raw_accuracy": m1["raw_handover"]["accuracy"],
            "ai_accuracy": m1["residual_ai"]["accuracy"],
            "ai_coverage": m1["residual_ai"]["coverage"],
            "status": "Exploratory city reliability lab (high sensor noise at small-box scale)",
        },
    ]
    wider_rings_note = (
        "Intermediate +25 km and +50 km expanded study footprints (enlarged bounding boxes "
        "that include the original city footprint) are NOT fabricated here; "
        "evaluating those spatial scales requires a separate Colab NASA MODIS/VIIRS tile extraction."
    )
    if multiscale_path.is_file():
        ms_doc = json.loads(multiscale_path.read_text(encoding="utf-8"))
        ms_panel = ms_doc.get("matched_panel", {})
        n_ms_cities = ms_panel.get("n_matched_cities", 0)
        n_ms_months = ms_panel.get("n_matched_city_months", 0)
        cohort_label = ms_doc.get("cohort_label", f"{n_ms_cities} Cities")
        n_tiles = ms_doc.get("n_tiles", len(ms_doc.get("required_tiles", [])))
        s25 = ms_doc["scales"]["25km"]
        s50 = ms_doc["scales"]["50km"]
        spatial_scale_table.extend(
            [
                {
                    "scale_tier": f"+25 km Expanded Study Footprints ({cohort_label})",
                    "footprint_cells": f"median {s25['median_n_fp']:,} (includes 0 km city box)",
                    "n_evaluated_months": n_ms_months,
                    "raw_accuracy": s25["ungated_direction"]["raw_handover"]["accuracy"],
                    "ai_accuracy": s25["ungated_direction"]["residual_ai"]["accuracy"],
                    "ai_coverage": s25["ungated_direction"]["residual_ai"]["coverage"],
                    "status": (
                        f"Verified NASA open-years ({n_tiles} tiles, 0 km parity 0 mismatches); "
                        f"ungated AI {s25['ungated_direction']['residual_ai']['accuracy']*100:.1f}% "
                        f"({s25['ungated_direction']['residual_ai']['coverage']*100:.1f}% cov); "
                        f"80% allowance AI {s25['training_allowance_80pct_ai']['accuracy']*100:.1f}% "
                        f"({s25['training_allowance_80pct_ai']['correct']}/"
                        f"{s25['training_allowance_80pct_ai']['issued']}, "
                        f"{s25['training_allowance_80pct_ai']['opposite_reversals']} reversals)"
                    ),
                },
                {
                    "scale_tier": f"+50 km Expanded Study Footprints ({cohort_label})",
                    "footprint_cells": f"median {s50['median_n_fp']:,} (includes 0 km city box)",
                    "n_evaluated_months": n_ms_months,
                    "raw_accuracy": s50["ungated_direction"]["raw_handover"]["accuracy"],
                    "ai_accuracy": s50["ungated_direction"]["residual_ai"]["accuracy"],
                    "ai_coverage": s50["ungated_direction"]["residual_ai"]["coverage"],
                    "status": (
                        f"Verified NASA open-years ({n_tiles} tiles); "
                        f"AI MAE {s50['mean_rate_mae']['residual_ai']:.4f} vs Raw {s50['mean_rate_mae']['raw_handover']:.4f}; "
                        f"80% allowance AI {s50['training_allowance_80pct_ai']['accuracy']*100:.1f}% "
                        f"({s50['training_allowance_80pct_ai']['correct']}/"
                        f"{s50['training_allowance_80pct_ai']['issued']}, "
                        f"{s50['training_allowance_80pct_ai']['opposite_reversals']} reversals)"
                    ),
                },
            ]
        )
        obs_yrs = ", ".join(str(y) for y in ms_doc.get("observed_checkpoint_years", []))
        wider_rings_note = (
            f"Expanded +25 km and +50 km study footprints (enlarged bounding boxes that include the original 0 km city box) "
            f"are verified for {cohort_label} ({n_ms_months} matched city-months; open years {obs_yrs}, excluding 2019 and sealed 2020-2021). "
            f"{ms_doc.get('cohort_scope_note', '')}"
        )
    spatial_scale_table.extend(
        [
            {
                "scale_tier": "MA-RIF-MIDDLE-ATLAS-V1 (Regional Pilot)",
                "footprint_cells": "83,303",
                "n_evaluated_months": 28,
                "raw_accuracy": None,
                "ai_accuracy": 1.0,
                "ai_coverage": round(2 / 28, 6),
                "status": "Preregistered regional transfer pilot (2/2 correct, 26/28 withheld)",
            },
            {
                "scale_tier": "GAUL-3218 (California)",
                "footprint_cells": "~474,000",
                "n_evaluated_months": 37,
                "raw_accuracy": None,
                "ai_accuracy": None,
                "ai_coverage": None,
                "status": "Frozen primary production benchmark (separate from city lab)",
            },
            {
                "scale_tier": "GAUL-826 (British Columbia)",
                "footprint_cells": "~1,100,000",
                "n_evaluated_months": 35,
                "raw_accuracy": None,
                "ai_accuracy": None,
                "ai_coverage": None,
                "status": "Frozen primary production benchmark (separate from city lab)",
            },
        ]
    )

    return {
        "proposed_targets": targets,
        "target_assessment": {
            "loco_residual_ai_learned_gate": loco_ai,
            "loco_consensus_learned_gate": loco_cons,
            "loco_adaptive_method_router": loco_router,
            "honest_verdict": (
                "No strictly out-of-sample gate simultaneously meets all three targets "
                "(>=85% accuracy, >=35% coverage, <=90 false directions) on the 1,571 small-box "
                "city-months. Accuracy >=85% with <=90 false directions IS achievable out-of-sample "
                "at higher probability thresholds (e.g. p_min >= 0.75), but only at lower coverage "
                "under the tested models and 15 features on small ~2k-8k cell city footprints. "
                "These experiments establish that the tested methods did not close the coverage gap "
                "at city scale; they do not prove the disagreement is irreducible or preclude "
                "improvement at wider spatial scales."
                if not any(x["all_targets_met"] for x in (loco_ai, loco_cons, loco_router))
                else "At least one strictly out-of-sample gate simultaneously meets all three targets."
            ),
        },
        "spatial_scale_context": {
            "table": spatial_scale_table,
            "wider_rings_note": wider_rings_note,
        },
    }


def run_all() -> dict[str, Any]:
    """Run all 4 modules deterministically from checked-in public files."""
    summary = json.loads(SUMMARY_V2_PATH.read_text(encoding="utf-8"))
    audit_v2 = json.loads(AUDIT_V2_PATH.read_text(encoding="utf-8"))
    baselines_doc = json.loads(BASELINES_V2_PATH.read_text(encoding="utf-8"))

    rows = build_dataset(summary, audit_v2, baselines_doc)
    m1 = run_module1_consensus(rows)
    m2 = run_module2_meta_models(rows, summary)
    m3 = run_module3_conformal(rows)
    m4 = run_module4_targets_and_scale(rows, m1, m2)

    return {
        "schema_version": 1,
        "scope": "stage_2a_city_reliability_lab",
        "disclaimer": (
            "Exploratory research lab over 42 calibrated city boxes (1,571 paired box-months, 2022-2025). "
            "Strictly separated from frozen CA/BC production models and sealed 2020-2021 observations."
        ),
        "n_calibrated_cities": 42,
        "n_paired_box_months": len(rows),
        "tau": TAU,
        "module1_consensus_benchmark": m1,
        "module2_learned_reliability_and_router": m2,
        "module3_split_conformal": m3,
        "module4_targets_and_spatial_scale": m4,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--export-baselines",
        type=Path,
        default=None,
        help="Export strictly 2016-2018 baselines from open V2 tile checkpoints directory",
    )
    parser.add_argument(
        "--write-frontend",
        action="store_true",
        help="Write generated JSON payload to frontend/src/content/cityReliabilityLab.json",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify checked-in frontend/src/content/cityReliabilityLab.json matches recomputed output",
    )
    args = parser.parse_args()

    if args.export_baselines is not None:
        export_training_baselines(args.export_baselines)
        print(f"Exported 2016-2018 baselines to {BASELINES_V2_PATH} (100% sign parity verified)")

    result = run_all()
    rendered = _canonical_bytes(result)

    if args.write_frontend:
        FRONTEND_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        FRONTEND_OUT_PATH.write_bytes(rendered)
        print(f"Wrote {FRONTEND_OUT_PATH} ({len(rendered)} bytes)")

    if args.check:
        if not FRONTEND_OUT_PATH.is_file():
            raise SystemExit(f"Missing {FRONTEND_OUT_PATH}")
        existing = FRONTEND_OUT_PATH.read_bytes().replace(b"\r\n", b"\n")
        if existing != rendered:
            raise SystemExit(
                f"Parity check failed: {FRONTEND_OUT_PATH} differs from recomputed output "
                f"(existing sha={hashlib.sha256(existing).hexdigest()[:12]}, "
                f"recomputed sha={hashlib.sha256(rendered).hexdigest()[:12]})"
            )
        print("cityReliabilityLab.json parity verified (byte-for-byte match)")


if __name__ == "__main__":
    main()
