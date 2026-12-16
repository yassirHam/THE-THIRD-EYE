"""Compare frozen archive choices with exact random and uniform tie-breaking expectations."""

import argparse
import json
import math
import sys
from calendar import monthrange
from datetime import date, datetime
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from science.methods import masked_repair_benchmark as frozen

HERE = ROOT / "benchmark"
FOOTPRINT = {"GAUL-3218": 473731, "GAUL-826": 1101703}
SELECTORS = ("highest_activity_neighbor", "uncertainty_aware_spread", "ai_evidence_selector")


def load(name):
    return json.loads((HERE / name).read_text(encoding="utf-8"))


def eligible():
    rows = [c for c in load("cases_open_dev_applicability.json")
            if c["split"] == "open_applicability_2022_2025" and c["paired_comparison_eligible"]]
    cases = {c["case_id"]: c for c in rows}
    if len(rows) != 72 or len(cases) != 72:
        raise ValueError("Expected 72 distinct open months")
    for cid, c in cases.items():
        if (c["year"] not in range(2022, 2026) or c["region_id"] not in FOOTPRINT or
                cid != f"{c['region_id']}:{c['year']}-{c['month']:02d}"):
            raise ValueError(f"Invalid open case {cid}")
    return cases


def read_open(path, cases):
    """Read only open VIIRS counts. Aqua targets come from published monthly references."""
    import pyarrow as pa
    import pyarrow.parquet as pq

    dtype = pq.read_schema(path).field("date").type
    if pa.types.is_timestamp(dtype) and dtype.tz is None:
        boundary = datetime
    elif pa.types.is_date(dtype):
        boundary = date
    else:
        raise ValueError("Expected daily dates or timezone-free timestamps")
    table = pq.read_table(path, columns=["ADM1_CODE", "date", "D_viirs", "O_viirs"],
                          filters=[("date", ">=", boundary(2022, 1, 1)),
                                   ("date", "<", boundary(2026, 1, 1))])
    data = {cid: {} for cid in cases}
    for row in table.to_pylist():
        dt = row["date"]
        cid = f"GAUL-{int(row['ADM1_CODE'])}:{dt:%Y-%m}"
        if cid not in data:
            continue
        d, o = row["D_viirs"], row["O_viirs"]
        if dt.day in data[cid] or any(v is None or not math.isfinite(v) or int(v) != v for v in (d, o)):
            raise ValueError(f"Duplicate date or invalid count on {cid}-{dt.day}")
        if not 0 <= d <= o <= FOOTPRINT[cases[cid]["region_id"]]:
            raise ValueError(f"Inconsistent daily counts for {cid}")
        data[cid][dt.day] = (int(d), int(o))
    for cid, c in cases.items():
        days = data[cid]
        if set(days) != set(range(1, monthrange(c["year"], c["month"])[1] + 1)):
            raise ValueError(f"Incomplete daily archive for {cid}")
        if tuple(map(sum, zip(*days.values()))) != (c["viirs_d"], c["viirs_o"]):
            raise ValueError(f"Monthly totals differ for {cid}")
    return data


def choices(scores):
    """Give equal weight only to exact full-precision maxima."""
    if not scores or not all(map(math.isfinite, scores)):
        raise ValueError("Invalid block score")
    peak = max(scores)
    return [i for i, value in enumerate(scores) if value == peak]


def trial(c, counts, mask, spec, factors):
    blocks = mask["blocks"]
    hidden = {day for block in blocks for day in block}
    # The frozen selector uses only VIIRS fields. No target Aqua counts enter its inputs.
    visible = {day: frozen.DailyRow(day, d, o, 0, 0)
               for day, (d, o) in counts.items() if day not in hidden}
    fp = FOOTPRINT[c["region_id"]]
    baseline = frozen._rate(c["aqua_d_baseline"], c["aqua_o_baseline"])
    tau = c["practical_margin_tau"]
    maxima = {
        method: choices(frozen._score_blocks_pre_reveal(
            method, blocks=blocks, visible_by_day=visible, n_fp=fp, month=c["month"],
            aqua_base=baseline, tau=tau, stage_a_variants=factors, model_spec=spec))
        for method in SELECTORS
    }
    target = frozen._rate(c["aqua_d_target"], c["aqua_o_target"])
    ref = frozen._ref_dir(target, baseline, tau)

    def outcome(extra):
        d, o = map(sum, zip(*(counts[day] for day in (*visible, *extra))))
        if not o:
            raise ValueError(f"No usable observations for {c['case_id']}")
        pred = frozen._predict_month_verdict(
            d, o, len(visible) + len(extra), fp, c["season_phase"], baseline, tau, spec)
        direction = pred["pred_dir"]
        return (int(frozen._is_correct_decisive(direction, ref)),
                int(frozen._is_unsupported_or_wrong(direction, ref)),
                abs(pred["pred_rate"] - target))

    return {"case": c["case_id"], "mask": mask["mask_id"], "maxima": maxima,
            "before": outcome(()), "after": [outcome(block) for block in blocks]}


