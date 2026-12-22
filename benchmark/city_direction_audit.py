"""Retrospective city-box availability and local direction audit. No artifact writes."""

import argparse
import calendar
import json
import math
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from statistics import mean

from artifact_pipeline import build_global_cities_layer as builder

SOURCE = builder.DEFAULT_PUBLIC_OUT / "global_cities_summary.json"
MAE = {"raw_handover": "raw_mae", "stage_a_point": "stage_a_mae",
       "seasonal_ratio": "seasonal_mae", "residual_ai": "residual_ai_mae"}
RATES = {"raw_handover": "r_viirs", "stage_a_point": "r_stage_a", "residual_ai": "r_ai"}
MONTHS = {f"{y}-{m:02}" for y in builder.APPLICABILITY_YEARS for m in range(1, 13)}
TAU = 0.01
HALF_UNIT = 0.000005  # builder._build_city_record exports rates to five decimals


def _unique(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("Duplicate JSON key in checkpoint")
        obj[key] = value
    return obj


def _load_tile(path):
    data = json.loads(path.read_text(encoding="utf8"), object_pairs_hook=_unique)
    if not isinstance(data, dict):
        raise ValueError("Invalid checkpoint")
    if "checkpoint_schema_version" not in data:
        return 1, data
    version = data["checkpoint_schema_version"]
    if (type(version) is not int or version not in (1, 2)
            or data.get("tile_tag") != path.stem or not isinstance(data.get("cities"), dict)):
        raise ValueError(f"Invalid checkpoint metadata for {path.stem}")
    if version == 1 and data.get("aqua_dates_deduplicated") is False:
        return 1, data["cities"]
    if (version != 2 or data.get("aqua_dates_deduplicated") is not True
            or data.get("viirs_dates_deduplicated") is not True):
        raise ValueError(f"Invalid deduplication flags for {path.stem}")
    return 2, data["cities"]


def _counts(row, sensor, limit):
    present = row.get(sensor + "_present", 0)
    if type(present) is not int or present not in (0, 1):
        raise ValueError("Invalid sensor flag")
    if not present:
        return None
    d, o = row.get("D_" + sensor), row.get("O_" + sensor)
    if type(d) is not int or type(o) is not int or not 0 <= d <= o <= limit:
        raise ValueError(f"Invalid {sensor} tile counts")
    return d, o


def _local_record(meta, tiles):
    cid = meta["city_id"]
    req = builder.city_sinu_tile_counts(meta["bbox"])
    if set(req) != set(meta["tiles"]) or sum(req.values()) != meta["n_fp"]:
        raise ValueError(f"Tile footprint mismatch for {cid}")
    daily = defaultdict(lambda: {"aqua_tiles": set(), "viirs_tiles": set(),
                                 "aqua_by_tile": {}, "viirs_by_tile": {}, "common_by_tile": {}})
    versions = {}
    for tag, limit in req.items():
        version, cities = tiles[tag]
        versions[tag] = version
        for iso, row in cities[cid].items():
            day = date.fromisoformat(iso)
            if not isinstance(row, dict):
                raise ValueError("Expected per-date counts")
            record = daily[iso]
            for sensor in ("aqua", "viirs"):
                if sensor == "aqua" and version == 1 and builder.is_myd14a1_year_boundary_overlap(day.year, iso[5:]):
                    record["aqua_v1_overlap_withheld"] = True
                    continue
                counts = _counts(row, sensor, limit)
                if counts is not None:
                    record[sensor + "_tiles"].add(tag)
                    record[sensor + "_by_tile"][tag] = counts

    rebuilt = builder._build_city_record(cid, meta, req, daily, versions)
    # Aqua reference support is independent of VIIRS training eligibility.
    monthly = defaultdict(list)
    for iso, record in daily.items():
        day = date.fromisoformat(iso)
        if day.year in builder.TRAINING_YEARS and record["aqua_tiles"] == req.keys():
            monthly[day.year, day.month].append(tuple(map(sum, zip(*record["aqua_by_tile"].values()))))
    baselines = {}
    for m in range(1, 13):
        support = []
        for y in builder.TRAINING_YEARS:
            rows = monthly[y, m]
            if len(rows) == calendar.monthrange(y, m)[1] and sum(o for _, o in rows):
                support.extend(rows)
            else:
                break
        else:
            d = sum(d for d, _ in support)
            o = sum(o for _, o in support)
            baselines[m] = {"D": d, "O": o, "rate": 1000 * d / o}
    return rebuilt, baselines


def _metrics(pairs):
    n = len(pairs)
    issued = sum(p != 0 for r, p in pairs)
    correct = sum(p == r and p != 0 for r, p in pairs)
    opposite = sum(p == -r and p != 0 for r, p in pairs)
    unsupported = sum(p != 0 and r == 0 for r, p in pairs)
    return {
        "n": n, "issued": issued, "correct_issued": correct, "false_issued": opposite + unsupported,
        "opposite_reversals": opposite, "unsupported_directional_claims": unsupported,
        "within_margin": n - issued, "missed_changes": sum(p == 0 and r != 0 for r, p in pairs),
        "reference_changes": sum(r != 0 for r, p in pairs),
        "issued_fraction": issued / n if n else None,
        "accuracy_issued": correct / issued if issued else None,
        "three_class_accuracy": sum(p == r for r, p in pairs) / n if n else None,
        "uncertainty_withheld": None,
    }


def _direction(monthly, baselines, calibrated):
    methods = RATES if calibrated else {"raw_handover": "r_viirs"}
    results = []
    excluded = {}
    for row in monthly:
        ym = row["ym"]
        if not row["elig"]:
            excluded[ym] = "unpaired"
            continue
        base = baselines.get(int(ym[-2:]))
        if base is None:
            excluded[ym] = "incomplete_aqua_baseline"
            continue
        labels = {}
        for name, field in {"reference": "r_aqua", **methods}.items():
            rate = row[field]
            if type(rate) not in (int, float) or not math.isfinite(rate) or rate < 0:
                raise ValueError(f"Invalid eligible {field} for {ym}")
            effect = rate - base["rate"]
            if abs(abs(effect) - TAU) <= HALF_UNIT + 1e-12:
                excluded[ym] = "rounding_ambiguous"
                break
            labels[name] = 1 if effect > TAU else -1 if effect < -TAU else 0
        else:
            results.append({"ym": ym, **labels})
    return results, excluded


def _summarize(rows):
    if not rows:
        return None
    return {m: _metrics([(r["reference"], r[m]) for r in rows]) for m in RATES if m in rows[0]}


def _city(c, reason, baselines=None):
    data = c["eval_2022_2025"]
    monthly = c["monthly_2022_2025"]
    calibrated = c["status"] == "calibrated_local"
    n = sum(r["elig"] for r in monthly)
    if (c["status"] not in ("calibrated_local", "raw_only") or len(monthly) != len(MONTHS)
            or {r["ym"] for r in monthly} != MONTHS or any(type(r["elig"]) is not bool for r in monthly)
            or n != data["n_paired_eligible"] or data["n_partial_withheld"] != len(monthly) - n
            or data["n_months_total"] != len(monthly)):
        raise ValueError("Unexpected city coverage or status")
    rates = {k: data[field] for k, field in MAE.items()}
    for method, value in rates.items():
        expected = n > 0 and (calibrated or method == "raw_handover")
        if ((value is not None) != expected
                or value is not None and (type(value) not in (float, int) or not math.isfinite(value) or value < 0)):
            raise ValueError("Invalid published MAE")
    rows, excluded = [], {}
    if baselines is not None:
        rows, excluded = _direction(monthly, baselines, calibrated)
        if not rows:
            reason = "no_paired_months" if not n else "no_supported_baseline_or_unambiguous_month"
    return {**{k: c[k] for k in ("city_id", "name", "country", "status", "raw_only_reason",
                                 "checkpoint_schema_version")},
            "n_paired_eligible": n, "n_unpaired_withheld": len(monthly) - n, "rate_mae": rates,
            "n_direction_scored": len(rows), "direction_reason": reason,
            "n_training_months": c["calibration"]["n_training_months"] if calibrated else None,
            "direction": _summarize(rows), "baselines": baselines,
            "scored_months": rows, "excluded_months": excluded}

def _audit(cohort, ckpt_dir=None):
    if not cohort or len({c["city_id"] for c in cohort}) != len(cohort):
        raise ValueError("Expected a unique city inventory")
    tiles = {}
    if ckpt_dir is not None:
        if not Path(ckpt_dir).is_dir():
            raise ValueError("Expected a directory of open tile checkpoints")
        for tag in sorted({tag for c in cohort for tag in c["tiles"]}):
            path = Path(ckpt_dir) / f"{tag}.json"
            if path.is_file():
                tiles[tag] = _load_tile(path)
                for dates in tiles[tag][1].values():
                    if not isinstance(dates, dict) or any(
                        date.fromisoformat(k).year not in builder.OPEN_YEARS or date.fromisoformat(k).isoformat() != k
                        for k in dates
                    ):
                        raise ValueError("Expected canonical open dates only")
    cities = []
    for c in cohort:
        if ckpt_dir is None:
            cities.append(_city(c, "published_summary_lacks_local_monthly_aqua_baselines"))
        elif any(t not in tiles or c["city_id"] not in tiles[t][1] for t in c["tiles"]):
            cities.append({**{k: c[k] for k in ("city_id", "name", "country")},
                           "status": "unavailable", "n_paired_eligible": None, "rate_mae": None,
                           "n_direction_scored": 0, "direction": None,
                           "direction_reason": "missing_city_tiles"})
        else:
            record, baselines = _local_record(c, tiles)
            cities.append(_city(record, None, baselines))

    summary = summarize_cities(cities)
    return {"scope": "retrospective_city_boxes", "tau": TAU,
            "source": "published_summary" if ckpt_dir is None else "local_open_checkpoints",
            "summary": summary, "cities": cities}


def summarize_cities(cities):
    available = [c for c in cities if c["status"] != "unavailable"]
    calibrated = [c for c in available if c["status"] == "calibrated_local"]
    rates = [c for c in calibrated if c["n_paired_eligible"]]
    matched = [r for c in calibrated for r in c["scored_months"]]
    raw_rates = [c["rate_mae"]["raw_handover"] for c in available
                 if c["status"] == "raw_only" and c["n_paired_eligible"]]
    raw_only = [r for c in available if c["status"] == "raw_only" for r in c["scored_months"]]
    summary = {
        "n_cities": len(cities), "n_calibrated": len(calibrated), "n_raw_only": len(available) - len(calibrated),
        "n_unavailable": len(cities) - len(available),
        "n_paired_eligible": sum(c["n_paired_eligible"] for c in available),
        "n_unpaired_withheld": sum(c["n_unpaired_withheld"] for c in available),
        "n_calibrated_rate_boxes": len(rates),
        "n_calibrated_rate_months": sum(c["n_paired_eligible"] for c in rates),
        "rate_mae": {m: mean(c["rate_mae"][m] for c in rates) if rates else None for m in MAE},
        "raw_only_mae": mean(raw_rates) if raw_rates else None,
        "n_direction_scored": len(matched) + len(raw_only), "n_matched_direction": len(matched),
        "direction": _summarize(matched), "raw_only_direction": _summarize(raw_only),
        "direction_exclusions": dict(Counter(reason for c in available for reason in c["excluded_months"].values())),
        "n_boxes_with_matched_directions": sum(bool(c["scored_months"]) for c in calibrated),
        "uncertainty_gate": "unavailable_no_validated_city_direction_gate",
    }
    return summary


def run_audit(ckpt_dir=None):
    data = json.loads(SOURCE.read_text(encoding="utf8"))
    cohort = data["cities"]
    if len(cohort) != 62 or data["progress"]["n_cities_total"] != len(cohort):
        raise ValueError("Expected the published 62-box inventory")
    return _audit(cohort, ckpt_dir)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ckpt-dir", type=Path, help="Open-only hXXvYY.json tile files")
    print(json.dumps(run_audit(parser.parse_args().ckpt_dir), indent=2, allow_nan=False))

