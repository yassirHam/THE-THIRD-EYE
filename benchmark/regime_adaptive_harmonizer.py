"""Retrospective comparison of city and regional estimates on the examined open data."""

from __future__ import annotations

import json
from math import isfinite
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
CITIES_PATH = ROOT / "frontend/public/artifacts/global_cities/global_cities_summary.json"
BENCHMARK_PATH = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
MODEL_PATH = ROOT / "benchmark/residual_model.json"
FRONTEND_OUT = ROOT / "frontend/src/content/regimeHarmonizer.json"

PRIMARY_SPREAD_THRESHOLD = 0.10
SENSITIVITY_THRESHOLDS = (0.05, 0.10, 0.15, 0.20)


def _load_geographies(cities_bundle: dict, bench_bundle: dict, model_bundle: dict) -> list[dict]:
    records: list[dict] = []
    by_region = model_bundle["by_region"]
    cases = bench_bundle["cases"]

    for region_id in ("GAUL-3218", "GAUL-826"):
        spec = by_region[region_id]
        fold_vals = [float(v) for v in spec["loyo_fold_a_h"].values()]
        a_h = float(spec["a_h"])
        rel_spread = (max(fold_vals) - min(fold_vals)) / a_h
        elig = [
            c for c in cases
            if c["region_id"] == region_id
            and c["split"] == "open_applicability_2022_2025"
            and c["paired_comparison_eligible"]
        ]
        if not elig:
            raise ValueError(f"Missing eligible open months for {region_id}")
        zero_viirs = 0
        raw_errs, ah_errs, ai_errs, zp_errs = [], [], [], []
        for c in elig:
            aqua = float(c["observations"]["aqua_target_rate"])
            r_raw = float(c["predictions"]["raw_handover"]["target_rate"])
            r_ah = float(c["predictions"]["stage_a_point"]["target_rate"])
            r_ai = float(c["predictions"]["residual_ai"]["target_rate"])
            if r_raw == 0.0:
                zero_viirs += 1
            r_zp = 0.0 if r_raw == 0.0 else r_ai
            raw_errs.append(abs(r_raw - aqua))
            ah_errs.append(abs(r_ah - aqua))
            ai_errs.append(abs(r_ai - aqua))
            zp_errs.append(abs(r_zp - aqua))
        records.append({
            "id": region_id,
            "name": spec["region_name"],
            "scope": "region",
            "country": "United States" if region_id == "GAUL-3218" else "Canada",
            "eligible_months": len(elig),
            "zero_viirs_months": zero_viirs,
            "a_h_full": round(a_h, 6),
            "fold_rel_spread": round(rel_spread, 6),
            "oof_mae_2016_2018": round(float(spec["error_model"]["oof_mae"]), 6),
            "mae": {
                "raw": mean(raw_errs),
                "a_h": mean(ah_errs),
                "residual_ai": mean(ai_errs),
                "residual_ai_zp": mean(zp_errs),
            },
        })

    cities = sorted(
        (c for c in cities_bundle["cities"] if c["status"] == "calibrated_local"),
        key=lambda c: c["city_id"],
    )
    for city in cities:
        cal = city["calibration"]
        env = cal["stage_a_envelope"]
        a_h = float(cal["stage_a_variants"]["full_training"])
        if not isfinite(a_h) or a_h <= 0:
            raise ValueError(f"Invalid full_training a_h for {city['city_id']}")
        rel_spread = (float(env[1]) - float(env[0])) / a_h
        elig = [m for m in city["monthly_2022_2025"] if m["elig"]]
        if not elig:
            raise ValueError(f"No eligible months for {city['city_id']}")
        zero_viirs = 0
        raw_errs, ah_errs, ai_errs, zp_errs = [], [], [], []
        for m in elig:
            aqua = float(m["r_aqua"])
            r_raw = float(m["r_viirs"])
            r_ah = float(m["r_stage_a"])
            r_ai = float(m["r_ai"])
            if r_raw == 0.0:
                zero_viirs += 1
            r_zp = 0.0 if r_raw == 0.0 else r_ai
            raw_errs.append(abs(r_raw - aqua))
            ah_errs.append(abs(r_ah - aqua))
            ai_errs.append(abs(r_ai - aqua))
            zp_errs.append(abs(r_zp - aqua))
        records.append({
            "id": city["city_id"],
            "name": city["name"],
            "scope": "city",
            "country": city["country"],
            "eligible_months": len(elig),
            "zero_viirs_months": zero_viirs,
            "a_h_full": round(a_h, 6),
            "fold_rel_spread": round(rel_spread, 6),
            "oof_mae_2016_2018": round(float(cal["oof_mae_2016_2018"]), 6),
            "mae": {
                "raw": mean(raw_errs),
                "a_h": mean(ah_errs),
                "residual_ai": mean(ai_errs),
                "residual_ai_zp": mean(zp_errs),
            },
        })

    return records


