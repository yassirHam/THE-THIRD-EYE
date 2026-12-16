"""Compare paired open-benchmark decisions and rates at published settings."""

import json
import math
from calendar import monthrange
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
OPEN = "open_applicability_2022_2025"
AI = "residual_ai"
ABLATION = "residual_ai_ablation"
SINGLE_FACTOR = "stage_a_point"
METHODS = (AI, "raw_handover", SINGLE_FACTOR, "seasonal_ratio", ABLATION)
LABELS = {-1: "decrease", 0: "within_margin", 1: "increase", None: "insufficient_evidence"}
ROUNDING = 1.5e-6 + 1e-12


def _direction(row, case_id):
    value = row["direction"]
    if value is not None and (type(value) is not int or value not in (-1, 0, 1)):
        raise ValueError(f"Invalid direction for {case_id}")
    if row["label"] != LABELS[value]:
        raise ValueError(f"Invalid direction or label for {case_id}")
    return value


def _rate(value, case_id):
    if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
        raise ValueError(f"Invalid rate for {case_id}")
    return value


def _record(case):
    case_id = case["case_id"]
    ref = _direction(case["reference_aqua_to_aqua"], case_id)
    obs = case["observations"]
    baseline = _rate(obs["aqua_baseline_rate"], case_id)
    target = _rate(obs["aqua_target_rate"], case_id)
    tau = _rate(case["practical_margin_tau"], case_id)
    if tau <= 0:
        raise ValueError(f"Invalid practical margin for {case_id}")
    effect = case["reference_aqua_to_aqua"]["effect"]
    if (ref is None or not math.isfinite(effect)
            or abs(effect - (target - baseline)) > ROUNDING):
        raise ValueError(f"Invalid Aqua reference for {case_id}")
    change = abs(effect) - tau
    if ((change > ROUNDING and ref != (1 if effect > 0 else -1))
            or (change < -ROUNDING and ref != 0)):
        raise ValueError(f"Aqua reference inconsistent with the margin for {case_id}")

    predictions, errors = {}, {}
    for key in METHODS:
        pred = case["predictions"][key]
        value = _direction(pred, case_id)
        if type(pred["is_abstention"]) is not bool or pred["is_abstention"] != (value is None):
            raise ValueError(f"Inconsistent abstention for {case_id} ({key})")
        # The ablated model removes the residual and uses the single-factor rate.
        # The bundle only exports the ablation's direction and baseline-relative effect.
        rate = _rate(case["predictions"][SINGLE_FACTOR if key == ABLATION else key]["target_rate"], case_id)
        effect = pred["effect"]
        if not math.isfinite(effect) or abs(effect - (rate - baseline)) > ROUNDING:
            raise ValueError(f"Inconsistent prediction effect for {case_id} ({key})")
        predictions[key] = value
        errors[key] = abs(rate - target)
    return case_id, ref, predictions, errors


def _pair(rows, method):
    additional_correct, lost_correct, reversals, unsupported = [], [], [], []
    pairs = []
    for cid, ref, predictions, _ in rows:
        candidate, baseline = predictions[AI], predictions[method]
        pairs.append({
            "case_id": cid, "aqua_direction": ref, "ai_direction": candidate, "comparison_direction": baseline,
        })
        ai_correct = ref != 0 and candidate == ref
        comparison_correct = ref != 0 and baseline == ref
        if ai_correct and not comparison_correct:
            additional_correct.append(cid)
        if comparison_correct and not ai_correct:
            lost_correct.append(cid)
        if ref and baseline == -ref:
            reversals.append(cid)
        if ref == 0 and baseline in (-1, 1):
            unsupported.append(cid)

    return {
        "matching_direction_on_ai_issued": sum(
            pair["ai_direction"] in (-1, 1) and pair["ai_direction"] == pair["comparison_direction"]
            for pair in pairs
        ),
        "additional_correct_ai_case_ids": additional_correct,
        "lost_correct_ai_case_ids": lost_correct,
        "comparison_reversal_case_ids": reversals,
        "comparison_unsupported_case_ids": unsupported,
        "cases": pairs,
    }


def _metrics(rows):
    if not rows:
        raise ValueError("Cannot compute paired MAE without cases")
    return {key: round(mean(errors[key] for *_, errors in rows), 8) for key in METHODS}


def analyze(bundle):
    rows = []
    seen = set()
    for case in bundle["cases"]:
        if case["split"] != OPEN or not case["paired_comparison_eligible"]:
            continue
        case_id, region, year, month = (case[key] for key in ("case_id", "region_id", "year", "month"))
        if (case_id in seen or region not in {"GAUL-3218", "GAUL-826"}
                or year not in range(2022, 2026) or month not in range(1, 13)
                or case_id != f"{region}:{year:04d}-{month:02d}"):
            raise ValueError(f"Invalid or duplicate open region-month {case_id}")
        coverage = case["coverage_check"]
        days = monthrange(year, month)[1]
        if any(coverage[field] != days for field in
               ("days_in_period", "aqua_days_with_file", "viirs_days_with_file")):
            raise ValueError(f"Incomplete observation dates for {case_id}")
        if any(coverage[field] != 1 for field in
               ("aqua_processed_coverage", "viirs_processed_coverage")):
            raise ValueError(f"Incomplete footprint coverage for {case_id}")
        seen.add(case_id)
        rows.append(_record(case))
    if len(rows) != 72:
        raise ValueError(f"Expected 72 eligible open region-months, found {len(rows)}")
    if sum(ref != 0 for _, ref, *_ in rows) != 48:
        raise ValueError("Expected 48 decisive Aqua reference months")

    rows.sort()
    issued = [row for row in rows if row[2][AI] in (-1, 1)]
    counts = {
        key: {
            "issued": sum(pred[key] in (-1, 1) for _, _, pred, _ in rows),
            "correct": sum(ref != 0 and pred[key] == ref for _, ref, pred, _ in rows),
            "reversals": sum(ref != 0 and pred[key] == -ref for _, ref, pred, _ in rows),
            "unsupported": sum(ref == 0 and pred[key] in (-1, 1) for _, ref, pred, _ in rows),
        }
        for key in METHODS
    }
    return {
        "eligible": len(rows),
        "ai_issued": len(issued),
        "directional_counts": counts,
        "mae_all_months": _metrics(rows),
        "mae_on_ai_issued_months": _metrics(issued),
        "pairs": {key: _pair(rows, key) for key in METHODS if key != AI},
    }


def report():
    return analyze(json.loads(SOURCE.read_text(encoding="utf-8")))


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
