"""Regression and isolation checks for experimental weekly calibration."""

import json

import pytest

from science.methods import nested_uncertainty as nu


@pytest.fixture
def pairs():
    folder = nu.CALENDARS / "GAUL-826" / "stage_a_own_support_v1/own_support_all_conf" / nu.PERIOD
    path, = folder.glob("calendar.*.json")
    return nu._training_pairs(json.loads(path.read_bytes()), "GAUL-826")


@pytest.mark.parametrize("year", nu.YEARS)
def test_outer_targets_cannot_influence_own_predictions(pairs, year):
    original = nu.fit_nested("GAUL-826", pairs)
    for (y, _), pair in pairs.items():
        if y == year:
            pair["MODIS_Aqua"]["detected_fire_cell_days"] += 500
    changed = nu.fit_nested("GAUL-826", pairs)
    idx = nu.YEARS.index(year)
    assert original["folds"][idx] == changed["folds"][idx]
    assert original["folds"][(idx + 1) % 3] != changed["folds"][(idx + 1) % 3]
    assert original["error_model"] != changed["error_model"]


def test_outer_covariate_perturbation_affects_only_its_own_prediction_in_fold(pairs):
    before = nu.fit_nested("GAUL-826", pairs)["folds"][0]
    pairs[2016, 1]["VIIRS_SNPP"]["usable_land_cell_days"] -= 1000
    after = nu.fit_nested("GAUL-826", pairs)["folds"][0]
    first = before.pop("predictions")
    second = after.pop("predictions")
    assert first[0] != second[0]
    assert first[1:] == second[1:]
    assert before == after


@pytest.mark.parametrize("field,value", [
    ("start_date", "2015-12-31"), ("end_date", "2016-01-11"), ("week_number", 2),
    ("year", 2019), ("days_with_file", 6), ("processed_coverage", 0.95),
    ("processed_coverage", float("nan")), ("paired_comparison_eligible", False),
    ("usable_land_cell_days", 0), ("detected_fire_cell_days", 0.5),
    ("detected_fire_cell_days", True), ("detected_fire_cell_days", 10**9),
])
def test_invalid_weeks_rejected(pairs, field, value):
    pairs[2016, 1]["MODIS_Aqua"][field] = value
    with pytest.raises(ValueError):
        nu.fit_nested("GAUL-826", pairs)


def test_no_fallback_on_sparse_inner_training(pairs):
    for (year, _), pair in pairs.items():
        if year == 2018:
            pair["VIIRS_SNPP"]["detected_fire_cell_days"] = 0
    with pytest.raises(ValueError, match="single-year support"):
        nu.fit_nested("GAUL-826", pairs)


def test_wrong_or_missing_training_period_rejected(pairs):
    last = pairs.pop((2018, 52))
    with pytest.raises(ValueError, match="incomplete"):
        nu.fit_nested("GAUL-826", pairs)
    pairs[2019, 1] = last
    with pytest.raises(ValueError, match="incomplete"):
        nu.fit_nested("GAUL-826", pairs)


def test_reconstruction_stops_on_model_drift():
    folder = nu.ROOT / "benchmark"
    spec = json.loads((folder / "residual_model.json").read_bytes())["by_region"]["GAUL-826"]
    factor = json.loads((folder / "factor_registry.json").read_bytes())["by_region"]["GAUL-826"]["full_training"]
    with pytest.raises(ValueError, match="Factor parity"):
        nu._reconstruct("GAUL-826", spec, factor + 0.01)
    spec["usable_mean"] = 0.0
    with pytest.raises(ValueError, match="usable_mean"):
        nu._reconstruct("GAUL-826", spec, factor)


def test_original_parity_and_open_monthly_comparison():
    out = nu.report()
    assert list(out["training"]["GAUL-3218"]["outer_lambdas"].values()) == [250, 250, 250]
    assert list(out["training"]["GAUL-826"]["outer_lambdas"].values()) == [50, 5, 5]
    for key, counts, avg in [("original", [17, 20, 13, 13], 0.0160495134),
                             ("nested", [16, 20, 13, 12], 0.0156128535)]:
        summary = out["open_replay"][key]
        assert [summary[str(y)]["covered"] for y in nu.OPEN_YEARS] == counts
        assert [summary[str(y)]["issued"] for y in nu.OPEN_YEARS] == [10, 12, 7, 9]
        assert summary["all"]["months"] == 72
        assert summary["all"]["incorrect"] == 0
        assert summary["all"]["mean_half_width"] == pytest.approx(avg)


def test_matched_combined_replay_and_width_tradeoff():
    from benchmark.uncertainty_correction import report as original_report

    combined = nu.report()["combined"]
    matched = original_report()
    for year, block in {"pooled": combined["pooled"], **combined["by_year"]}.items():
        other = matched["pooled"] if year == "pooled" else matched["by_year"][year]
        for key in ("months", "mean_half_width", "covered", "mean_interval_score", "issued", "correct"):
            assert block["published"][key] == other["published"][key]
    for method, covered, width, score in [
        ("published", 46, 0.03284959, 0.04412663),
        ("nested", 45, 0.03219578, 0.04157578),
        ("combined", 49, 0.03657230, 0.04134693),
    ]:
        result = combined["pooled"][method]
        assert result["months"] == 54 and result["covered"] == covered
        assert result["mean_width"] == width
        assert result["mean_interval_score"] == score
        assert result["correct"] == result["issued"] == 28
    last = combined["by_year"]["2025"]
    assert last["combined"]["covered"] == 15
    assert last["combined"]["mean_interval_score"] > last["published"]["mean_interval_score"]


def test_combined_replay_uses_only_earlier_same_region_nested_errors():
    records = [
        dict(year=y, region=r, point=0.05, target=0.06, effect=0.05, tau=0.01,
             nested=0.01, original=0.05, reference=1)
        for r in nu.FOOTPRINT for y in nu.OPEN_YEARS for _ in range(5)
    ]
    before = nu._combined_report(records)
    for row in records:
        if row["region"] == "GAUL-826" and row["year"] == 2024:
            row["target"] = 0.09
    after = nu._combined_report(records)
    assert before["by_year"]["2023"] == after["by_year"]["2023"]
    assert before["by_year"]["2024"]["combined"]["mean_width"] == after["by_year"]["2024"]["combined"]["mean_width"]
    for a, b in zip(before["multipliers"], after["multipliers"]):
        if b["region"] == "GAUL-826" and b["year"] == 2025:
            assert a["multiplier"] == 1 and b["multiplier"] == 4
        else:
            assert a == b
