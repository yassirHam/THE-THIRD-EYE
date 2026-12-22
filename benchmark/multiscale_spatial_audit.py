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

SCALES_KM: tuple[int, ...] = (0, 25, 50)
SCALE_LABELS: dict[int, str] = {
    0: "city",
    25: "expanded_25km",
    50: "expanded_50km",
}
PRIORITY_TILES: frozenset[str] = frozenset({"h17v05", "h08v05"})
OPEN_YEARS_SET: frozenset[int] = frozenset(builder.OPEN_YEARS)
SEALED_YEARS_SET: frozenset[int] = frozenset(builder.SEALED_YEARS)
TRAINING_YEARS_SET: frozenset[int] = frozenset(builder.TRAINING_YEARS)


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
    if cohort not in ("priority", "all"):
        raise ValueError(f"Unknown cohort {cohort!r}; expected 'priority' or 'all'")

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
        if cohort == "all" or in_priority:
            entries.append(entry)

    required_tiles = sorted({t for e in entries for t in e["tiles_union"]})
    cohort_name = "PRIORITY_2_TILES" if cohort == "priority" else "ALL_42_CALIBRATED"

    return {
        "schema_version": 1,
        "cohort": cohort_name,
        "cohort_arg": cohort,
        "scales_km": list(SCALES_KM),
        "open_years_only": list(builder.OPEN_YEARS),
        "sealed_years_excluded": list(builder.SEALED_YEARS),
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
        "coverage": round(issued / n, 6) if n else None,
        "correct": correct,
        "false": opposite + unsupported,
        "opposite_reversals": opposite,
        "unsupported_claims": unsupported,
        "missed_changes": missed,
        "accuracy": round(correct / issued, 6) if issued else None,
        "three_class_accuracy": round(sum(p == r for r, p in pairs) / n, 6) if n else None,
    }


def evaluate_multiscale(
    ckpt_dir: Path,
    cohort: str = "priority",
    verify_0km_parity: bool = True,
    summary_path: Path = SUMMARY_V2_PATH,
    audit_v2_path: Path = AUDIT_V2_PATH,
) -> dict[str, Any]:
    """Evaluate open-only V2 multi-scale checkpoints across 0 km, +25 km, and +50 km."""
    if not ckpt_dir.is_dir():
        raise ValueError(f"Checkpoint directory not found: {ckpt_dir}")

    plan = build_multiscale_plan(cohort=cohort, summary_path=summary_path)
    tiles: dict[str, tuple[int, dict[str, dict[str, dict[str, Any]]]]] = {}
    for tag in plan["required_tiles"]:
        tpath = ckpt_dir / f"{tag}.json"
        if not tpath.is_file():
            raise FileNotFoundError(f"Missing required open V2 tile checkpoint: {tpath}")
        tiles[tag] = _load_open_v2_tile(tpath)

    audit_v2_by_id: dict[str, Any] = {}
    if verify_0km_parity:
        audit_v2 = json.loads(audit_v2_path.read_text(encoding="utf-8"))
        audit_v2_by_id = {c["city_id"]: c for c in audit_v2["cities"]}

    scale_results: dict[str, Any] = {}
    parity_report = {"checked_cities": 0, "checked_months": 0, "mismatches": 0}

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
        n_calibrated = 0
        n_fp_list: list[int] = []

        for c_entry in plan["cities"]:
            cid = c_entry["city_id"]
            rebuilt, baselines, allowance = _build_scale_record_and_allowance(c_entry, r_km, tiles)
            audited = audit._city(rebuilt, None, baselines)
            n_fp_list.append(c_entry["scales"][label]["n_fp"])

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

            if audited["status"] == "calibrated_local":
                n_calibrated += 1
                for m_name in audit.MAE:
                    v = audited["rate_mae"][m_name]
                    if v is not None:
                        mae_buckets[m_name].append(float(v))

                monthly_by_ym = {r["ym"]: r for r in rebuilt["monthly_2022_2025"] if r["elig"]}
                for srow in audited["scored_months"]:
                    ym = srow["ym"]
                    ref = int(srow["reference"])
                    s_raw = int(srow["raw_handover"])
                    s_sa = int(srow["stage_a_point"])
                    s_ai = int(srow["residual_ai"])
                    s_cons = s_ai if (s_ai != 0 and s_ai == s_raw) else 0

                    raw_pairs.append((ref, s_raw))
                    sa_pairs.append((ref, s_sa))
                    ai_pairs.append((ref, s_ai))
                    cons_pairs.append((ref, s_cons))

                    if allowance is not None:
                        base = baselines[int(ym[-2:])]["rate"]
                        eff_ai = float(monthly_by_ym[ym]["r_ai"]) - base
                        allow_ok = abs(eff_ai) > audit.TAU + allowance + audit.HALF_UNIT
                        allow_pairs.append((ref, s_ai if (s_ai != 0 and allow_ok) else 0))
                        cons_allow_pairs.append((ref, s_cons if (s_cons != 0 and allow_ok) else 0))

            per_city_out.append(
                {
                    "city_id": cid,
                    "name": c_entry["name"],
                    "country": c_entry["country"],
                    "n_fp": c_entry["scales"][label]["n_fp"],
                    "status": audited["status"],
                    "n_paired_eligible": audited["n_paired_eligible"],
                    "n_direction_scored": audited["n_direction_scored"],
                    "rate_mae": audited["rate_mae"],
                    "training_allowance_80pct": round(allowance, 6) if allowance is not None else None,
                }
            )

        scale_results[label] = {
            "radius_km": r_km,
            "label": SCALE_LABELS[r_km],
            "n_cities": len(plan["cities"]),
            "n_calibrated": n_calibrated,
            "median_n_fp": int(median(n_fp_list)) if n_fp_list else 0,
            "mean_rate_mae": {
                m: round(mean(vals), 6) if vals else None for m, vals in mae_buckets.items()
            },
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

    return {
        "schema_version": 1,
        "scope": "multiscale_spatial_audit_open_v2",
        "cohort": plan["cohort"],
        "open_years_only": list(builder.OPEN_YEARS),
        "sealed_years_excluded": list(builder.SEALED_YEARS),
        "verify_0km_parity": verify_0km_parity,
        "parity_0km_report": parity_report,
        "scales": scale_results,
        "regional_reference": regional_reference,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true", help="Print multi-scale spatial plan JSON")
    parser.add_argument(
        "--cohort",
        choices=("priority", "all"),
        default="priority",
        help="City cohort: 'priority' (strictly h17v05+h08v05) or 'all' (42 calibrated cities)",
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
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")


if __name__ == "__main__":
    main()
