import json

import pytest

from benchmark.environmental_comparison import BUNDLE, COUNTS, METHODS, YEARS, compare, report


@pytest.fixture
def inputs():
    cases = json.loads(BUNDLE.read_text(encoding="utf-8"))["cases"]
    return ([c for c in cases if c["region_id"] == "GAUL-3218" and c["year"] in YEARS],
            json.loads(COUNTS.read_text(encoding="utf-8")))


def test_open_years_and_earlier_subset():
    out = report()
    assert out["eligible_by_year"] == {"2022": 9, "2023": 11, "2024": 7, "2025": 10}
    assert out["eligible_months"] == 37
    assert len(out["excluded_months"]) == 11
    assert out["paired_contrasts"] == len(out["pairs"]) == 45
    assert all(p["month"] != 7 for p in out["pairs"])
    assert out["summary"]["aqua"] == {"same": 36, "opposite": 9, "unresolved": 0}
    for method in METHODS[1:]:
        assert out["summary"][method] == {"same": 35, "opposite": 10, "unresolved": 0}
        assert all(p["comparison"][method] == p["comparison"]["raw_handover"]
                   for p in out["pairs"])
    earlier = [p for p in out["pairs"] if 2024 not in p["years"]]
    assert len(earlier) == 27
    assert sum(p["comparison"]["aqua"] == "same" for p in earlier) == 22
    assert sum(p["comparison"]["residual_ai"] == "same" for p in earlier) == 21


def test_same_month_later_minus_earlier(inputs):
    cases, data = inputs
    out = compare(reversed(cases), data)
    pair = next(p for p in out["pairs"] if p["years"] == [2023, 2024] and p["month"] == 10)
    assert pair["sra_count_change"] == 346 - 314
    assert pair["rate_changes"]["residual_ai"] == -0.028165
    assert pair["comparison"]["residual_ai"] == "opposite"


def test_ties_and_rounding_boundary(inputs):
    cases, data = inputs
    january = {c["year"]: c for c in cases if c["month"] == 1}
    for year, value in zip(YEARS, [0.010001, 0.010000, 0.009999, 0.050000]):
        january[year]["observations"]["aqua_target_rate"] = value
    counts = data["years"]["2025"]
    counts["annual_total"] += 96 - counts["fires_by_month"][0]
    counts["fires_by_month"][0] = 96
    pairs = {tuple(p["years"]): p for p in compare(cases, data)["pairs"] if p["month"] == 1}
    assert pairs[2022, 2023]["comparison"]["aqua"] == "unresolved"
    assert pairs[2022, 2024]["comparison"]["aqua"] == "same"
    assert set(pairs[2022, 2025]["comparison"].values()) == {"unresolved"}


@pytest.mark.parametrize("field,value", [
    ("unit", "fires"), ("split", "dev_2019"), ("month", True),
    ("paired_comparison_eligible", 1), ("case_id", "GAUL-3218:2019-01"),
])
def test_reject_inconsistent_month(inputs, field, value):
    cases, data = inputs
    cases[0][field] = value
    with pytest.raises(ValueError, match="open month"):
        compare(cases, data)


def test_reject_incomplete_or_duplicated_cohort(inputs):
    cases, data = inputs
    excluded = next(c for c in cases if not c["paired_comparison_eligible"])
    with pytest.raises(ValueError, match="duplicate"):
        compare(cases + [excluded], data)
    cases.remove(excluded)
    with pytest.raises(ValueError, match="region-months"):
        compare(cases, data)


@pytest.mark.parametrize("value", [None, -1, float("nan"), float("inf"), True])
def test_reject_invalid_rate(inputs, value):
    cases, data = inputs
    eligible = next(c for c in cases if c["paired_comparison_eligible"])
    eligible["predictions"]["residual_ai"]["target_rate"] = value
    with pytest.raises(ValueError, match="Invalid rate"):
        compare(cases, data)


def test_reject_inconsistent_counts_or_scope(inputs):
    cases, data = inputs
    data["years"]["2024"]["annual_total"] += 1
    with pytest.raises(ValueError, match="annual total"):
        compare(cases, data)
    data["scope"] = "all California"
    with pytest.raises(ValueError, match="scope"):
        compare(cases, data)
