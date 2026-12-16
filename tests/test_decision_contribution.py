import json

import pytest

from benchmark.decision_contribution import ABLATION, AI, OPEN, SINGLE_FACTOR, SOURCE, analyze


@pytest.fixture
def source():
    return json.loads(SOURCE.read_text(encoding="utf-8"))


def test_published_directional_overlap_and_rate_accuracy(source):
    result = analyze(source)
    assert (result["eligible"], result["ai_issued"]) == (72, 38)
    assert result["directional_counts"][AI] == {
        "issued": 38, "correct": 38, "reversals": 0, "unsupported": 0,
    }
    assert result["mae_all_months"][AI] < result["mae_all_months"][SINGLE_FACTOR]
    assert result["mae_on_ai_issued_months"][AI] > result["mae_on_ai_issued_months"][SINGLE_FACTOR]
    pairs = result["pairs"]
    assert pairs["raw_handover"]["matching_direction_on_ai_issued"] == 37
    assert pairs[SINGLE_FACTOR]["matching_direction_on_ai_issued"] == 38
    assert pairs["seasonal_ratio"]["matching_direction_on_ai_issued"] == 38
    assert pairs[SINGLE_FACTOR]["comparison_reversal_case_ids"] == ["GAUL-826:2022-11"]
    assert len(pairs[SINGLE_FACTOR]["lost_correct_ai_case_ids"]) == 4
    assert pairs[SINGLE_FACTOR]["additional_correct_ai_case_ids"] == []
    assert pairs[ABLATION]["additional_correct_ai_case_ids"] == ["GAUL-3218:2022-06", "GAUL-826:2023-12"]
    assert pairs[ABLATION]["lost_correct_ai_case_ids"] == []
    for pair in pairs.values():
        assert len(pair["cases"]) == 72


def test_paired_disagreements_reconcile_total_correct_counts(source):
    result = analyze(source)
    counts = result["directional_counts"]
    for method, pair in result["pairs"].items():
        assert counts[AI]["correct"] - counts[method]["correct"] == (
            len(pair["additional_correct_ai_case_ids"]) - len(pair["lost_correct_ai_case_ids"])
        )
        assert counts[method]["reversals"] == len(pair["comparison_reversal_case_ids"])
        assert counts[method]["unsupported"] == len(pair["comparison_unsupported_case_ids"])


@pytest.mark.parametrize("change,message", [
    ("duplicate", "duplicate open region-month"),
    ("incomplete", "Expected 72"),
    ("sealed_year_in_open_split", "Invalid or duplicate"),
    ("bad_direction", "Invalid direction"),
    ("bad_abstention", "Inconsistent abstention"),
    ("bad_ablation_effect", "Inconsistent prediction effect"),
    ("bad_coverage", "Incomplete observation dates"),
])
def test_invalid_open_rows_fail(source, change, message):
    case = next(c for c in source["cases"] if c["split"] == OPEN and c["paired_comparison_eligible"])
    if change == "duplicate":
        source["cases"].append(case)
    elif change == "incomplete":
        case["paired_comparison_eligible"] = False
    elif change == "sealed_year_in_open_split":
        case["year"] = 2020
    elif change == "bad_direction":
        case["predictions"][AI]["direction"] = True
    elif change == "bad_abstention":
        prediction = case["predictions"][AI]
        prediction["is_abstention"] = not prediction["is_abstention"]
    elif change == "bad_ablation_effect":
        case["predictions"][ABLATION]["effect"] += 0.1
    elif change == "bad_coverage":
        case["coverage_check"]["viirs_days_with_file"] -= 1
    with pytest.raises(ValueError, match=message):
        analyze(source)


def test_ignores_development_predictions(source):
    before = analyze(source)
    for case in source["cases"]:
        if case["split"] != OPEN:
            del case["predictions"]
    assert analyze(source) == before