def _select_method(rec: dict, spread_threshold: float) -> str:
    """Apply the retrospective rule using 2016–2018 fold statistics."""
    if rec["a_h_full"] >= 1.0 and rec["fold_rel_spread"] <= spread_threshold:
        return "residual_ai_zp"
    return "raw"


def _aggregate(records: list[dict], spread_threshold: float) -> dict:
    total_months = sum(r["eligible_months"] for r in records)
    methods = ("raw", "a_h", "residual_ai", "residual_ai_zp")
    if any(r["scope"] == "region" for r in records):
        records = [dict(r, mae=r["mae"].copy()) for r in records]
        for r in records:
            for method in ("a_h", "residual_ai"):
                r["mae"]["raw_cities_regional_" + method] = r["mae"][method if r["scope"] == "region" else "raw"]
        methods += ("raw_cities_regional_a_h", "raw_cities_regional_residual_ai")
    equal_geo = {m: round(mean(r["mae"][m] for r in records), 6) for m in methods}
    month_weighted = {
        m: round(sum(r["mae"][m] * r["eligible_months"] for r in records) / total_months, 6)
        for m in methods
    }
    selected = [(r, _select_method(r, spread_threshold)) for r in records]
    equal_geo["regime_adaptive"] = round(mean(r["mae"][m] for r, m in selected), 6)
    month_weighted["regime_adaptive"] = round(
        sum(r["mae"][m] * r["eligible_months"] for r, m in selected) / total_months, 6
    )
    selected_ai = [r["id"] for r, m in selected if m == "residual_ai_zp"]
    return {
        "n_geographies": len(records),
        "total_eligible_months": total_months,
        "spread_threshold": spread_threshold,
        "selected_for_ai_count": len(selected_ai),
        "selected_for_raw_count": len(records) - len(selected_ai),
        "selected_for_ai_ids": selected_ai,
        "equal_geography_mae": equal_geo,
        "month_weighted_mae": month_weighted,
    }


def analyze(cities_bundle: dict, bench_bundle: dict, model_bundle: dict) -> dict:
    records = _load_geographies(cities_bundle, bench_bundle, model_bundle)
    cities = [r for r in records if r["scope"] == "city"]
    morocco = [r for r in cities if r["country"] == "Morocco"]

    zero = [m for c in cities_bundle["cities"] if c["status"] == "calibrated_local"
            for m in c["monthly_2022_2025"] if m["elig"] and m["r_viirs"] == 0]
    zero_groups = {}
    for key, positive in (("aqua_positive", True), ("aqua_zero", False)):
        rows = [m for m in zero if (m["r_aqua"] > 0) == positive]
        before = [abs(m["r_ai"] - m["r_aqua"]) for m in rows]
        after = [abs(m["r_aqua"]) for m in rows]
        zero_groups[key] = {
            "months": len(rows),
            "original_mae": round(mean(before), 6) if rows else None,
            "zero_rule_mae": round(mean(after), 6) if rows else None,
            "worse": sum(b > a for a, b in zip(before, after)),
            "better": sum(b < a for a, b in zip(before, after)),
        }
    zp_improved_cities = sum(r["mae"]["residual_ai_zp"] < r["mae"]["residual_ai"] for r in cities)
    zp_worse_cities = sum(r["mae"]["residual_ai_zp"] > r["mae"]["residual_ai"] for r in cities)
    zp_equal_cities = sum(r["mae"]["residual_ai_zp"] == r["mae"]["residual_ai"] for r in cities)
    orig_beats_raw = sum(r["mae"]["residual_ai"] < r["mae"]["raw"] for r in cities)
    zp_beats_raw = sum(r["mae"]["residual_ai_zp"] < r["mae"]["raw"] for r in cities)

    sensitivity = [
        _aggregate(records, th) for th in SENSITIVITY_THRESHOLDS
    ]
    primary = next(s for s in sensitivity if s["spread_threshold"] == PRIMARY_SPREAD_THRESHOLD)

    return {
        "scope": "Retrospective diagnostic across all 43 locally calibrated geographies (2022–2025). The rule uses 2016–2018 fold summaries but was designed after examining open results. Production models remain unchanged.",
        "rule": {
            "zero_detection_gate": "r_viirs == 0.0 on a complete month -> 0.0",
            "stability_gate": "a_h_full >= 1.0 and (max(loyo_fold_a_h) - min(loyo_fold_a_h)) / a_h_full <= spread_threshold -> residual_ai_zp else raw",
            "primary_spread_threshold": PRIMARY_SPREAD_THRESHOLD,
        },
        "zero_detection_audit": {
            "zero_viirs_by_aqua": zero_groups,
            "city_eligible_box_months": sum(r["eligible_months"] for r in cities),
            "city_zero_viirs_box_months": sum(r["zero_viirs_months"] for r in cities),
            "city_zero_viirs_share_pct": round(
                100.0 * sum(r["zero_viirs_months"] for r in cities) / sum(r["eligible_months"] for r in cities), 1
            ),
            "cities_improved_by_zero_gate": zp_improved_cities,
            "cities_worse_by_zero_gate": zp_worse_cities,
            "cities_equal_by_zero_gate": zp_equal_cities,
            "cities_residual_ai_beats_raw_before": orig_beats_raw,
            "cities_residual_ai_beats_raw_after_zero_gate": zp_beats_raw,
        },
        "all_43_primary": primary,
        "cities_41_primary": _aggregate(cities, PRIMARY_SPREAD_THRESHOLD),
        "morocco_7_primary": _aggregate(morocco, PRIMARY_SPREAD_THRESHOLD),
        "threshold_sensitivity_all_43": sensitivity,
        "geographies": [
            {
                "id": r["id"],
                "name": r["name"],
                "scope": r["scope"],
                "country": r["country"],
                "eligible_months": r["eligible_months"],
                "zero_viirs_months": r["zero_viirs_months"],
                "a_h_full": r["a_h_full"],
                "fold_rel_spread": r["fold_rel_spread"],
                "selected_primary": _select_method(r, PRIMARY_SPREAD_THRESHOLD),
                "mae": {k: round(v, 6) for k, v in r["mae"].items()},
            }
            for r in records
        ],
    }


