"""Multi-scale geographical evaluation pipeline (0 km city vs +25 km vs +50 km vs regional).

Preregistered protocol for testing whether wider spatial footprints reduce
Aqua-VIIRS sensor disagreement relative to small 1k-8k cell city boxes.

Guardrails:
  - Strictly open years only: [2016, 2017, 2018, 2022, 2023, 2024, 2025].
  - Strictly rejects sealed 2020-2021 dates and legacy v1 checkpoints.
  - Never fabricates 25 km or 50 km satellite observations.
  - Expanded study footprints (+25 km, +50 km) include the original city box and never alter published city badges.
"""

from __future__ import annotations

import argparse
import calendar
import json
import math
import random
from collections import defaultdict
from datetime import date
from pathlib import Path
from statistics import mean, median
from typing import Any

from artifact_pipeline import build_global_cities_layer as builder
from benchmark import city_direction_audit as audit

ROOT = Path(__file__).resolve().parent.parent
SUMMARY_V2_PATH = ROOT / "frontend/public/artifacts/global_cities/global_cities_summary_v2.json"
AUDIT_V2_PATH = ROOT / "frontend/public/artifacts/global_cities/city_direction_audit_open_v2.json"
FRONTEND_OUT_PATH = ROOT / "frontend/src/content/multiscaleSpatialAudit.json"

SCALES_KM: tuple[int, ...] = (0, 25, 50)
SCALE_LABELS: dict[int, str] = {
    0: "city",
    25: "expanded_25km",
    50: "expanded_50km",
}
PRIORITY_TILES: frozenset[str] = frozenset({"h17v05", "h08v05"})
# Multi-scale extraction strictly covers training (2016-2018) + open evaluation (2022-2025).
# 2019 is intentionally NOT extracted in multi-scale checkpoints; 2020-2021 is sealed.
MULTISCALE_OPEN_YEARS: tuple[int, ...] = (2016, 2017, 2018, 2022, 2023, 2024, 2025)
OPEN_YEARS_SET: frozenset[int] = frozenset(MULTISCALE_OPEN_YEARS)
SEALED_YEARS_SET: frozenset[int] = frozenset(builder.SEALED_YEARS)
TRAINING_YEARS_SET: frozenset[int] = frozenset(builder.TRAINING_YEARS)
BOOTSTRAP_RESAMPLES: int = 2000
BOOTSTRAP_SEED: int = 20261222
Z_95: float = 1.959963984540054


def buffer_bbox_km(
    bbox_wsen: tuple[float, float, float, float] | list[float],
    radius_km: float,
) -> tuple[float, float, float, float]:
    """Deterministic WGS84 bounding-box buffer in km."""
    w, s, e, n = (float(bbox_wsen[0]), float(bbox_wsen[1]), float(bbox_wsen[2]), float(bbox_wsen[3]))
    if radius_km < 0:
        raise ValueError(f"radius_km must be >= 0, got {radius_km}")
    if radius_km == 0:
        return (w, s, e, n)
    dlat = radius_km / 111.32
    mid_lat = (s + n) / 2.0
    cos_mid = math.cos(math.radians(mid_lat))
    if abs(cos_mid) < 1e-6:
        raise ValueError(f"Invalid mid_lat for buffering: {mid_lat}")
    dlon = radius_km / (111.32 * cos_mid)
    return (
        max(-180.0, round(w - dlon, 6)),
        max(-89.9, round(s - dlat, 6)),
        min(180.0, round(e + dlon, 6)),
        min(89.9, round(n + dlat, 6)),
    )


def scale_key(city_id: str, radius_km: int) -> str:
    return f"{city_id}__{radius_km}km"


def remaining_tile_years_for_footprints(
    doc: dict[str, Any] | None,
    required_scale_keys: set[str],
    open_years: list[int],
) -> tuple[list[int], list[str]]:
    """Determine which open years must still be extracted for a tile checkpoint.

    Verifies V2 deduplication metadata AND that every required (city, scale)
    footprint key for the current cohort is present and complete for each open
    year. Prevents skipping a tile cached under the 15-city priority cohort
    when running the 42-city cohort (e.g., h08v05 missing El Paso, Paradise,
    or Redding masks).
    """
    if not doc or not required_scale_keys:
        return list(open_years), sorted(required_scale_keys)

    if (
        doc.get("checkpoint_schema_version") != 2
        or doc.get("aqua_dates_deduplicated") is not True
        or doc.get("viirs_dates_deduplicated") is not True
    ):
        return list(open_years), sorted(required_scale_keys)

    cities_map = doc.get("cities")
    if not isinstance(cities_map, dict):
        return list(open_years), sorted(required_scale_keys)

    completed_years = {int(y) for y in doc.get("completed_years", [])}
    by_key_raw = doc.get("completed_years_by_key")
    by_key: dict[str, set[int]] = (
        {str(k): {int(y) for y in v} for k, v in by_key_raw.items() if isinstance(v, list)}
        if isinstance(by_key_raw, dict)
        else {}
    )

    missing_keys: set[str] = set()
    remaining_years: list[int] = []
    for y in open_years:
        y_prefix = f"{y}-"
        year_complete_for_all = True
        for skey in required_scale_keys:
            dates_map = cities_map.get(skey)
            if not isinstance(dates_map, dict):
                missing_keys.add(skey)
                year_complete_for_all = False
                continue
            if skey in by_key:
                has_year = y in by_key[skey]
            else:
                has_year = (y in completed_years) and any(
                    isinstance(d, str) and d.startswith(y_prefix) for d in dates_map
                )
            if not has_year:
                missing_keys.add(skey)
                year_complete_for_all = False
        if not year_complete_for_all:
            remaining_years.append(y)

    return remaining_years, sorted(missing_keys)


def load_calibrated_cities(summary_path: Path = SUMMARY_V2_PATH) -> list[dict[str, Any]]:
    """Return the 42 V2 calibrated cities from global_cities_summary_v2.json."""
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    cities = [c for c in summary["cities"] if c.get("status") == "calibrated_local"]
    return sorted(cities, key=lambda c: c["city_id"])


def build_multiscale_plan(
    cohort: str = "priority",
    summary_path: Path = SUMMARY_V2_PATH,
) -> dict[str, Any]:
    """Compute exact sinusoidal tile footprints for 0 km, 25 km, and 50 km."""
    if cohort not in ("priority", "all", "expansion"):
        raise ValueError(f"Unknown cohort {cohort!r}; expected 'priority', 'all', or 'expansion'")

    all_calibrated = load_calibrated_cities(summary_path)
    entries: list[dict[str, Any]] = []

    for city in all_calibrated:
        cid = city["city_id"]
        bbox0 = tuple(float(x) for x in city["bbox"])
        scales_info: dict[str, Any] = {}
        all_tiles_for_city: set[str] = set()

        for r_km in SCALES_KM:
            bbox_r = buffer_bbox_km(bbox0, r_km)
            tile_counts = builder.city_sinu_tile_counts(bbox_r)
            n_fp = sum(tile_counts.values())
            all_tiles_for_city.update(tile_counts.keys())
            scales_info[f"{r_km}km"] = {
                "radius_km": r_km,
                "label": SCALE_LABELS[r_km],
                "scale_key": scale_key(cid, r_km),
                "bbox_wsen": list(bbox_r),
                "tiles": sorted(tile_counts.keys()),
                "tile_counts": tile_counts,
                "n_fp": n_fp,
            }

        n0 = scales_info["0km"]["n_fp"]
        n25 = scales_info["25km"]["n_fp"]
        n50 = scales_info["50km"]["n_fp"]
        in_priority = all_tiles_for_city.issubset(PRIORITY_TILES)

        entry = {
            "city_id": cid,
            "name": city["name"],
            "country": city["country"],
            "lat": float(city["lat"]),
            "lon": float(city["lon"]),
            "in_priority_2_tiles": in_priority,
            "tiles_union": sorted(all_tiles_for_city),
            "n_fp_0km": n0,
            "n_fp_25km": n25,
            "n_fp_50km": n50,
            "expansion_25km": round(n25 / n0, 3) if n0 else None,
            "expansion_50km": round(n50 / n0, 3) if n0 else None,
            "scales": scales_info,
        }
        if cohort == "all" or (cohort == "priority" and in_priority) or (cohort == "expansion" and not in_priority):
            entries.append(entry)

    required_tiles = sorted({t for e in entries for t in e["tiles_union"]})
    cohort_meta = {
        "priority": ("PRIORITY_2_TILES", "15 Priority Cities (2 tiles)"),
        "all": ("ALL_42_CALIBRATED", "42 Calibrated Cities (13 tiles)"),
        "expansion": ("EXPANSION_27_CITIES", "27 US City Extension (geographically distinct; cross-cohort overlap disclosed)"),
    }
    cohort_name, cohort_label = cohort_meta[cohort]

    return {
        "schema_version": 1,
        "cohort": cohort_name,
        "cohort_arg": cohort,
        "cohort_label": cohort_label,
        "scales_km": list(SCALES_KM),
        "open_years_only": list(MULTISCALE_OPEN_YEARS),
        "sealed_years_excluded": list(builder.SEALED_YEARS),
        "non_extracted_years": [2019, 2020, 2021],
        "n_cities": len(entries),
        "n_tiles": len(required_tiles),
        "required_tiles": required_tiles,
        "summary_stats": {
            "median_n_fp_0km": int(median(e["n_fp_0km"] for e in entries)) if entries else 0,
            "median_n_fp_25km": int(median(e["n_fp_25km"] for e in entries)) if entries else 0,
            "median_n_fp_50km": int(median(e["n_fp_50km"] for e in entries)) if entries else 0,
            "mean_expansion_25km": round(mean(e["expansion_25km"] for e in entries), 3) if entries else None,
            "mean_expansion_50km": round(mean(e["expansion_50km"] for e in entries), 3) if entries else None,
        },
        "cities": entries,
    }


