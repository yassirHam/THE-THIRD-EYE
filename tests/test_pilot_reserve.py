import copy
import json
from collections import Counter

import pytest

from benchmark.build_pilot_reserve import (OPEN_SPLIT, REGISTERED, REPLAYS, SOURCE,
                                           _slot, build_reserve, excluded_ids)


@pytest.fixture
def inputs():
    return tuple(json.loads(path.read_text(encoding="utf-8")) for path in (SOURCE, REPLAYS, REGISTERED))


def test_reserve_balances_slots_and_regions_and_excludes_known_exposure(inputs):
    benchmark, replays, registered = inputs
    result = build_reserve(*inputs)
    assert set(result) == {"seed", "set_1", "set_2"}
    assert len(set(result["set_1"] + result["set_2"])) == 8
    by_id = {c["case_id"]: c for c in benchmark["cases"]}
    excluded = excluded_ids(benchmark, replays, registered)
    for i, clear in enumerate(("clear_increase", "clear_decrease"), 1):
        ids = result[f"set_{i}"]
        assert not excluded.intersection(ids)
        cases = [by_id[case_id] for case_id in ids]
        assert all(case["split"] == OPEN_SPLIT and 2022 <= case["year"] <= 2025 for case in cases)
        assert Counter(case["region_id"] for case in cases) == {"GAUL-3218": 2, "GAUL-826": 2}
        assert {_slot(case) for case in cases} == {
            "missing_viirs_days", "within_aqua_margin", "smaller_decisive_change", clear
        }


def test_order_independent_and_ignores_residual_predictions(inputs):
    benchmark, replays, registered = inputs
    baseline = build_reserve(*inputs)
    edited = copy.deepcopy(benchmark)
    edited["cases"].reverse()
    for case in edited["cases"]:
        case["predictions"].pop("residual_ai", None)
    assert build_reserve(edited, replays, registered) == baseline


def test_missing_slot_fails_without_repeating_or_filling_with_other_types(inputs):
    benchmark, replays, registered = inputs
    benchmark["cases"] = [c for c in benchmark["cases"] if c["paired_comparison_eligible"]]
    with pytest.raises(ValueError, match="Too few eligible reserve cases for missing_viirs_days"):
        build_reserve(benchmark, replays, registered)


def test_excludes_cases_exposed_by_live_results_filter(inputs):
    benchmark, replays, registered = inputs
    indexed_failures = {case_id for ids in benchmark["failure_case_ids"].values() for case_id in ids}
    dynamic_stage_a_examples = {
        c["case_id"] for c in benchmark["cases"]
        if c["split"] == OPEN_SPLIT and c["paired_comparison_eligible"]
        and c["flags"]["stage_a_wrong_direction"] and c["case_id"] not in indexed_failures
    }
    assert dynamic_stage_a_examples
    assert dynamic_stage_a_examples <= excluded_ids(benchmark, replays, registered)