def report() -> dict:
    return analyze(
        json.loads(CITIES_PATH.read_text(encoding="utf-8")),
        json.loads(BENCHMARK_PATH.read_text(encoding="utf-8")),
        json.loads(MODEL_PATH.read_text(encoding="utf-8")),
    )


def frontend_summary(full: dict | None = None) -> dict:
    data = full if full is not None else report()
    primary = data["all_43_primary"]
    cities = data["cities_41_primary"]
    morocco = data["morocco_7_primary"]
    selected_rows = [
        g for g in data["geographies"] if g["selected_primary"] == "residual_ai_zp"
    ]
    return {
        "scope": data["scope"],
        "primary_spread_threshold": PRIMARY_SPREAD_THRESHOLD,
        "zero_detection_audit": data["zero_detection_audit"],
        "all_43": {
            "n_geographies": primary["n_geographies"],
            "total_eligible_months": primary["total_eligible_months"],
            "selected_for_ai_count": primary["selected_for_ai_count"],
            "selected_for_raw_count": primary["selected_for_raw_count"],
            "equal_geography_mae": primary["equal_geography_mae"],
            "month_weighted_mae": primary["month_weighted_mae"],
        },
        "cities_41": {
            "n_geographies": cities["n_geographies"],
            "total_eligible_months": cities["total_eligible_months"],
            "selected_for_ai_count": cities["selected_for_ai_count"],
            "equal_geography_mae": cities["equal_geography_mae"],
            "month_weighted_mae": cities["month_weighted_mae"],
        },
        "morocco_7": {
            "n_geographies": morocco["n_geographies"],
            "total_eligible_months": morocco["total_eligible_months"],
            "selected_for_ai_count": morocco["selected_for_ai_count"],
            "equal_geography_mae": morocco["equal_geography_mae"],
            "month_weighted_mae": morocco["month_weighted_mae"],
        },
        "selected_for_ai": selected_rows,
        "threshold_sensitivity": [
            {
                "spread_threshold": s["spread_threshold"],
                "selected_for_ai_count": s["selected_for_ai_count"],
                "month_weighted_mae": s["month_weighted_mae"]["regime_adaptive"],
                "equal_geography_mae": s["equal_geography_mae"]["regime_adaptive"],
            }
            for s in data["threshold_sensitivity_all_43"]
        ],
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-frontend", action="store_true", help="Write frontend/src/content/regimeHarmonizer.json")
    args = parser.parse_args()
    full = report()
    if args.write_frontend:
        FRONTEND_OUT.write_text(json.dumps(frontend_summary(full), indent=2) + "\n", encoding="utf-8")
    print(json.dumps(frontend_summary(full), indent=2))