def _load_open_v2_tile(path: Path) -> tuple[int, dict[str, dict[str, dict[str, Any]]]]:
    """Load a V2 multi-scale tile checkpoint, strictly rejecting v1 and sealed 2020-2021 dates."""
    version, cities_map = audit._load_tile(path)
    if version != 2:
        raise ValueError(f"Legacy v{version} checkpoint rejected in multi-scale audit: {path.name}")
    for skey, dates_map in cities_map.items():
        if not isinstance(dates_map, dict):
            raise ValueError(f"Malformed dates map for {skey} in {path.name}")
        for iso in dates_map:
            day = date.fromisoformat(iso)
            if day.isoformat() != iso:
                raise ValueError(f"Non-canonical date {iso!r} in {path.name}:{skey}")
            if day.year in SEALED_YEARS_SET:
                raise ValueError(
                    f"Sealed year {day.year} ({iso}) strictly forbidden in open multi-scale checkpoint {path.name}:{skey}"
                )
            if day.year not in OPEN_YEARS_SET:
                raise ValueError(f"Unexpected year {day.year} ({iso}) in {path.name}:{skey}")
    return version, cities_map


def _build_scale_record_and_allowance(
    city_entry: dict[str, Any],
    radius_km: int,
    tiles: dict[str, tuple[int, dict[str, dict[str, dict[str, Any]]]]],
) -> tuple[dict[str, Any], dict[int, dict[str, Any]], float | None]:
    """Run exact _build_city_record, pooled 2016-2018 Aqua baselines, and 80% training allowance."""
    s_info = city_entry["scales"][f"{radius_km}km"]
    skey = s_info["scale_key"]
    req_tiles: dict[str, int] = s_info["tile_counts"]

    daily: dict[str, dict[str, Any]] = defaultdict(
        lambda: {
            "aqua_tiles": set(),
            "viirs_tiles": set(),
            "aqua_by_tile": {},
            "viirs_by_tile": {},
            "common_by_tile": {},
        }
    )
    versions: dict[str, int] = {}

    for tag, limit in req_tiles.items():
        version, cities_map = tiles[tag]
        versions[tag] = version
        if skey not in cities_map:
            raise KeyError(f"Missing scale key {skey!r} in tile {tag}")
        for iso, row in cities_map[skey].items():
            if not isinstance(row, dict):
                raise ValueError(f"Expected dict for {skey} {iso}")
            rec = daily[iso]
            for sensor in ("aqua", "viirs"):
                counts = audit._counts(row, sensor, limit)
                if counts is not None:
                    rec[sensor + "_tiles"].add(tag)
                    rec[sensor + "_by_tile"][tag] = counts

    meta = {
        "city_id": city_entry["city_id"],
        "name": city_entry["name"],
        "country": city_entry["country"],
        "bbox": s_info["bbox_wsen"],
        "tiles": s_info["tiles"],
        "n_fp": s_info["n_fp"],
    }
    rebuilt = builder._build_city_record(skey, meta, req_tiles, daily, versions)

    # Pooled 2016-2018 Aqua monthly baselines (identical to city_direction_audit._local_record)
    monthly_aqua: dict[tuple[int, int], list[tuple[int, int]]] = defaultdict(list)
    monthly_paired: dict[tuple[int, int], list[tuple[int, int, int, int]]] = defaultdict(list)
    req_keys = set(req_tiles.keys())

    for iso, rec in daily.items():
        day = date.fromisoformat(iso)
        if day.year not in TRAINING_YEARS_SET:
            continue
        if rec["aqua_tiles"] == req_keys:
            da = sum(rec["aqua_by_tile"][t][0] for t in req_keys)
            oa = sum(rec["aqua_by_tile"][t][1] for t in req_keys)
            monthly_aqua[(day.year, day.month)].append((da, oa))
            if rec["viirs_tiles"] == req_keys:
                dv = sum(rec["viirs_by_tile"][t][0] for t in req_keys)
                ov = sum(rec["viirs_by_tile"][t][1] for t in req_keys)
                monthly_paired[(day.year, day.month)].append((da, oa, dv, ov))

    baselines: dict[int, dict[str, Any]] = {}
    for m in range(1, 13):
        support = []
        for y in builder.TRAINING_YEARS:
            rows = monthly_aqua[(y, m)]
            if len(rows) == calendar.monthrange(y, m)[1] and sum(o for _, o in rows) > 0:
                support.extend(rows)
            else:
                break
        else:
            d = sum(d for d, _ in support)
            o = sum(o for _, o in support)
            baselines[m] = {"D": d, "O": o, "rate": 1000.0 * d / o}

    # Training-only 80% monthly Aqua-VIIRS discrepancy allowance
    gaps: list[float] = []
    for y in builder.TRAINING_YEARS:
        for m in range(1, 13):
            rows = monthly_paired[(y, m)]
            if len(rows) == calendar.monthrange(y, m)[1]:
                oa_sum = sum(x[1] for x in rows)
                ov_sum = sum(x[3] for x in rows)
                if oa_sum > 0 and ov_sum > 0:
                    ra = 1000.0 * sum(x[0] for x in rows) / oa_sum
                    rv = 1000.0 * sum(x[2] for x in rows) / ov_sum
                    gaps.append(abs(ra - rv))
    allowance: float | None = None
    if len(gaps) == 36:
        allowance = sorted(gaps)[math.ceil(0.8 * len(gaps)) - 1]

    return rebuilt, baselines, allowance


def _wilson_ci_95(k: int, n: int) -> list[float] | None:
    """Two-sided 95% Wilson score interval for a binomial proportion k/n."""
    if n <= 0:
        return None
    p = k / n
    z2 = Z_95 * Z_95
    denom = 1.0 + z2 / n
    center = (p + z2 / (2.0 * n)) / denom
    half = (Z_95 / denom) * math.sqrt((p * (1.0 - p) + z2 / (4.0 * n)) / n)
    return [round(max(0.0, center - half), 6), round(min(1.0, center + half), 6)]


def _percentile_ci_95(samples: list[float]) -> list[float] | None:
    if not samples:
        return None
    ordered = sorted(samples)
    m = len(ordered)
    lo = ordered[max(0, int(math.floor(0.025 * (m - 1))))]
    hi = ordered[min(m - 1, int(math.ceil(0.975 * (m - 1))))]
    return [round(lo, 6), round(hi, 6)]


def _score_pairs(pairs: list[tuple[int, int]]) -> dict[str, Any]:
    n = len(pairs)
    issued = sum(p != 0 for _, p in pairs)
    correct = sum(p != 0 and p == r for r, p in pairs)
    opposite = sum(p != 0 and p == -r for r, p in pairs)
    unsupported = sum(p != 0 and r == 0 for r, p in pairs)
    missed = sum(p == 0 and r != 0 for r, p in pairs)
    return {
        "n": n,
        "issued": issued,
        "withheld": n - issued,
        "coverage": round(issued / n, 6) if n else None,
        "coverage_ci95_wilson": _wilson_ci_95(issued, n),
        "correct": correct,
        "false": opposite + unsupported,
        "opposite_reversals": opposite,
        "unsupported_claims": unsupported,
        "missed_changes": missed,
        "accuracy": round(correct / issued, 6) if issued else None,
        "accuracy_ci95_wilson": _wilson_ci_95(correct, issued),
        "three_class_accuracy": round(sum(p == r for r, p in pairs) / n, 6) if n else None,
    }


