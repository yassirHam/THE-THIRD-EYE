import json

import pytest

from benchmark.morocco_city_diagnostics import SOURCE, annual_check, summarize


@pytest.fixture
def bundle():
    return json.loads(SOURCE.read_text(encoding="utf-8"))


def test_published_city_comparison(bundle):
    result = summarize(bundle)
    assert result["box_status_counts"] == {"calibrated_local": 7, "raw_only": 14}
    assert result["eligible_box_months"] == 691
    assert result["excluded_box_months"] == 317
    assert result["excluded_boxes_by_month"]["2024-03"] == 2
    assert result["compared_eligible_box_months"] == 231
    assert result["unique_lowest_mae_counts"] == {
        "raw_handover": 3, "stage_a_point": 3, "seasonal_ratio": 0, "residual_ai": 1,
    }
    assert result["equal_box_mean_mae"] == result["equal_box_month_mean_mae"]
    assert result["equal_box_mean_mae"]["raw_handover"] == pytest.approx(0.01887229)
    assert result["lowest_equal_box_mae_without_each_box"]["MA-KENITRA"] == "residual_ai"
    nador = next(box for box in result["boxes"] if box["city_id"] == "MA-NADOR")
    assert nador["mae"]["raw_handover"] == 0
    assert nador["mae"]["residual_ai"] is None


def test_excluded_month_counts_must_match_eligible_flags(bundle):
    city = next(c for c in bundle["cities"] if c["country"] == "Morocco")
    skipped = next(m for m in city["monthly_2022_2025"] if not m["elig"])
    skipped["elig"] = True
    with pytest.raises(ValueError, match="Inconsistent open monthly cohort"):
        summarize(bundle)


def test_tied_methods_reported_without_awarding_a_unique_win(bundle):
    city = next(c for c in bundle["cities"] if c["city_id"] == "MA-TETOUAN")
    ev = city["eval_2022_2025"]
    ev["raw_mae"] = ev["residual_ai_mae"]
    ev["best_mae_method"] = "raw_handover"
    result = summarize(bundle)
    assert result["tied_boxes"] == 1
    assert result["unique_lowest_mae_counts"]["raw_handover"] == 3
    assert result["unique_lowest_mae_counts"]["residual_ai"] == 0


def test_annual_check_uses_only_paired_months(bundle):
    annual = annual_check(bundle)
    assert [year["box_months"] for year in annual.values()] == [56, 63, 42, 70]
    assert [year["distinct_months"] for year in annual.values()] == [8, 9, 6, 10]
    assert annual["2022"]["mae"]["residual_ai"] == pytest.approx(0.02132786)
    city = next(c for c in bundle["cities"] if c["city_id"] == "MA-TETOUAN")
    next(m for m in city["monthly_2022_2025"] if not m["elig"])["r_ai"] = 50
    assert annual_check(bundle) == annual
    next(m for m in city["monthly_2022_2025"] if m["elig"])["r_ai"] = 50
    with pytest.raises(ValueError, match="Monthly MAE mismatch"):
        annual_check(bundle)
