import json

import pytest

from benchmark.adaptive_replay import FALLBACK, METHODS, SOURCE, choose, replay


@pytest.fixture
def cases():
    return json.loads(SOURCE.read_text(encoding="utf-8"))["cases"]


def test_frozen_open_replay(cases):
    result = replay(cases)
    assert result == replay(reversed(cases))
    assert result["all_years_including_fallback"]["months"] == 72
    assert result["all_years_including_fallback"]["mae"]["adaptive"] == 0.00936371
    adaptive_years = result["years_with_sufficient_history"]
    assert adaptive_years["months"] == 32
    assert adaptive_years["mae"]["adaptive"] == adaptive_years["mae"]["residual_ai"]
    for row in result["selections"]:
        assert all(year < row["year"] for year in row["prior_years"])
        assert row["fallback"] == (row["year"] < 2024)
        assert row["method"] == (FALLBACK if row["fallback"] else "residual_ai")


def test_current_and_later_targets_cannot_choose_current_estimator(cases):
    def selection(region, year):
        return next(row["method"] for row in replay(cases)["selections"]
                    if row["region"] == region and row["year"] == year)

    region = "GAUL-3218"
    for case in cases:
        if case["region_id"] == region and case["year"] >= 2024:
            case["observations"]["aqua_target_rate"] = case["predictions"]["raw_handover"]["target_rate"]
            for method in METHODS[1:]:
                case["predictions"][method]["target_rate"] = 100
    assert selection(region, 2024) == "residual_ai"
    assert selection(region, 2025) == "raw_handover"
    assert selection("GAUL-826", 2025) == "residual_ai"


def test_history_requirements_and_tie_policy():
    row = dict.fromkeys(METHODS, 1)
    assert choose([[row] * 12]) == (FALLBACK, True)
    assert choose([[row] * 5, [row] * 6]) == (FALLBACK, True)
    assert choose([[row] * 6, [row] * 6]) == ("raw_handover", False)


def test_reject_missing_duplicate_or_invalid_eligible_case(cases):
    with pytest.raises(ValueError, match="96 public open"):
        replay(cases[:-1])
    with pytest.raises(ValueError, match="Duplicate"):
        replay(cases + [cases[-1]])
    case = next(c for c in cases if c["year"] == 2024 and c["paired_comparison_eligible"])
    case["predictions"]["stage_a_point"]["target_rate"] = float("nan")
    with pytest.raises(ValueError, match="nonnegative public rate"):
        replay(cases)