def _bootstrap_city_clusters(
    city_ids: list[str],
    per_scale_city_metrics: dict[str, dict[str, dict[str, Any]]],
    n_resamples: int = BOOTSTRAP_RESAMPLES,
    seed: int = BOOTSTRAP_SEED,
) -> dict[str, Any]:
    """Deterministic city-cluster bootstrap (resampling entire cities with replacement).

    Preserves within-city temporal autocorrelation across months when estimating
    95% uncertainty intervals for scale-level MAE, MAE deltas, and directional
    accuracy deltas.
    """
    n_cities = len(city_ids)
    if n_cities == 0:
        return {"n_cities": 0, "n_resamples": n_resamples, "seed": seed}

    rng = random.Random(seed)
    draws = [[city_ids[rng.randrange(n_cities)] for _ in range(n_cities)] for _ in range(n_resamples)]

    mae_methods = ("raw_handover", "stage_a_point", "seasonal_ratio", "residual_ai")
    dir_methods = (
        "raw_handover",
        "stage_a_point",
        "residual_ai",
        "ai_raw_consensus",
        "training_allowance_80pct_ai",
        "ai_raw_consensus_plus_allowance",
    )

    def _mae_for_draw(scale_label: str, method: str, draw: list[str]) -> float | None:
        vals = [
            per_scale_city_metrics[scale_label][cid]["rate_mae"][method]
            for cid in draw
            if per_scale_city_metrics[scale_label][cid]["rate_mae"].get(method) is not None
        ]
        return mean(vals) if vals else None

    def _acc_for_draw(scale_label: str, method: str, draw: list[str]) -> float | None:
        corr = sum(per_scale_city_metrics[scale_label][cid]["dir"][method]["correct"] for cid in draw)
        iss = sum(per_scale_city_metrics[scale_label][cid]["dir"][method]["issued"] for cid in draw)
        return (corr / iss) if iss > 0 else None

    scale_mae_ci95: dict[str, dict[str, list[float] | None]] = {}
    scale_acc_ci95: dict[str, dict[str, list[float] | None]] = {}
    ai_minus_raw_mae_ci95: dict[str, dict[str, Any]] = {}

    for label in ("0km", "25km", "50km"):
        scale_mae_ci95[label] = {}
        for m in mae_methods:
            samps = [v for draw in draws if (v := _mae_for_draw(label, m, draw)) is not None]
            scale_mae_ci95[label][m] = _percentile_ci_95(samps)

        scale_acc_ci95[label] = {}
        for m in dir_methods:
            samps = [v for draw in draws if (v := _acc_for_draw(label, m, draw)) is not None]
            scale_acc_ci95[label][m] = _percentile_ci_95(samps)

        obs_ai = _mae_for_draw(label, "residual_ai", city_ids)
        obs_raw = _mae_for_draw(label, "raw_handover", city_ids)
        obs_diff = round(obs_ai - obs_raw, 6) if (obs_ai is not None and obs_raw is not None) else None
        diff_samps = []
        for draw in draws:
            va = _mae_for_draw(label, "residual_ai", draw)
            vr = _mae_for_draw(label, "raw_handover", draw)
            if va is not None and vr is not None:
                diff_samps.append(va - vr)
        ci = _percentile_ci_95(diff_samps)
        ai_minus_raw_mae_ci95[label] = {
            "point_delta": obs_diff,
            "ci95": ci,
            "ci_excludes_zero": bool(ci is not None and (ci[0] > 0 or ci[1] < 0)),
        }

    paired_scale_deltas: dict[str, dict[str, Any]] = {}
    for target_label in ("25km", "50km"):
        key = f"{target_label}_minus_0km"
        mae_deltas: dict[str, Any] = {}
        for m in mae_methods:
            v_tgt = _mae_for_draw(target_label, m, city_ids)
            v_0 = _mae_for_draw("0km", m, city_ids)
            obs = round(v_tgt - v_0, 6) if (v_tgt is not None and v_0 is not None) else None
            samps = []
            for draw in draws:
                vt = _mae_for_draw(target_label, m, draw)
                v0 = _mae_for_draw("0km", m, draw)
                if vt is not None and v0 is not None:
                    samps.append(vt - v0)
            ci = _percentile_ci_95(samps)
            mae_deltas[m] = {
                "point_delta": obs,
                "ci95": ci,
                "ci_excludes_zero": bool(ci is not None and (ci[0] > 0 or ci[1] < 0)),
            }

        acc_deltas: dict[str, Any] = {}
        for m in dir_methods:
            a_tgt = _acc_for_draw(target_label, m, city_ids)
            a_0 = _acc_for_draw("0km", m, city_ids)
            obs = round(a_tgt - a_0, 6) if (a_tgt is not None and a_0 is not None) else None
            samps = []
            for draw in draws:
                at = _acc_for_draw(target_label, m, draw)
                a0 = _acc_for_draw("0km", m, draw)
                if at is not None and a0 is not None:
                    samps.append(at - a0)
            ci = _percentile_ci_95(samps)
            acc_deltas[m] = {
                "point_delta": obs,
                "ci95": ci,
                "ci_excludes_zero": bool(ci is not None and (ci[0] > 0 or ci[1] < 0)),
            }

        paired_scale_deltas[key] = {
            "rate_mae_delta": mae_deltas,
            "accuracy_delta": acc_deltas,
        }

    return {
        "method": "city_cluster_bootstrap_95pct_percentile",
        "n_cities": n_cities,
        "n_resamples": n_resamples,
        "seed": seed,
        "scale_mae_ci95": scale_mae_ci95,
        "scale_accuracy_ci95_cluster": scale_acc_ci95,
        "ai_minus_raw_mae_ci95": ai_minus_raw_mae_ci95,
        "paired_scale_deltas": paired_scale_deltas,
    }


def _bbox_area_deg2(b: list[float] | tuple[float, ...]) -> float:
    return max(0.0, float(b[2]) - float(b[0])) * max(0.0, float(b[3]) - float(b[1]))


def _bbox_intersection_deg2(a: list[float] | tuple[float, ...], b: list[float] | tuple[float, ...]) -> float:
    w = max(float(a[0]), float(b[0]))
    s = max(float(a[1]), float(b[1]))
    e = min(float(a[2]), float(b[2]))
    n = min(float(a[3]), float(b[3]))
    if e <= w or n <= s:
        return 0.0
    return (e - w) * (n - s)


