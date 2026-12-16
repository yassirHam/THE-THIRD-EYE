"""Build two balanced offline reserve sets from public benchmark cases."""

import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
REPLAYS = ROOT / "benchmark/equal_budget_repair_results.json"
REGISTERED = ROOT / "benchmark/pilot_sets.json"
DEFAULT_SEED = "pilot-reserve-v1"
OPEN_SPLIT = "open_applicability_2022_2025"
REGIONS = {"GAUL-3218", "GAUL-826"}
# Briefing case and fixed choices in Pilot.tsx, GuidedFireCases.tsx and Mission.tsx.
DIRECT_EXPOSURE = {"GAUL-3218:2024-08", "GAUL-3218:2025-06", "GAUL-3218:2025-09",
                   "GAUL-3218:2024-07", "GAUL-826:2022-09", "GAUL-826:2022-11"}


def excluded_ids(benchmark, replays, registered):
    excluded = set(DIRECT_EXPOSURE)
    for config in (benchmark["pilot_study"], registered):
        for set_id in ("set_1", "set_2"):
            excluded.update(case["case_id"] for case in config[set_id])
    excluded.update(case["case_id"] for case in replays["replay_examples_2024_2025"])
    excluded.update(benchmark[key] for key in (
        "featured_demo_case_id", "featured_incomplete_case_id", "featured_failure_case_id"
    ))
    # Mission lists indexed failures and renders a separate flag-based table.
    for case_ids in benchmark["failure_case_ids"].values():
        excluded.update(case_ids)
    table_flags = ("raw_wrong_direction", "stage_a_wrong_direction",
                   "ai_wrong_direction", "simple_correction_beat_ai")
    excluded.update(case["case_id"] for case in benchmark["cases"]
                    if case["split"] == OPEN_SPLIT and case["paired_comparison_eligible"]
                    and any(case["flags"][flag] for flag in table_flags))
    return excluded


def _slot(case):
    if not case["paired_comparison_eligible"]:
        coverage = case["coverage_check"]
        month_days = coverage["days_in_period"]
        if (coverage["aqua_days_with_file"] == month_days
                and coverage["aqua_processed_coverage"] == 1.0
                and 0 < coverage["viirs_days_with_file"] < month_days):
            return "missing_viirs_days"
        return None

    reference = case["reference_aqua_to_aqua"]
    direction = reference["label"]
    if direction == "within_margin":
        return "within_aqua_margin"
    if direction not in ("increase", "decrease"):
        return None
    predictions = case["predictions"]
    if any(predictions[m]["label"] != direction for m in ("raw_handover", "stage_a_point")):
        return None
    if abs(reference["effect"]) < 3 * case["practical_margin_tau"]:
        return "smaller_decisive_change"
    return f"clear_{direction}"


def _shuffle_key(seed, purpose, case_id):
    return hashlib.sha256(json.dumps([seed, purpose, case_id]).encode("utf-8")).digest(), case_id


def build_reserve(benchmark, replays, registered, seed=DEFAULT_SEED):
    excluded = excluded_ids(benchmark, replays, registered)
    open_cases = [case for case in benchmark["cases"] if case["split"] == OPEN_SPLIT
                  and 2022 <= case["year"] <= 2025 and case["region_id"] in REGIONS]
    if len({case["case_id"] for case in open_cases}) != len(open_cases):
        raise ValueError("Duplicate open benchmark case ID")
    slots = ("missing_viirs_days", "within_aqua_margin", "smaller_decisive_change",
             "clear_increase", "missing_viirs_days", "within_aqua_margin",
             "smaller_decisive_change", "clear_decrease")
    pools = {slot: [] for slot in slots}
    for case in open_cases:
        if case["case_id"] in excluded:
            continue
        slot = _slot(case)
        if slot in pools:
            pools[slot].append(case)
    for slot, cases in pools.items():
        cases.sort(key=lambda case: _shuffle_key(seed, slot, case["case_id"]))
        if len(cases) < slots.count(slot):
            raise ValueError(f"Too few eligible reserve cases for {slot}")

    def choose(chosen, used):
        if len(chosen) == len(slots):
            return chosen
        start = len(chosen) // 4 * 4
        for case in pools[slots[len(chosen)]]:
            case_id = case["case_id"]
            region = case["region_id"]
            if case_id in used or sum(c["region_id"] == region for c in chosen[start:]) == 2:
                continue
            result = choose(chosen + [case], used | {case_id})
            if result is not None:
                return result
        return None

    chosen = choose([], set())
    if chosen is None:
        raise ValueError("Cannot construct two sets with two cases from each region")
    result = {"seed": seed}
    for i in range(2):
        set_id = f"set_{i + 1}"
        ids = [case["case_id"] for case in chosen[i * 4:(i + 1) * 4]]
        result[set_id] = sorted(ids, key=lambda case_id: _shuffle_key(seed, set_id, case_id))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", default=DEFAULT_SEED, help="Recorded seed for case selection and order")
    args = parser.parse_args()
    inputs = [json.loads(path.read_text(encoding="utf-8")) for path in (SOURCE, REPLAYS, REGISTERED)]
    try:
        result = build_reserve(*inputs, seed=args.seed)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
