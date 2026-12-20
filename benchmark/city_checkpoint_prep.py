"""Zero-download checkpoint inventory, open-only sanitizer, and raw-only fold diagnostics.

Prepares existing Google Drive `_tile_checkpoints/hXXvYY.json` files for
`benchmark/city_direction_audit.py` without downloading NASA granules or
exposing sealed `2020-2021` observations.
"""

from __future__ import annotations

import argparse
import calendar
import json
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

from artifact_pipeline import build_global_cities_layer as builder

SOURCE = builder.DEFAULT_PUBLIC_OUT / "global_cities_summary.json"
PRIORITY_TILE_ORDER = ("h17v05", "h08v05", "h16v06", "h17v06")
OPEN_YEAR_SET = set(builder.OPEN_YEARS)
SEALED_YEAR_SET = set(builder.SEALED_YEARS)


def _load_summary(summary_path: Path = SOURCE) -> list[dict[str, Any]]:
    data = json.loads(summary_path.read_text(encoding="utf-8"))
    cities = data.get("cities")
    if not isinstance(cities, list) or len(cities) != 62:
        raise ValueError("Expected the published 62-city inventory in global_cities_summary.json")
    return cities


def _tile_to_cities(cohort: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    mapping: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for city in cohort:
        for tag in city["tiles"]:
            mapping[tag].append(city)
    return dict(mapping)


def inspect_checkpoints(ckpt_dir: Path, summary_path: Path = SOURCE) -> dict[str, Any]:
    """Inspect existing Drive tile checkpoints without modifying any files."""
    if not ckpt_dir.is_dir():
        raise ValueError(f"Checkpoint directory does not exist: {ckpt_dir}")
    cohort = _load_summary(summary_path)
    tile_map = _tile_to_cities(cohort)
    expected_tiles = sorted(tile_map)

    tiles_report: dict[str, dict[str, Any]] = {}
    present_tiles: set[str] = set()
    v1_tiles: list[str] = []
    v2_tiles: list[str] = []
    missing_tiles: list[str] = []

    for tag in expected_tiles:
        tile_path = ckpt_dir / f"{tag}.json"
        year_partials = sorted(p.stem.split("_")[1] for p in ckpt_dir.glob(f"{tag}_????.json"))
        covered = tile_map[tag]
        covered_ids = [c["city_id"] for c in covered]
        cal_ids = [c["city_id"] for c in covered if c["status"] == "calibrated_local"]

        if not tile_path.is_file():
            missing_tiles.append(tag)
            tiles_report[tag] = {
                "present": False,
                "schema_version": None,
                "aqua_dates_deduplicated": False,
                "n_cities_expected": len(covered_ids),
                "n_calibrated_expected": len(cal_ids),
                "cities_present": 0,
                "open_years_present": [],
                "has_sealed_2020_2021_keys": False,
                "partial_year_files": year_partials,
                "needs_jan_v2_refresh": False,
            }
            continue

        ver, dedup, cities_blob = builder.parse_checkpoint_file(tile_path)
        present_tiles.add(tag)
        if ver >= builder.CHECKPOINT_SCHEMA_V2 and dedup:
            v2_tiles.append(tag)
        else:
            v1_tiles.append(tag)

        open_years: set[int] = set()
        has_sealed = False
        cities_found = 0
        for cid in covered_ids:
            day_map = cities_blob.get(cid)
            if not isinstance(day_map, dict):
                continue
            cities_found += 1
            for iso in day_map:
                yr = int(str(iso)[:4])
                if yr in SEALED_YEAR_SET:
                    has_sealed = True
                elif yr in OPEN_YEAR_SET:
                    open_years.add(yr)

        tiles_report[tag] = {
            "present": True,
            "schema_version": ver,
            "aqua_dates_deduplicated": dedup,
            "n_cities_expected": len(covered_ids),
            "n_calibrated_expected": len(cal_ids),
            "cities_present": cities_found,
            "open_years_present": sorted(open_years),
            "has_sealed_2020_2021_keys": has_sealed,
            "partial_year_files": year_partials,
            "needs_jan_v2_refresh": ver < builder.CHECKPOINT_SCHEMA_V2 or not dedup,
        }

    ready_cities = [
        c["city_id"]
        for c in cohort
        if all(t in present_tiles for t in c["tiles"])
    ]
    ready_calibrated = [
        c["city_id"]
        for c in cohort
        if c["status"] == "calibrated_local" and all(t in present_tiles for t in c["tiles"])
    ]

    priority_queue = [
        {
            "tile": tag,
            "present": tiles_report[tag]["present"],
            "needs_jan_v2_refresh": tiles_report[tag]["needs_jan_v2_refresh"],
            "n_cities_expected": tiles_report[tag]["n_cities_expected"],
            "n_calibrated_expected": tiles_report[tag]["n_calibrated_expected"],
        }
        for tag in PRIORITY_TILE_ORDER
        if tag in tiles_report
    ]

    return {
        "ckpt_dir": str(ckpt_dir),
        "n_tiles_expected": len(expected_tiles),
        "n_tiles_present": len(present_tiles),
        "n_tiles_missing": len(missing_tiles),
        "n_tiles_v2": len(v2_tiles),
        "n_tiles_v1_legacy": len(v1_tiles),
        "missing_tiles": missing_tiles,
        "v1_legacy_tiles": v1_tiles,
        "v2_tiles": v2_tiles,
        "n_cities_ready_for_direction_audit": len(ready_cities),
        "n_calibrated_cities_ready": len(ready_calibrated),
        "priority_queue": priority_queue,
        "tiles": tiles_report,
    }


def export_open_only_checkpoints(
    src_dir: Path,
    dst_dir: Path,
    summary_path: Path = SOURCE,
) -> dict[str, Any]:
    """Create open-only copies of Drive tile checkpoints with 2020-2021 stripped.

    Original files in `src_dir` are never modified. Only canonical open dates
    in `builder.OPEN_YEARS` (2016-2019, 2022-2025) are copied to `dst_dir`.
    """
    if not src_dir.is_dir():
        raise ValueError(f"Source checkpoint directory does not exist: {src_dir}")
    if src_dir.resolve() == dst_dir.resolve():
        raise ValueError("Destination open-only directory must differ from source directory")

    cohort = _load_summary(summary_path)
    expected_tiles = sorted({tag for c in cohort for tag in c["tiles"]})
    dst_dir.mkdir(parents=True, exist_ok=True)

    exported_tiles: list[str] = []
    sealed_keys_stripped = 0
    non_open_keys_stripped = 0

    for tag in expected_tiles:
        src_path = src_dir / f"{tag}.json"
        if not src_path.is_file():
            continue
        ver, dedup, cities_blob = builder.parse_checkpoint_file(src_path)
        sanitized_cities: dict[str, dict[str, dict[str, Any]]] = {}

        for cid, day_map in cities_blob.items():
            if not isinstance(day_map, dict):
                continue
            kept_days: dict[str, dict[str, Any]] = {}
            for iso, row in day_map.items():
                parsed = date.fromisoformat(str(iso))
                if parsed.isoformat() != str(iso):
                    raise ValueError(f"Non-canonical date key {iso!r} in {tag}.json")
                if parsed.year in SEALED_YEAR_SET:
                    sealed_keys_stripped += 1
                    continue
                if parsed.year not in OPEN_YEAR_SET:
                    non_open_keys_stripped += 1
                    continue
                kept_days[str(iso)] = row
            sanitized_cities[cid] = kept_days

        if ver >= builder.CHECKPOINT_SCHEMA_V2 and dedup:
            payload: dict[str, Any] = {
                "checkpoint_schema_version": builder.CHECKPOINT_SCHEMA_V2,
                "tile_tag": tag,
                "aqua_dates_deduplicated": True,
                "viirs_dates_deduplicated": True,
                "cities": sanitized_cities,
            }
        else:
            payload = {
                "checkpoint_schema_version": 1,
                "tile_tag": tag,
                "aqua_dates_deduplicated": False,
                "cities": sanitized_cities,
            }

        out_path = dst_dir / f"{tag}.json"
        tmp_path = out_path.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
        tmp_path.replace(out_path)
        exported_tiles.append(tag)

    return {
        "src_dir": str(src_dir),
        "dst_dir": str(dst_dir),
        "n_tiles_exported": len(exported_tiles),
        "exported_tiles": exported_tiles,
        "sealed_2020_2021_day_rows_stripped": sealed_keys_stripped,
        "other_non_open_day_rows_stripped": non_open_keys_stripped,
    }


def diagnose_raw_only_folds(
    open_ckpt_dir: Path,
    summary_path: Path = SOURCE,
) -> dict[str, Any]:
    """Identify the exact 2016-2018 training failure cause for each raw-only city."""
    if not open_ckpt_dir.is_dir():
        raise ValueError(f"Open checkpoint directory does not exist: {open_ckpt_dir}")
    cohort = _load_summary(summary_path)

    loaded_tiles: dict[str, tuple[int, bool, dict[str, Any]]] = {}
    for tag in sorted({t for c in cohort for t in c["tiles"]}):
        p = open_ckpt_dir / f"{tag}.json"
        if p.is_file():
            loaded_tiles[tag] = builder.parse_checkpoint_file(p)

    diagnostics: list[dict[str, Any]] = []
    counts_by_cause: dict[str, int] = defaultdict(int)

    for city in cohort:
        if city["status"] != "raw_only":
            continue
        cid = city["city_id"]
        req = builder.city_sinu_tile_counts(city["bbox"])
        if any(t not in loaded_tiles or cid not in loaded_tiles[t][2] for t in req):
            cause = "missing_open_tile_checkpoint"
            counts_by_cause[cause] += 1
            diagnostics.append({
                "city_id": cid,
                "name": city["name"],
                "country": city["country"],
                "cause": cause,
                "n_training_months_eligible": None,
                "yearly_detections": None,
                "failed_loyo_holdout_years": None,
            })
            continue

        # Aggregate daily open 2016-2018 counts across all required tiles.
        daily: dict[str, dict[str, Any]] = defaultdict(
            lambda: {"aqua_tiles": set(), "viirs_tiles": set(), "aqua": {}, "viirs": {}, "v1_jan": False}
        )
        for tag, limit in req.items():
            ver, dedup, cities_blob = loaded_tiles[tag]
            is_v1 = ver < builder.CHECKPOINT_SCHEMA_V2 or not dedup
            for iso, row in cities_blob[cid].items():
                d = date.fromisoformat(iso)
                if d.year not in builder.TRAINING_YEARS:
                    continue
                rec = daily[iso]
                if is_v1 and builder.is_myd14a1_year_boundary_overlap(d.year, iso[5:]):
                    rec["v1_jan"] = True
                elif row.get("aqua_present") == 1:
                    da, oa = int(row["D_aqua"]), int(row["O_aqua"])
                    if not (0 <= da <= oa <= limit):
                        raise ValueError(f"Invalid Aqua counts for {cid} on {iso}")
                    rec["aqua_tiles"].add(tag)
                    rec["aqua"][tag] = (da, oa)
                if row.get("viirs_present") == 1:
                    dv, ov = int(row["D_viirs"]), int(row["O_viirs"])
                    if not (0 <= dv <= ov <= limit):
                        raise ValueError(f"Invalid VIIRS counts for {cid} on {iso}")
                    rec["viirs_tiles"].add(tag)
                    rec["viirs"][tag] = (dv, ov)

        exp_tiles = set(req)
        by_ym: dict[tuple[int, int], dict[str, int]] = defaultdict(
            lambda: {"a_days": 0, "v_days": 0, "D_aqua": 0, "O_aqua": 0, "D_viirs": 0, "O_viirs": 0}
        )
        for iso, rec in daily.items():
            yr, mo = int(iso[:4]), int(iso[5:7])
            b = by_ym[(yr, mo)]
            if not rec["v1_jan"] and rec["aqua_tiles"] == exp_tiles:
                b["a_days"] += 1
                b["D_aqua"] += sum(x[0] for x in rec["aqua"].values())
                b["O_aqua"] += sum(x[1] for x in rec["aqua"].values())
            if rec["viirs_tiles"] == exp_tiles:
                b["v_days"] += 1
                b["D_viirs"] += sum(x[0] for x in rec["viirs"].values())
                b["O_viirs"] += sum(x[1] for x in rec["viirs"].values())

        elig_train: list[dict[str, int]] = []
        yearly_det: dict[int, dict[str, int]] = {y: {"D_aqua": 0, "D_viirs": 0, "elig_months": 0} for y in builder.TRAINING_YEARS}
        for yr in builder.TRAINING_YEARS:
            for mo in range(1, 13):
                b = by_ym[(yr, mo)]
                dim = calendar.monthrange(yr, mo)[1]
                if b["a_days"] == dim and b["v_days"] == dim and b["O_aqua"] > 0 and b["O_viirs"] > 0:
                    row_m = {"year": yr, "month": mo, **b}
                    elig_train.append(row_m)
                    yearly_det[yr]["D_aqua"] += b["D_aqua"]
                    yearly_det[yr]["D_viirs"] += b["D_viirs"]
                    yearly_det[yr]["elig_months"] += 1

        tot_da = sum(r["D_aqua"] for r in elig_train)
        tot_dv = sum(r["D_viirs"] for r in elig_train)
        failed_folds = [
            y
            for y in builder.TRAINING_YEARS
            if builder._pooled_factor([r for r in elig_train if r["year"] != y]) is None
        ]

        if len(elig_train) < 12:
            cause = "insufficient_training_months"
        elif tot_da == 0 and tot_dv == 0:
            cause = "no_detections_either_sensor"
        elif tot_da == 0 or tot_dv == 0:
            cause = "single_sensor_detections_only"
        elif failed_folds:
            cause = "loyo_fold_zero_detection"
        else:
            cause = "other_residual_fit_gate"

        counts_by_cause[cause] += 1
        diagnostics.append({
            "city_id": cid,
            "name": city["name"],
            "country": city["country"],
            "cause": cause,
            "n_training_months_eligible": len(elig_train),
            "total_D_aqua": tot_da,
            "total_D_viirs": tot_dv,
            "yearly_detections": yearly_det,
            "failed_loyo_holdout_years": failed_folds,
        })

    return {
        "open_ckpt_dir": str(open_ckpt_dir),
        "n_raw_only_boxes": len(diagnostics),
        "counts_by_cause": dict(counts_by_cause),
        "cities": diagnostics,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_insp = sub.add_parser("inspect", help="Audit existing Drive tile checkpoints (read-only)")
    p_insp.add_argument("--ckpt-dir", type=Path, required=True)

    p_exp = sub.add_parser("export-open", help="Copy checkpoints to open-only dir with 2020-2021 stripped")
    p_exp.add_argument("--src", type=Path, required=True)
    p_exp.add_argument("--dst", type=Path, required=True)

    p_diag = sub.add_parser("diagnose-raw-only", help="Explain exact 2016-2018 LOYO fold failure per raw-only box")
    p_diag.add_argument("--ckpt-dir", type=Path, required=True)

    args = parser.parse_args()
    if args.cmd == "inspect":
        out = inspect_checkpoints(args.ckpt_dir)
    elif args.cmd == "export-open":
        out = export_open_only_checkpoints(args.src, args.dst)
    else:
        out = diagnose_raw_only_folds(args.ckpt_dir)
    print(json.dumps(out, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