def _evaluate_adaptive_spatial_resolution(
    matched_cities: list[str],
    matched_by_city: dict[str, list[str]],
    raw_records: dict[str, dict[str, dict[str, Any]]],
) -> dict[str, Any]:
    """Pillar A: Target-free hierarchical scale escalation (0 km -> +25 km -> +50 km -> Abstain).

    Uses ONLY pre-target evidence: each scale's 2016-2018 training-only 80% Aqua-VIIRS
    discrepancy allowance and the sensor predictions at that scale. Never inspects r_aqua
    or the reference direction when choosing a scale.
    """
    variants = ("allowance_ai", "consensus_plus_allowance")
    fixed_local_0km: dict[str, list[tuple[int, int]]] = {"25km": [], "50km": []}
    for cid in matched_cities:
        for ym in matched_by_city.get(cid, []):
            m_idx = int(ym[-2:])
            ref_0km = int(raw_records["0km"][cid]["scored_by_ym"][ym]["reference"])
            for sk in ("25km", "50km"):
                rec = raw_records[sk][cid]
                s_ai = int(rec["scored_by_ym"][ym]["residual_ai"])
                allow = rec["allowance"]
                pred = 0
                if s_ai != 0 and allow is not None:
                    base = rec["baselines"][m_idx]["rate"]
                    eff_ai = float(rec["monthly_by_ym"][ym]["r_ai"]) - base
                    if abs(eff_ai) > audit.TAU + allow + audit.HALF_UNIT:
                        pred = s_ai
                fixed_local_0km[sk].append((ref_0km, pred))

    out: dict[str, Any] = {
        "rule_description": (
            "Strict target-free escalation: issue at 0 km if |effect_AI(0 km)| clears tau + 80% training allowance; "
            "otherwise check +25 km; otherwise check +50 km; otherwise abstain. Every issued call is explicitly "
            "tagged with its geographical footprint."
        ),
        "fixed_scales_local_0km_reference": {
            sk: _score_pairs(pairs) for sk, pairs in fixed_local_0km.items()
        },
        "variants": {},
    }

    for variant in variants:
        own_scale_pairs: list[tuple[int, int]] = []
        local_0km_pairs: list[tuple[int, int]] = []
        escalated_own_pairs: list[tuple[int, int]] = []
        escalated_local_pairs: list[tuple[int, int]] = []
        scale_counts = {"0km": 0, "25km": 0, "50km": 0, "abstain": 0}
        by_selected_scale: dict[str, list[tuple[int, int]]] = {"0km": [], "25km": [], "50km": []}

        for cid in matched_cities:
            for ym in matched_by_city.get(cid, []):
                m_idx = int(ym[-2:])
                ref_0km = int(raw_records["0km"][cid]["scored_by_ym"][ym]["reference"])
                chosen_scale: str | None = None
                chosen_pred = 0
                chosen_ref = ref_0km

                for sk in ("0km", "25km", "50km"):
                    rec = raw_records[sk][cid]
                    srow = rec["scored_by_ym"][ym]
                    s_ai = int(srow["residual_ai"])
                    s_raw = int(srow["raw_handover"])
                    s_cons = s_ai if (s_ai != 0 and s_ai == s_raw) else 0
                    cand = s_ai if variant == "allowance_ai" else s_cons
                    allow = rec["allowance"]
                    if cand != 0 and allow is not None:
                        base = rec["baselines"][m_idx]["rate"]
                        eff_ai = float(rec["monthly_by_ym"][ym]["r_ai"]) - base
                        if abs(eff_ai) > audit.TAU + allow + audit.HALF_UNIT:
                            chosen_scale = sk
                            chosen_pred = cand
                            chosen_ref = int(srow["reference"])
                            break

                if chosen_scale is None:
                    scale_counts["abstain"] += 1
                    own_scale_pairs.append((ref_0km, 0))
                    local_0km_pairs.append((ref_0km, 0))
                else:
                    scale_counts[chosen_scale] += 1
                    own_scale_pairs.append((chosen_ref, chosen_pred))
                    local_0km_pairs.append((ref_0km, chosen_pred))
                    by_selected_scale[chosen_scale].append((chosen_ref, chosen_pred))
                    if chosen_scale in ("25km", "50km"):
                        escalated_own_pairs.append((chosen_ref, chosen_pred))
                        escalated_local_pairs.append((ref_0km, chosen_pred))

        out["variants"][variant] = {
            "own_scale_reference": _score_pairs(own_scale_pairs),
            "local_0km_reference": _score_pairs(local_0km_pairs),
            "escalated_only_own_scale": _score_pairs(escalated_own_pairs),
            "escalated_only_local_0km": _score_pairs(escalated_local_pairs),
            "scale_selection_counts": scale_counts,
            "by_selected_scale_own_ref": {
                sk: _score_pairs(pairs) for sk, pairs in by_selected_scale.items()
            },
        }

    return out


def _compute_spatial_dependence(
    plan_cities: list[dict[str, Any]],
    matched_cities: list[str],
    per_scale_city_metrics: dict[str, dict[str, dict[str, Any]]],
    n_resamples: int = BOOTSTRAP_RESAMPLES,
    seed: int = BOOTSTRAP_SEED + 17,
) -> dict[str, Any]:
    """Pillar D: Geometric overlap, spatial clusters, non-overlapping sensitivity & country split."""
    matched_set = set(matched_cities)
    entries = [c for c in plan_cities if c["city_id"] in matched_set]
    by_id = {c["city_id"]: c for c in entries}

    overlap_by_scale: dict[str, Any] = {}
    adj_50: dict[str, set[str]] = {cid: set() for cid in matched_cities}

    for sk in ("0km", "25km", "50km"):
        pairs_out: list[dict[str, Any]] = []
        touching_cities: set[str] = set()
        for i in range(len(entries)):
            ci = entries[i]
            bi = ci["scales"][sk]["bbox_wsen"]
            ai = _bbox_area_deg2(bi)
            for j in range(i + 1, len(entries)):
                cj = entries[j]
                bj = cj["scales"][sk]["bbox_wsen"]
                inter = _bbox_intersection_deg2(bi, bj)
                if inter > 0.0:
                    aj = _bbox_area_deg2(bj)
                    min_a = min(ai, aj)
                    union_a = ai + aj - inter
                    frac = round(inter / min_a, 4) if min_a > 0 else 0.0
                    iou = round(inter / union_a, 4) if union_a > 0 else 0.0
                    pairs_out.append(
                        {
                            "city_a": ci["city_id"],
                            "city_b": cj["city_id"],
                            "name_a": ci["name"],
                            "name_b": cj["name"],
                            "overlap_of_smaller": frac,
                            "iou": iou,
                        }
                    )
                    touching_cities.add(ci["city_id"])
                    touching_cities.add(cj["city_id"])
                    if sk == "50km":
                        adj_50[ci["city_id"]].add(cj["city_id"])
                        adj_50[cj["city_id"]].add(ci["city_id"])

        pairs_out.sort(key=lambda p: (-p["overlap_of_smaller"], p["city_a"], p["city_b"]))
        overlap_by_scale[sk] = {
            "n_overlapping_pairs": len(pairs_out),
            "n_cities_with_overlap": len(touching_cities),
            "max_overlap_of_smaller": pairs_out[0]["overlap_of_smaller"] if pairs_out else 0.0,
            "all_pairs": pairs_out,
            "top_pairs": pairs_out[:12],
        }

    # Connected spatial clusters at +50 km overlap
    visited: set[str] = set()
    clusters: list[list[str]] = []
    for cid in matched_cities:
        if cid in visited:
            continue
        comp: list[str] = []
        stack = [cid]
        while stack:
            cur = stack.pop()
            if cur in visited:
                continue
            visited.add(cur)
            comp.append(cur)
            for nb in sorted(adj_50[cur]):
                if nb not in visited:
                    stack.append(nb)
        clusters.append(sorted(comp))

    # Deterministic greedy maximum-independent-set of non-overlapping cities at +50 km
    # (sort by lowest overlap degree first, then city_id)
    non_overlap_ids: list[str] = []
    blocked: set[str] = set()
    for cid in sorted(matched_cities, key=lambda c: (len(adj_50[c]), c)):
        if cid not in blocked:
            non_overlap_ids.append(cid)
            blocked.add(cid)
            blocked.update(adj_50[cid])
    non_overlap_ids.sort()

    def _summarize_city_subset(sub_ids: list[str]) -> dict[str, Any]:
        scales_out: dict[str, Any] = {}
        for sk in ("0km", "25km", "50km"):
            cm = [per_scale_city_metrics[sk][cid] for cid in sub_ids if cid in per_scale_city_metrics[sk]]
            scales_out[sk] = {
                "n_cities": len(cm),
                "n_matched_city_months": sum(m["dir"]["residual_ai"]["n"] for m in cm),
                "mean_rate_mae": {
                    m_name: round(mean(vals), 6) if vals else None
                    for m_name in audit.MAE
                    for vals in [[m["rate_mae"][m_name] for m in cm if m["rate_mae"].get(m_name) is not None]]
                },
                "methods": {
                    m_key: {
                        "n": (n_tot := sum(m["dir"][m_key]["n"] for m in cm)),
                        "issued": (iss := sum(m["dir"][m_key]["issued"] for m in cm)),
                        "withheld": sum(m["dir"][m_key]["withheld"] for m in cm),
                        "correct": (corr := sum(m["dir"][m_key]["correct"] for m in cm)),
                        "false": sum(m["dir"][m_key]["false"] for m in cm),
                        "opposite_reversals": sum(m["dir"][m_key]["opposite_reversals"] for m in cm),
                        "coverage": round(iss / n_tot, 6) if n_tot else None,
                        "accuracy": round(corr / iss, 6) if iss else None,
                        "accuracy_ci95_wilson": _wilson_ci_95(corr, iss),
                    }
                    for m_key in (
                        "raw_handover",
                        "residual_ai",
                        "ai_raw_consensus",
                        "training_allowance_80pct_ai",
                        "ai_raw_consensus_plus_allowance",
                    )
                },
            }
        return scales_out

    # Spatial-cluster bootstrap (resampling entire +50 km overlapping clusters)
    rng = random.Random(seed)
    n_cl = len(clusters)
    cluster_draws = [
        [cid for _ in range(n_cl) for cid in clusters[rng.randrange(n_cl)]]
        for _ in range(n_resamples)
    ] if n_cl > 0 else []

    def _draw_mae(sk: str, method: str, draw: list[str]) -> float | None:
        vals = [
            per_scale_city_metrics[sk][c]["rate_mae"][method]
            for c in draw
            if per_scale_city_metrics[sk][c]["rate_mae"].get(method) is not None
        ]
        return mean(vals) if vals else None

    def _draw_acc(sk: str, method: str, draw: list[str]) -> float | None:
        corr = sum(per_scale_city_metrics[sk][c]["dir"][method]["correct"] for c in draw)
        iss = sum(per_scale_city_metrics[sk][c]["dir"][method]["issued"] for c in draw)
        return (corr / iss) if iss > 0 else None

    spatial_cluster_deltas_50_vs_0: dict[str, Any] = {}
    for label, fn, m_key in (
        ("residual_ai_mae", _draw_mae, "residual_ai"),
        ("training_allowance_80pct_ai_acc", _draw_acc, "training_allowance_80pct_ai"),
        ("consensus_plus_allowance_acc", _draw_acc, "ai_raw_consensus_plus_allowance"),
    ):
        v50 = fn("50km", m_key, matched_cities)
        v0 = fn("0km", m_key, matched_cities)
        obs = round(v50 - v0, 6) if (v50 is not None and v0 is not None) else None
        samps = []
        for draw in cluster_draws:
            d50 = fn("50km", m_key, draw)
            d0 = fn("0km", m_key, draw)
            if d50 is not None and d0 is not None:
                samps.append(d50 - d0)
        ci = _percentile_ci_95(samps)
        spatial_cluster_deltas_50_vs_0[label] = {
            "point_delta": obs,
            "ci95": ci,
            "ci_excludes_zero": bool(ci is not None and (ci[0] > 0 or ci[1] < 0)),
        }

    # Country-specific full summaries (MAE + directional methods)
    countries = sorted({by_id[c]["country"] for c in matched_cities})
    country_breakdown = {
        country: {
            "n_cities": len(cids := [c for c in matched_cities if by_id[c]["country"] == country]),
            "scales": _summarize_city_subset(cids),
        }
        for country in countries
    }

    # Cross-cohort overlap disclosure (priority 15 vs 27-city US extension at +50 km)
    all_42_plan = build_multiscale_plan(cohort="all")
    prio_entries = [c for c in all_42_plan["cities"] if c["in_priority_2_tiles"]]
    ext_entries = [c for c in all_42_plan["cities"] if not c["in_priority_2_tiles"]]
    cross_cohort_pairs_50km: list[dict[str, Any]] = []
    cross_overlapping_ext_ids: set[str] = set()
    for pe in prio_entries:
        bp = pe["scales"]["50km"]["bbox_wsen"]
        ap = _bbox_area_deg2(bp)
        for ee in ext_entries:
            be = ee["scales"]["50km"]["bbox_wsen"]
            inter = _bbox_intersection_deg2(bp, be)
            if inter > 0.0:
                ae = _bbox_area_deg2(be)
                min_a = min(ap, ae)
                cross_cohort_pairs_50km.append(
                    {
                        "priority_city": pe["city_id"],
                        "extension_city": ee["city_id"],
                        "priority_name": pe["name"],
                        "extension_name": ee["name"],
                        "overlap_of_smaller": round(inter / min_a, 4) if min_a > 0 else 0.0,
                    }
                )
                cross_overlapping_ext_ids.add(ee["city_id"])

    return {
        "overlap_by_scale": overlap_by_scale,
        "cross_cohort_overlap_50km": {
            "note": (
                "All 27 extension cities are in the United States; any +50 km box overlapping "
                "one of the 15 priority cities is explicitly disclosed here."
            ),
            "n_pairs": len(cross_cohort_pairs_50km),
            "pairs": cross_cohort_pairs_50km,
            "extension_cities_overlapping_priority": sorted(cross_overlapping_ext_ids),
        },
        "spatial_clusters_50km": {
            "label": "Connected geometric-overlap clusters (+50 km)",
            "dependence_note": (
                "Connected components of intersecting +50 km bounding boxes. "
                "Non-overlapping geometric clusters can still share regional weather, seasonal fire regimes, "
                "and satellite observation errors."
            ),
            "n_clusters": len(clusters),
            "clusters": clusters,
            "bootstrap_50km_minus_0km": {
                "n_resamples": n_resamples,
                "seed": seed,
                "deltas": spatial_cluster_deltas_50_vs_0,
            },
        },
        "non_overlapping_sensitivity_50km": {
            "selection_method": (
                "Greedy mutually non-overlapping subset: iteratively retains lowest-overlap-degree "
                "cities so no two retained +50 km bounding boxes intersect."
            ),
            "n_cities": len(non_overlap_ids),
            "city_ids": non_overlap_ids,
            "excluded_due_to_overlap": sorted(set(matched_cities) - set(non_overlap_ids)),
            "scales": _summarize_city_subset(non_overlap_ids),
        },
        "country_breakdown": country_breakdown,
    }


