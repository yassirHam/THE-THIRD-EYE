import json
from fractions import Fraction

import pytest

from benchmark.monthly_uncertainty import (
    OPEN, SOURCE, _score, _summary, calibrate, replay, report,
)


@pytest.fixture
def cases():
    return [c for c in json.loads(SOURCE.read_text(encoding="utf-8"))["cases"]
            if c["split"] == OPEN]


def test_paired_open_results():
    out = report()
    expected = {
        "fixed": (34, 28), "published_scale": (46, 28), "absolute": (39, 29),
        "scaled": (40, 29), "nested": (37, 29),
    }
    for method, (covered, issued) in expected.items():
        summary = out["pooled"][method]
        assert summary["months"] == 54
        assert summary["covered"] == covered
        assert summary["correct"] == summary["issued"] == issued
        assert summary["withheld"] == 54 - issued
        assert summary["unsupported"] == summary["reversed"] == 0
        assert summary["accuracy_on_issued"] == 1
    assert len(out["folds"]) == 6
    for fold in out["folds"]:
        year = fold["test_year"]
        assert fold["prior_years"] == list(range(2022, year))
        assert fold["inner_validation_years"] == list(range(2023, year))
        assert fold["prior_months"] == {2023: 9, 2024: 20, 2025: 27}[year]
        assert fold["choice"] == ("absolute" if year == 2023 else "scaled")
        assert fold["summary"]["nested"] == fold["summary"][fold["choice"]]


def test_reliability_and_yearly_totals():
    out = report()
    assert [(r["nominal"], r["months"], r["covered"]["absolute"], r["covered"]["scaled"])
            for r in out["reliability"]] == [(0.5, 54, 18, 14), (0.65, 54, 32, 30), (0.8, 54, 39, 40)]
    assert [(s["months"], s["covered"]) for s in out["published_by_year"].values()] == [
        (22, 20), (14, 13), (18, 13),
    ]
    with pytest.raises(ValueError, match="Insufficient"):
        calibrate([{"error": 5, "sigma": 1}] * 9, Fraction(95, 100))


def test_no_current_or_future_target_in_fits_or_selection(cases):
    before = replay(cases)
    for c in cases:
        if c["year"] >= 2024 and c["paired_comparison_eligible"]:
            c["observations"]["aqua_target_rate"] = 5.0
            c["reference_aqua_to_aqua"]["direction"] = 1
    after = replay(cases)
    for a, b in zip(before["folds"], after["folds"]):
        if a["test_year"] == 2023:
            assert a == b
        elif a["test_year"] == 2024:
            assert a["summary"] != b["summary"]
            for key in ("choice", "absolute_half_width", "scale_multiplier"):
                assert a[key] == b[key]
        else:
            assert a["absolute_half_width"] != b["absolute_half_width"]


def test_only_eligible_open_rows_and_independent_regions(cases):
    expected = replay(cases)
    for c in cases:
        if not c["paired_comparison_eligible"]:
            del c["predictions"]
    assert replay([{"split": "other"}, *reversed(cases)]) == expected
    for c in cases:
        if c["region_id"] == "GAUL-826" and c["paired_comparison_eligible"]:
            c["observations"]["aqua_target_rate"] = 5.0
            c["reference_aqua_to_aqua"]["direction"] = 1
    actual = replay(cases)
    for a, b in zip(expected["folds"], actual["folds"]):
        if a["region"] == "GAUL-3218":
            assert a == b


def test_rank_at_minimum_size_and_sparse_history():
    history = [{"error": e, "sigma": s} for e, s in [(1, 2), (7, 3), (5, 1), (4, 3)]]
    with pytest.raises(ValueError, match="Insufficient"):
        calibrate(history[:3])
    assert calibrate(history) == {"absolute": 7, "scaled": Fraction(5)}


def test_boundaries_empty_issuance_and_mistakes():
    row = {"error": 5, "effect": -15, "tau": 10, "reference": 1}
    boundary = _score(row, 5)
    assert boundary["covered"] and not boundary["issued"]
    assert _summary([boundary])["accuracy_on_issued"] is None
    reversal = _score(row, 4)
    assert reversal["reversed"] and not reversal["covered"]
    assert reversal["interval_score"] == 8 + 10
    unsupported = _score(dict(row, reference=0), 4)
    assert unsupported["unsupported"] and not unsupported["reversed"]


@pytest.mark.parametrize("value", [0, -1, None, True, float("nan"), float("inf")])
def test_invalid_scale(cases, value):
    c = next(c for c in cases if c["paired_comparison_eligible"])
    c["predictions"]["residual_ai"]["sigma_hat"] = value
    with pytest.raises(ValueError):
        replay(cases)


def test_reject_duplicate_and_missing(cases):
    with pytest.raises(ValueError, match="Duplicate"):
        replay(cases + [cases[0]])
    with pytest.raises(ValueError, match="96"):
        replay(cases[1:])
