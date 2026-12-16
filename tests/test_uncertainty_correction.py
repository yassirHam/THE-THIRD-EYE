import json
from fractions import Fraction

import pytest

from benchmark import monthly_uncertainty as monthly
from benchmark.uncertainty_correction import _compare, fit_prior_years, replay, report


@pytest.fixture
def cases():
    return [c for c in json.loads(monthly.SOURCE.read_text(encoding="utf-8"))["cases"]
            if c["split"] == monthly.OPEN]


def test_matches_published_cohort_and_preserves_directional_results():
    result = report()
    baseline = monthly.report()
    assert result["pooled"]["published"] == {**baseline["pooled"]["published_scale"], "withheld_clear": 7}
    assert result["pooled"]["candidate"]["covered"] == 49
    assert result["pooled"]["candidate"]["mean_interval_score"] == pytest.approx(0.04516522)
    assert result["pooled"]["candidate"]["mean_half_width"] == pytest.approx(0.01865576)
    for metrics in result["pooled"].values():
        assert metrics["correct"] == metrics["issued"] == 28
        assert metrics["unsupported"] == metrics["reversed"] == 0
        assert metrics["withheld_clear"] == 7
        assert metrics["withheld"] == 26
    for year, totals in result["by_year"].items():
        assert totals["published"] == {**baseline["published_by_year"][year],
                                       "withheld_clear": {"2023": 2, "2024": 2, "2025": 3}[year]}


def test_individual_misses_and_changes(cases):
    result = replay([{"split": "other"}, *reversed(cases)])
    assert result == report()
    changed = result["changed_widths"]
    assert len(changed) == 25
    assert all(c["published"]["issued"] == c["candidate"]["issued"] for c in changed)
    assert all(c["published"]["half_width"] < c["candidate"]["half_width"] for c in changed)
    misses = [c for c in result["published_misses"] if ":2025-" in c["case_id"]]
    assert len(misses) == 5
    assert {c["case_id"] for c in misses if c["candidate"]["covered"]} == {
        "GAUL-3218:2025-08", "GAUL-3218:2025-11", "GAUL-826:2025-08",
    }
    assert {c["case_id"] for c in misses if not c["candidate"]["covered"]} == {
        "GAUL-3218:2025-09", "GAUL-826:2025-09",
    }


def test_sparse_history_floor_and_maximum_supported_year():
    assert fit_prior_years({}) == (1, [])
    history = {2022: [{"error": 999, "sigma": 1}] * 3,
               2023: [{"error": 1, "sigma": 2}] * 12}
    factor, audit = fit_prior_years(history)
    assert factor == 1
    assert audit[0]["ratio"] is None
    history[2024] = [{"error": e, "sigma": 3} for e in (1, 1, 1, 5)]
    assert fit_prior_years(history)[0] == Fraction(5, 3)


def test_rounding_and_withholding_at_boundary():
    row = {"error": 7, "sigma": 5, "effect": 17, "tau": 10, "reference": 1}
    pair = _compare(row, Fraction(4, 3))
    assert pair["published"]["correct"] and not pair["published"]["covered"]
    assert pair["candidate"]["width"] == 7
    assert pair["candidate"]["covered"] and pair["candidate"]["withheld_clear"]
    assert not pair["candidate"]["issued"]
    assert not _compare(dict(row, reference=0), Fraction(4, 3))["candidate"]["withheld_clear"]


@pytest.mark.parametrize("change_year", [2023, 2024, 2025])
def test_no_current_future_or_cross_region_leakage(cases, change_year):
    before = replay(cases)
    for c in cases:
        if c["year"] == change_year and c["region_id"] == "GAUL-3218" and c["paired_comparison_eligible"]:
            c["observations"]["aqua_target_rate"] = 5.0
            c["reference_aqua_to_aqua"]["direction"] = 1
    after = replay(cases)
    for a, b in zip(before["folds"], after["folds"]):
        assert all(r["year"] < a["test_year"] for r in a["earlier_years"])
        if a["region"] != "GAUL-3218" or a["test_year"] < change_year:
            assert a == b
        elif a["test_year"] == change_year:
            assert a["summary"] != b["summary"]
            assert a["multiplier"] == b["multiplier"]
            assert a["earlier_years"] == b["earlier_years"]
        else:
            assert a["multiplier"] < b["multiplier"]


def test_invalid_scale_fails_before_calibration(cases):
    c = next(c for c in cases if c["paired_comparison_eligible"])
    c["predictions"]["residual_ai"]["sigma_hat"] = 0
    with pytest.raises(ValueError, match="Inconsistent monthly"):
        replay(cases)