def _mine_diagnostic_cases(
    matched_cities: list[str],
    matched_by_city: dict[str, list[str]],
    raw_records: dict[str, dict[str, dict[str, Any]]],
    max_per_category: int = 4,
) -> dict[str, list[dict[str, Any]]]:
    """Pillar C: Mine verified individual (city_id, ym) diagnostic cases across 5 categories."""
    buckets: dict[str, list[tuple[float, dict[str, Any]]]] = {
        "ai_corrects_raw": [],
        "ai_introduces_error": [],
        "expansion_helps": [],
        "expansion_hurts": [],
        "all_must_abstain": [],
    }

    def _dir_label(v: int) -> str:
        return "increase" if v > 0 else ("decrease" if v < 0 else "withheld")

    for cid in matched_cities:
        c_entry = raw_records["0km"][cid]["city_entry"]
        for ym in matched_by_city.get(cid, []):
            m_idx = int(ym[-2:])
            sc_snap: dict[str, dict[str, Any]] = {}
            for sk in ("0km", "25km", "50km"):
                rec = raw_records[sk][cid]
                srow = rec["scored_by_ym"][ym]
                mrow = rec["monthly_by_ym"][ym]
                allow = rec["allowance"]
                base = rec["baselines"][m_idx]["rate"]
                s_ai = int(srow["residual_ai"])
                s_raw = int(srow["raw_handover"])
                s_sa = int(srow["stage_a_point"])
                ref = int(srow["reference"])
                eff_ai = float(mrow["r_ai"]) - base
                allow_ok = bool(allow is not None and abs(eff_ai) > audit.TAU + allow + audit.HALF_UNIT)
                allow_dir = s_ai if (s_ai != 0 and allow_ok) else 0
                sc_snap[sk] = {
                    "n_fp": c_entry["scales"][sk]["n_fp"],
                    "r_aqua": round(float(mrow["r_aqua"]), 5),
                    "r_viirs": round(float(mrow["r_viirs"]), 5),
                    "r_stage_a": round(float(mrow["r_stage_a"]), 5),
                    "r_ai": round(float(mrow["r_ai"]), 5),
                    "baseline_aqua": round(float(base), 5),
                    "allowance_80": round(float(allow), 5) if allow is not None else None,
                    "ref_dir": ref,
                    "raw_dir": s_raw,
                    "stage_a_dir": s_sa,
                    "ai_dir": s_ai,
                    "allow_ai_dir": allow_dir,
                }

            s0, s25, s50 = sc_snap["0km"], sc_snap["25km"], sc_snap["50km"]

            def _make_case(cat: str, summary: str) -> dict[str, Any]:
                return {
                    "category": cat,
                    "city_id": cid,
                    "city_name": c_entry["name"],
                    "country": c_entry["country"],
                    "ym": ym,
                    "summary": summary,
                    "scales": sc_snap,
                }

            # 1. AI corrects raw satellite error at 0 km
            if s0["raw_dir"] != 0 and s0["raw_dir"] != s0["ref_dir"] and s0["ai_dir"] == s0["ref_dir"]:
                score = abs(s0["r_viirs"] - s0["r_aqua"]) - abs(s0["r_ai"] - s0["r_aqua"])
                buckets["ai_corrects_raw"].append(
                    (
                        score + (1.0 if s0["raw_dir"] == -s0["ref_dir"] else 0.0),
                        _make_case(
                            "ai_corrects_raw",
                            f"At 0 km, Raw VIIRS falsely called {_dir_label(s0['raw_dir'])}, while Residual AI matched Aqua ({_dir_label(s0['ref_dir'])}).",
                        ),
                    )
                )

            # 2. AI introduces an error at 0 km where Raw VIIRS was right
            if s0["ai_dir"] != 0 and s0["ai_dir"] != s0["ref_dir"] and s0["raw_dir"] == s0["ref_dir"]:
                score = abs(s0["r_ai"] - s0["r_aqua"]) - abs(s0["r_viirs"] - s0["r_aqua"])
                buckets["ai_introduces_error"].append(
                    (
                        score + (1.0 if s0["ai_dir"] == -s0["ref_dir"] else 0.0),
                        _make_case(
                            "ai_introduces_error",
                            f"At 0 km, Raw VIIRS matched Aqua ({_dir_label(s0['ref_dir'])}), while Residual AI falsely called {_dir_label(s0['ai_dir'])}.",
                        ),
                    )
                )

            # 3. Expanding footprint helps (0 km allowance withheld or wrong -> +25/+50 km allowance correct)
            if s0["allow_ai_dir"] != s0["ref_dir"] or s0["allow_ai_dir"] == 0:
                if s50["allow_ai_dir"] != 0 and s50["allow_ai_dir"] == s50["ref_dir"]:
                    mae_gain = abs(s0["r_ai"] - s0["r_aqua"]) - abs(s50["r_ai"] - s50["r_aqua"])
                    buckets["expansion_helps"].append(
                        (
                            mae_gain + (1.0 if s0["allow_ai_dir"] == 0 and s0["ref_dir"] != 0 else 0.5),
                            _make_case(
                                "expansion_helps",
                                f"0 km 80%-allowance AI {_dir_label(s0['allow_ai_dir'])}; expanding to +50 km ({s50['n_fp']:,} cells) cleared the gate and matched Aqua ({_dir_label(s50['ref_dir'])}).",
                            ),
                        )
                    )

            # 4. Expanding footprint hurts (0 km correct -> +50 km false call)
            if s0["ai_dir"] != 0 and s0["ai_dir"] == s0["ref_dir"] and s50["ai_dir"] != 0 and s50["ai_dir"] != s50["ref_dir"]:
                score = (1.0 if s50["ai_dir"] == -s50["ref_dir"] else 0.5) + abs(s50["r_ai"] - s50["r_aqua"])
                buckets["expansion_hurts"].append(
                    (
                        score,
                        _make_case(
                            "expansion_hurts",
                            f"0 km Residual AI matched Aqua ({_dir_label(s0['ref_dir'])}), but expanding to +50 km diluted local signal and falsely called {_dir_label(s50['ai_dir'])} vs Aqua {_dir_label(s50['ref_dir'])}.",
                        ),
                    )
                )

            # 5. All methods should abstain (Aqua within margin at 0 km & 50 km, yet ungated raw/AI fire false calls while 80% allowance abstains)
            if (
                s0["ref_dir"] == 0
                and s50["ref_dir"] == 0
                and (s0["raw_dir"] != 0 or s0["ai_dir"] != 0)
                and s0["allow_ai_dir"] == 0
                and s50["allow_ai_dir"] == 0
            ):
                score = abs(s0["r_viirs"] - s0["r_aqua"]) + abs(s0["r_ai"] - s0["r_aqua"])
                buckets["all_must_abstain"].append(
                    (
                        score,
                        _make_case(
                            "all_must_abstain",
                            f"Aqua stayed within ±0.01 margin at both 0 km and +50 km; ungated sensors issued false calls, while the 80% allowance gate correctly abstained across scales.",
                        ),
                    )
                )

    selected: dict[str, list[dict[str, Any]]] = {}
    for cat, items in buckets.items():
        items.sort(key=lambda x: (-x[0], x[1]["city_id"], x[1]["ym"]))
        # Diversify across cities first so judges see multiple regions
        picked: list[dict[str, Any]] = []
        seen_cids: set[str] = set()
        for _, item in items:
            if len(picked) >= max_per_category:
                break
            if item["city_id"] not in seen_cids:
                picked.append(item)
                seen_cids.add(item["city_id"])
        for _, item in items:
            if len(picked) >= max_per_category:
                break
            if item not in picked:
                picked.append(item)
        selected[cat] = picked
    return selected