def summarize(trials):
    def metrics(rows):
        correct, wrong, errors = zip(*rows)
        return {"correct": round(sum(correct), 6), "wrong": round(sum(wrong), 6),
                "mae": round(mean(errors), 6),
                "net_gain": round(sum(correct) - sum(wrong) - start, 6)}

    def expected(t, indices):
        return tuple(mean(values) for values in zip(*(t["after"][i] for i in indices)))

    start = sum(t["before"][0] - t["before"][1] for t in trials)
    result = {"trials": len(trials), "before": metrics(t["before"] for t in trials),
              "uniform_random": metrics(expected(t, range(len(t["after"]))) for t in trials)}
    for method in SELECTORS:
        result[method] = {
            "ties": sum(len(t["maxima"][method]) > 1 for t in trials),
            "earliest": metrics(t["after"][t["maxima"][method][0]] for t in trials),
            "uniform_ties": metrics(expected(t, t["maxima"][method]) for t in trials),
        }
    return result


def compare(trials):
    expected = {(cid, m["mask_id"]) for cid in eligible() for m in frozen.MASK_PATTERNS}
    if len(trials) != len(expected) or {(t["case"], t["mask"]) for t in trials} != expected:
        raise ValueError("Expected every open case and mask exactly once")
    pooled = summarize(trials)
    published = load("equal_budget_repair_results.json")["pooled_2022_2025"]["selectors"]
    for method in SELECTORS:
        row = published[method]
        if pooled[method]["earliest"] != {
            "correct": row["correct_decisive_after"], "wrong": row["unsupported_or_wrong_after"],
            "mae": row["mae_after"], "net_gain": row["net_decision_gain"],
        }:
            raise ValueError(f"Frozen results failed to reproduce for {method}")
    return {"pooled": pooled, "by_mask": {
        m["mask_id"]: summarize([t for t in trials if t["mask"] == m["mask_id"]])
        for m in frozen.MASK_PATTERNS}}


def public_replay_check():
    """Recompute all exported counterfactuals without inferring scores from rounded values."""
    cases = eligible()
    models = load("residual_model.json")["by_region"]
    examples = load("equal_budget_repair_results.json")["replay_examples_2024_2025"]
    masks = {m["mask_id"]: m["blocks"] for m in frozen.MASK_PATTERNS}
    results = {}
    for example in examples:
        c = cases[example["case_id"]]
        rid = c["region_id"]
        baseline = frozen._rate(c["aqua_d_baseline"], c["aqua_o_baseline"])
        target = frozen._rate(c["aqua_d_target"], c["aqua_o_target"])
        before = example["before_masked"]
        days = c["days_in_period"] - 9
        blocks = example["candidate_blocks"]
        replay_id = example["replay_id"]
        if (replay_id in results or before["visible_days_count"] != days or
                tuple(tuple(b["days"]) for b in blocks) != masks[example["mask_id"]]):
            raise ValueError(f"Unexpected replay layout for {replay_id}")
        for field in ("d", "o"):
            total = before[f"viirs_{field}"] + sum(b[f"revealed_viirs_{field}"] for b in blocks)
            if total != c[f"viirs_{field}"]:
                raise ValueError(f"Replay counts do not reconstruct {replay_id}")

        def check(row, extra_d=0, extra_o=0, extra_days=0):
            pred = frozen._predict_month_verdict(
                before["viirs_d"] + extra_d, before["viirs_o"] + extra_o, days + extra_days,
                FOOTPRINT[rid], c["season_phase"], baseline, c["practical_margin_tau"], models[rid])
            error = abs(pred["pred_rate"] - target)
            if (frozen._dir_label(pred["pred_dir"]) != row["ai_verdict"] or
                    round(pred["pred_rate"], 6) != row["ai_pred_rate"] or
                    round(error, 6) != row["abs_error_vs_aqua"]):
                raise ValueError(f"Published prediction mismatch for {replay_id}")
            return int(frozen._is_correct_decisive(pred["pred_dir"], c["reference_direction"])), error

        check(before)
        outcomes = [check(b["after_reveal"], b["revealed_viirs_d"], b["revealed_viirs_o"], 3)
                    for b in blocks]
        results[replay_id] = {
            "reproduced_choices": len(outcomes),
            "correct_choices": sum(x[0] for x in outcomes),
            "uniform_random_expected_absolute_error": round(mean(x[1] for x in outcomes), 8),
        }
    if len(results) != 5:
        raise ValueError("Expected five published replays")
    return {"scope": "Selected public examples only", "replays": results}


def replay(path):
    cases = eligible()
    daily = read_open(path, cases)
    models = load("residual_model.json")["by_region"]
    factors = load("factor_registry.json")["by_region"]
    return [trial(c, daily[cid], mask, models[c["region_id"]], factors[c["region_id"]])
            for cid, c in cases.items() for mask in frozen.MASK_PATTERNS]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--daily-parquet", type=Path, help="Run the full open sensitivity analysis")
    args = parser.parse_args()
    result = compare(replay(args.daily_parquet)) if args.daily_parquet else public_replay_check()
    print(json.dumps(result, indent=2))