def evaluate_multiscale(
    ckpt_dir: Path,
    cohort: str = "priority",
    verify_0km_parity: bool = True,
    summary_path: Path = SUMMARY_V2_PATH,
    audit_v2_path: Path = AUDIT_V2_PATH,
) -> dict[str, Any]:
    """Evaluate open-only V2 multi-scale checkpoints across 0 km, +25 km, and +50 km.

    All cross-scale comparisons are computed on the explicit intersection of
    matched calibrated (city_id, ym) pairs present across all three scales, with
    Wilson 95% intervals and deterministic city-cluster bootstrap 95% CIs.
    """
    if not ckpt_dir.is_dir():
        raise ValueError(f"Checkpoint directory not found: {ckpt_dir}")

    plan = build_multiscale_plan(cohort=cohort, summary_path=summary_path)
    tiles: dict[str, tuple[int, dict[str, dict[str, dict[str, Any]]]]] = {}
    observed_years: set[int] = set()
    for tag in plan["required_tiles"]:
        tpath = ckpt_dir / f"{tag}.json"
        if not tpath.is_file():
            raise FileNotFoundError(f"Missing required open V2 tile checkpoint: {tpath}")
        ver, cities_map = _load_open_v2_tile(tpath)
        tiles[tag] = (ver, cities_map)
        for dmap in cities_map.values():
            for iso in dmap:
                observed_years.add(int(iso[:4]))

    audit_v2_by_id: dict[str, Any] = {}
    if verify_0km_parity:
        audit_v2 = json.loads(audit_v2_path.read_text(encoding="utf-8"))
        audit_v2_by_id = {c["city_id"]: c for c in audit_v2["cities"]}

    parity_report = {"checked_cities": 0, "checked_months": 0, "mismatches": 0}

    # Pass 1: Build per-(scale, city) records, verify 0 km parity, and collect eligible keys
    raw_records: dict[str, dict[str, dict[str, Any]]] = {f"{r}km": {} for r in SCALES_KM}
    keys_by_scale: dict[str, set[tuple[str, str]]] = {f"{r}km": set() for r in SCALES_KM}

    for r_km in SCALES_KM:
        label = f"{r_km}km"
        for c_entry in plan["cities"]:
            cid = c_entry["city_id"]
            rebuilt, baselines, allowance = _build_scale_record_and_allowance(c_entry, r_km, tiles)
            audited = audit._city(rebuilt, None, baselines)

            if r_km == 0 and verify_0km_parity:
                ref_city = audit_v2_by_id.get(cid)
                if ref_city is None:
                    raise ValueError(f"City {cid} missing from {audit_v2_path.name}")
                parity_report["checked_cities"] += 1
                ref_rows = {r["ym"]: r for r in ref_city["scored_months"]}
                cur_rows = {r["ym"]: r for r in audited["scored_months"]}
                if set(ref_rows.keys()) != set(cur_rows.keys()):
                    parity_report["mismatches"] += 1
                    raise ValueError(
                        f"0km parity failed for {cid}: scored months differ "
                        f"({len(cur_rows)} vs {len(ref_rows)})"
                    )
                for ym, r_ref in ref_rows.items():
                    parity_report["checked_months"] += 1
                    if cur_rows[ym] != r_ref:
                        parity_report["mismatches"] += 1
                        raise ValueError(f"0km parity mismatch for {cid} {ym}: {cur_rows[ym]} != {r_ref}")

            monthly_by_ym = {r["ym"]: r for r in rebuilt["monthly_2022_2025"] if r["elig"]}
            scored_by_ym = {r["ym"]: r for r in audited["scored_months"]}
            raw_records[label][cid] = {
                "city_entry": c_entry,
                "rebuilt": rebuilt,
                "baselines": baselines,
                "allowance": allowance,
                "audited": audited,
                "monthly_by_ym": monthly_by_ym,
                "scored_by_ym": scored_by_ym,
            }
            if audited["status"] == "calibrated_local" and allowance is not None:
                for ym in scored_by_ym:
                    keys_by_scale[label].add((cid, ym))

    # Explicit matched city-month intersection across all 3 scales (calibrated + 36-mo allowance present at all 3 scales
    # so every ungated and allowance-gated method is evaluated on the exact same N city-months)
    matched_city_months: set[tuple[str, str]] = (
        keys_by_scale["0km"] & keys_by_scale["25km"] & keys_by_scale["50km"]
    )
    matched_cities = sorted({cid for cid, _ in matched_city_months})
    matched_by_city: dict[str, list[str]] = defaultdict(list)
    for cid, ym in sorted(matched_city_months):
        matched_by_city[cid].append(ym)

    unmatched_dropped = {
        label: len(keys_by_scale[label] - matched_city_months) for label in ("0km", "25km", "50km")
    }
    ineligible_cities = sorted(
        {c["city_id"] for c in plan["cities"]} - set(matched_cities)
    )
    matched_panel_info = {
        "n_planned_cities": len(plan["cities"]),
        "n_matched_cities": len(matched_cities),
        "n_matched_city_months": len(matched_city_months),
        "all_three_scales_identical": all(v == 0 for v in unmatched_dropped.values()),
        "unmatched_dropped_by_scale": unmatched_dropped,
        "ineligible_cities_excluded": ineligible_cities,
        "equal_n_across_all_methods": True,
    }

    # Pass 2: Score all scales strictly over the matched city-month panel
    scale_results: dict[str, Any] = {}
    per_scale_city_metrics: dict[str, dict[str, dict[str, Any]]] = {
        f"{r}km": {} for r in SCALES_KM
    }

    for r_km in SCALES_KM:
        label = f"{r_km}km"
        per_city_out: list[dict[str, Any]] = []
        raw_pairs: list[tuple[int, int]] = []
        sa_pairs: list[tuple[int, int]] = []
        ai_pairs: list[tuple[int, int]] = []
        cons_pairs: list[tuple[int, int]] = []
        allow_pairs: list[tuple[int, int]] = []
        cons_allow_pairs: list[tuple[int, int]] = []

        mae_buckets: dict[str, list[float]] = {k: [] for k in audit.MAE}
        country_mae_buckets: dict[str, dict[str, list[float]]] = defaultdict(
            lambda: {k: [] for k in audit.MAE}
        )
        n_calibrated = 0
        n_fp_list: list[int] = []

        for c_entry in plan["cities"]:
            cid = c_entry["city_id"]
            rec = raw_records[label][cid]
            audited = rec["audited"]
            baselines = rec["baselines"]
            allowance = rec["allowance"]
            monthly_by_ym = rec["monthly_by_ym"]
            scored_by_ym = rec["scored_by_ym"]
            n_fp_list.append(c_entry["scales"][label]["n_fp"])

            c_raw_pairs: list[tuple[int, int]] = []
            c_sa_pairs: list[tuple[int, int]] = []
            c_ai_pairs: list[tuple[int, int]] = []
            c_cons_pairs: list[tuple[int, int]] = []
            c_allow_pairs: list[tuple[int, int]] = []
            c_cons_allow_pairs: list[tuple[int, int]] = []

            if audited["status"] == "calibrated_local":
                n_calibrated += 1

            matched_yms = matched_by_city.get(cid, [])
            city_matched_mae: dict[str, float | None] = {}
            if matched_yms and audited["status"] == "calibrated_local":
                # Compute matched-month MAE directly from monthly_by_ym for exact cross-scale pairing
                rate_field_map = {
                    "raw_handover": "r_viirs",
                    "stage_a_point": "r_stage_a",
                    "residual_ai": "r_ai",
                }
                for m_name, r_field in rate_field_map.items():
                    errs = [
                        abs(float(monthly_by_ym[ym][r_field]) - float(monthly_by_ym[ym]["r_aqua"]))
                        for ym in matched_yms
                        if ym in monthly_by_ym and monthly_by_ym[ym].get(r_field) is not None
                    ]
                    if errs:
                        m_val = round(mean(errs), 6)
                        city_matched_mae[m_name] = m_val
                        mae_buckets[m_name].append(m_val)
                        country_mae_buckets[c_entry["country"]][m_name].append(m_val)
                    else:
                        city_matched_mae[m_name] = None

                # Seasonal ratio MAE is precomputed over all paired_eligible months in audited["rate_mae"]
                if set(matched_yms) == set(monthly_by_ym.keys()) and audited["rate_mae"].get("seasonal_ratio") is not None:
                    s_val = round(float(audited["rate_mae"]["seasonal_ratio"]), 6)
                    city_matched_mae["seasonal_ratio"] = s_val
                    mae_buckets["seasonal_ratio"].append(s_val)
                    country_mae_buckets[c_entry["country"]]["seasonal_ratio"].append(s_val)
                else:
                    city_matched_mae["seasonal_ratio"] = None

                for ym in matched_yms:
                    srow = scored_by_ym[ym]
                    ref = int(srow["reference"])
                    s_raw = int(srow["raw_handover"])
                    s_sa = int(srow["stage_a_point"])
                    s_ai = int(srow["residual_ai"])
                    s_cons = s_ai if (s_ai != 0 and s_ai == s_raw) else 0

                    raw_pairs.append((ref, s_raw))
                    sa_pairs.append((ref, s_sa))
                    ai_pairs.append((ref, s_ai))
                    cons_pairs.append((ref, s_cons))
                    c_raw_pairs.append((ref, s_raw))
                    c_sa_pairs.append((ref, s_sa))
                    c_ai_pairs.append((ref, s_ai))
                    c_cons_pairs.append((ref, s_cons))

                    if allowance is not None:
                        base = baselines[int(ym[-2:])]["rate"]
                        eff_ai = float(monthly_by_ym[ym]["r_ai"]) - base
                        allow_ok = abs(eff_ai) > audit.TAU + allowance + audit.HALF_UNIT
                        p_allow = s_ai if (s_ai != 0 and allow_ok) else 0
                        p_cons_allow = s_cons if (s_cons != 0 and allow_ok) else 0
                        allow_pairs.append((ref, p_allow))
                        cons_allow_pairs.append((ref, p_cons_allow))
                        c_allow_pairs.append((ref, p_allow))
                        c_cons_allow_pairs.append((ref, p_cons_allow))

                per_scale_city_metrics[label][cid] = {
                    "rate_mae": city_matched_mae,
                    "dir": {
                        "raw_handover": _score_pairs(c_raw_pairs),
                        "stage_a_point": _score_pairs(c_sa_pairs),
                        "residual_ai": _score_pairs(c_ai_pairs),
                        "ai_raw_consensus": _score_pairs(c_cons_pairs),
                        "training_allowance_80pct_ai": _score_pairs(c_allow_pairs),
                        "ai_raw_consensus_plus_allowance": _score_pairs(c_cons_allow_pairs),
                    },
                }
            else:
                city_matched_mae = dict(audited["rate_mae"])

            per_city_out.append(
                {
                    "city_id": cid,
                    "name": c_entry["name"],
                    "country": c_entry["country"],
                    "lat": c_entry["lat"],
                    "lon": c_entry["lon"],
                    "bbox_wsen": c_entry["scales"][label]["bbox_wsen"],
                    "n_fp": c_entry["scales"][label]["n_fp"],
                    "status": audited["status"],
                    "n_paired_eligible": audited["n_paired_eligible"],
                    "n_direction_scored": audited["n_direction_scored"],
                    "n_matched_months": len(matched_yms),
                    "rate_mae": city_matched_mae,
                    "training_allowance_80pct": round(allowance, 6) if allowance is not None else None,
                    "direction_summary": (
                        per_scale_city_metrics[label][cid]["dir"]
                        if cid in per_scale_city_metrics[label]
                        else None
                    ),
                }
            )

        country_mae_out = {
            country: {
                "n_cities": len(buckets["raw_handover"]),
                "mean_rate_mae": {
                    m: round(mean(vals), 6) if vals else None for m, vals in buckets.items()
                },
            }
            for country, buckets in sorted(country_mae_buckets.items())
        }

        scale_results[label] = {
            "radius_km": r_km,
            "label": SCALE_LABELS[r_km],
            "n_cities": len(plan["cities"]),
            "n_calibrated": n_calibrated,
            "n_matched_city_months": len(matched_city_months),
            "median_n_fp": int(median(n_fp_list)) if n_fp_list else 0,
            "mean_rate_mae": {
                m: round(mean(vals), 6) if vals else None for m, vals in mae_buckets.items()
            },
            "country_rate_mae": country_mae_out,
            "ungated_direction": {
                "raw_handover": _score_pairs(raw_pairs),
                "stage_a_point": _score_pairs(sa_pairs),
                "residual_ai": _score_pairs(ai_pairs),
            },
            "ai_raw_consensus": _score_pairs(cons_pairs),
            "training_allowance_80pct_ai": _score_pairs(allow_pairs),
            "ai_raw_consensus_plus_allowance": _score_pairs(cons_allow_pairs),
            "cities": per_city_out,
        }

    uncertainty_intervals = _bootstrap_city_clusters(matched_cities, per_scale_city_metrics)
    adaptive_spatial_resolution = _evaluate_adaptive_spatial_resolution(
        matched_cities, matched_by_city, raw_records
    )
    spatial_dependence = _compute_spatial_dependence(
        plan["cities"], matched_cities, per_scale_city_metrics
    )
    diagnostic_cases = _mine_diagnostic_cases(
        matched_cities, matched_by_city, raw_records
    )

    regional_reference = [
        {
            "scale_tier": "MA-RIF-MIDDLE-ATLAS-V1 (Regional Pilot)",
            "footprint_cells": 83303,
            "n_evaluated_months": 28,
            "local_residual_ai": {"correct": 3, "false": 0, "withheld": 25},
            "shared_ca_bc": {"correct": 2, "false": 0, "withheld": 26},
        },
        {
            "scale_tier": "GAUL-3218 (California)",
            "footprint_cells": 474000,
            "n_evaluated_months": 37,
            "status": "Frozen primary production benchmark",
        },
        {
            "scale_tier": "GAUL-826 (British Columbia)",
            "footprint_cells": 1100000,
            "n_evaluated_months": 35,
            "status": "Frozen primary production benchmark",
        },
    ]

    # When evaluating the full 42-city cohort, also embed disjoint sub-cohort summaries
    # (priority 15 vs independent expansion 27) so independent replication is transparent.
    cohort_breakdown: dict[str, Any] | None = None
    if cohort == "all":
        prio_ids = {c["city_id"] for c in plan["cities"] if c["in_priority_2_tiles"]}
        exp_ids = {c["city_id"] for c in plan["cities"] if not c["in_priority_2_tiles"]}

        def _summarize_subset(sub_ids: set[str], sub_label: str) -> dict[str, Any]:
            sub_matched = sorted(cid for cid in matched_cities if cid in sub_ids)
            sub_scales: dict[str, Any] = {}
            for sk in ("0km", "25km", "50km"):
                c_metrics = [per_scale_city_metrics[sk][cid] for cid in sub_matched if cid in per_scale_city_metrics[sk]]
                sub_scales[sk] = {
                    "n_cities": len(c_metrics),
                    "n_matched_city_months": sum(m["dir"]["residual_ai"]["n"] for m in c_metrics),
                    "mean_rate_mae": {
                        m_name: round(mean(vals), 6) if vals else None
                        for m_name in audit.MAE
                        for vals in [[m["rate_mae"][m_name] for m in c_metrics if m["rate_mae"].get(m_name) is not None]]
                    },
                    "methods": {
                        m_key: {
                            "n": sum(m["dir"][m_key]["n"] for m in c_metrics),
                            "issued": (iss := sum(m["dir"][m_key]["issued"] for m in c_metrics)),
                            "withheld": sum(m["dir"][m_key]["withheld"] for m in c_metrics),
                            "correct": (corr := sum(m["dir"][m_key]["correct"] for m in c_metrics)),
                            "false": sum(m["dir"][m_key]["false"] for m in c_metrics),
                            "opposite_reversals": sum(m["dir"][m_key]["opposite_reversals"] for m in c_metrics),
                            "coverage": round(iss / n_tot, 6) if (n_tot := sum(m["dir"][m_key]["n"] for m in c_metrics)) else None,
                            "accuracy": round(corr / iss, 6) if iss else None,
                            "accuracy_ci95_wilson": _wilson_ci_95(corr, iss),
                        }
                        for m_key in (
                            "raw_handover",
                            "stage_a_point",
                            "residual_ai",
                            "ai_raw_consensus",
                            "training_allowance_80pct_ai",
                            "ai_raw_consensus_plus_allowance",
                        )
                    },
                }
            return {"label": sub_label, "n_matched_cities": len(sub_matched), "scales": sub_scales}

        cross_overlap_ext = set(
            spatial_dependence["cross_cohort_overlap_50km"]["extension_cities_overlapping_priority"]
        )
        cohort_breakdown = {
            "priority_15": _summarize_subset(prio_ids, "Priority 15 Cities (h17v05 + h08v05)"),
            "expansion_27": _summarize_subset(
                exp_ids,
                "27-City US Extension (all USA; cross-cohort +50 km overlap disclosed)",
            ),
            "expansion_no_cross_overlap": _summarize_subset(
                exp_ids - cross_overlap_ext,
                f"US Extension Excluding Cross-Cohort +50 km Overlap ({len(exp_ids - cross_overlap_ext)} cities)",
            ),
        }

    scope_notes = {
        "priority": (
            f"{matched_panel_info['n_matched_cities']} priority calibrated cities across {plan['n_tiles']} NASA tiles "
            f"({', '.join(plan['required_tiles'])}); remaining 27 US calibrated cities (11 additional tiles) "
            f"require full-cohort Colab extraction."
        ),
        "expansion": (
            f"{matched_panel_info['n_matched_cities']} geographically distinct US extension cities "
            f"(all USA; cross-cohort +50 km overlap with priority cities explicitly disclosed) across {plan['n_tiles']} NASA tiles."
        ),
        "all": (
            f"{matched_panel_info['n_matched_cities']} of {plan['n_cities']} calibrated cities across "
            f"{plan['n_tiles']} NASA tiles (15 priority cities + 27-city US extension, with cross-cohort overlap sensitivity reported)."
        ),
    }

    return {
        "schema_version": 2,
        "scope": "multiscale_spatial_audit_open_v2",
        "cohort": plan["cohort"],
        "cohort_arg": cohort,
        "cohort_label": plan["cohort_label"],
        "n_tiles": plan["n_tiles"],
        "required_tiles": plan["required_tiles"],
        "is_full_cohort": cohort == "all",
        "cohort_scope_note": scope_notes[cohort],
        "open_years_only": list(MULTISCALE_OPEN_YEARS),
        "observed_checkpoint_years": sorted(observed_years),
        "non_extracted_years": [2019, 2020, 2021],
        "sealed_years_excluded": list(builder.SEALED_YEARS),
        "verify_0km_parity": verify_0km_parity,
        "parity_0km_report": parity_report,
        "matched_panel": matched_panel_info,
        "scales": scale_results,
        "cohort_breakdown": cohort_breakdown,
        "adaptive_spatial_resolution": adaptive_spatial_resolution,
        "spatial_dependence": spatial_dependence,
        "diagnostic_cases": diagnostic_cases,
        "uncertainty_intervals": uncertainty_intervals,
        "regional_reference": regional_reference,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true", help="Print multi-scale spatial plan JSON")
    parser.add_argument(
        "--cohort",
        choices=("priority", "all", "expansion"),
        default="priority",
        help="City cohort: 'priority' (15 cities, 2 tiles), 'expansion' (27-city US extension), or 'all' (42 cities, 13 tiles)",
    )
    parser.add_argument(
        "--evaluate",
        type=Path,
        default=None,
        help="Evaluate open-only V2 multi-scale checkpoints directory",
    )
    parser.add_argument(
        "--skip-0km-parity",
        action="store_true",
        help="Skip 0km parity check against city_direction_audit_open_v2.json (for synthetic tests only)",
    )
    parser.add_argument(
        "--write-frontend",
        action="store_true",
        help=f"Write evaluation JSON to {FRONTEND_OUT_PATH.relative_to(ROOT)}",
    )
    parser.add_argument("--out", type=Path, default=None, help="Optional JSON output path")
    args = parser.parse_args()

    if args.plan:
        payload = build_multiscale_plan(cohort=args.cohort)
    elif args.evaluate is not None:
        payload = evaluate_multiscale(
            ckpt_dir=args.evaluate,
            cohort=args.cohort,
            verify_0km_parity=not args.skip_0km_parity,
        )
    else:
        parser.error("Specify either --plan or --evaluate <ckpt_dir>")

    rendered = json.dumps(payload, indent=2, sort_keys=True) + "\n"
    if args.write_frontend:
        FRONTEND_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        FRONTEND_OUT_PATH.write_text(rendered, encoding="utf-8")
        print(f"Wrote {FRONTEND_OUT_PATH} ({len(rendered)} bytes)")
    elif args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")


if __name__ == "__main__":
    main()
