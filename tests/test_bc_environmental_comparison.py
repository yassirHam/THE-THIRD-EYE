import json
from copy import deepcopy

import pytest

from benchmark import bc_environmental_comparison as compare
from benchmark import bc_incidents as bc


def item(year, value, kind="Fire"):
    return {"properties": {"FIRE_YEAR": year, "FIRE_NUMBER": "A12345", "FIRE_TYPE": kind,
                           "FIRE_LABEL": f"{year}-A12345", "IGNITION_DATE": value}}


def page(*items):
    return {"type": "FeatureCollection", "features": list(items), "numberMatched": len(items),
            "numberReturned": len(items), "totalFeatures": len(items)}


@pytest.fixture
def pages():
    return {year: page(item(year, f"{year}-04-01Z")) for year in bc.YEARS}


def test_calendar_boundaries_types_and_deduplication(pages):
    january = item(2021, "2022-01-01Z")
    pages[2022] = page(january, deepcopy(january), item(2022, "2022-12-31Z"),
                       item(2022, "2022-02-11Z", "Nuisance Fire"),
                       item(2022, "2022-02-12Z", "Duplicate"))
    pages[2024] = page(item(2024, "2024-02-29Z"))
    out = bc.aggregate(pages)
    assert out["2022"]["fires_by_month"] == [1] + [0] * 10 + [1]
    assert out["2022"]["duplicate_fires"] == 1
    assert sum(out["2022"]["outside_nominal_season"]) == 0
    assert out["2024"]["outside_nominal_season"][1] == 1
    assert out["2024"]["fires_by_month"][1] == 1
    with pytest.raises(ValueError, match="open window"):
        bc.query(2021)
    assert "2022-01-01" in bc.query(2022) and "%3C%202023-01-01" in bc.query(2022)


@pytest.mark.parametrize("date", ["2022-02-29Z", None, "2023-01-01Z", "2022-01-01", "2022-1-2Z"])
def test_reject_null_invalid_or_wrong_window(pages, date):
    pages[2022] = page(item(2022, date))
    with pytest.raises(ValueError):
        bc.aggregate(pages)


@pytest.mark.parametrize("field", ["totalFeatures", "numberMatched", "numberReturned"])
def test_truncation(pages, field):
    pages[2022][field] += 1
    with pytest.raises(ValueError, match="Truncated"):
        bc.aggregate(pages)


def test_identity_conflict_and_missing_year(pages):
    pages[2022] = page(item(2022, "2022-09-01Z"))
    pages[2023] = page(item(2022, "2023-01-01Z"))
    with pytest.raises(ValueError, match="Conflicting"):
        bc.aggregate(pages)
    pages[2023]["features"][0]["properties"]["FIRE_LABEL"] = None
    with pytest.raises(ValueError, match="identity"):
        bc.aggregate(pages)
    del pages[2023]
    with pytest.raises(ValueError, match="four"):
        bc.aggregate(pages)


def test_snapshot_and_aligned_sensitivity():
    data = json.loads(compare.COUNTS.read_text(encoding="utf8"))
    assert data["fire_year_checks"] == {
        "records": 13335, "fires": 7192, "null_dates": 5648, "fires_null_dates": 0,
    }
    years = data["years"].values()
    assert [x["annual_total"] for x in years] == [1788, 2296, 1724, 1365]
    assert sum(sum(y["outside_nominal_season"]) for y in years) == 54
    assert sum(y["duplicate_fires"] for y in years) == 0
    out = compare.report()
    assert out["eligible_months"] == 35 and len(out["excluded_months"]) == 13
    assert out["paired_contrasts"] == len(out["pairs"]) == 41
    assert out["summary"]["residual_ai"] == {"same": 25, "opposite": 15, "unresolved": 1}
    assert out["summary"]["raw_handover"] == {"same": 26, "opposite": 14, "unresolved": 1}
    assert out["summary"]["aqua"] == {"same": 23, "opposite": 17, "unresolved": 1}
    assert compare.report(aligned=True)["summary"]["residual_ai"] == {
        "same": 24, "opposite": 14, "unresolved": 3,
    }
    tied = [p for p in out["pairs"] if p["count_change"] == 0]
    assert len(tied) == 1 and set(tied[0]["comparison"].values()) == {"unresolved"}


def test_bad_aggregate_or_satellite_inventory():
    data = json.loads(compare.COUNTS.read_text(encoding="utf8"))
    cases = json.loads(compare.ca.BUNDLE.read_text(encoding="utf8"))["cases"]
    with pytest.raises(ValueError, match="48"):
        compare.compare([], data)
    with pytest.raises(ValueError, match="Invalid open"):
        compare.compare(cases + cases, data)
    data["years"]["2022"]["fires_by_month"][0] += 1
    with pytest.raises(ValueError, match="counts"):
        compare.compare(cases, data)


def test_ui_export_parity_and_examples():
    export = json.loads(compare.FRONTEND.read_text(encoding="utf8"))
    assert export == compare.frontend_summary()
    assert len(export["regions"]) == 2
    for region in export["regions"]:
        for method in region["summary"].values():
            assert sum(method.values()) == region["paired_contrasts"]
        for label, case in region["examples"].items():
            product = case["rate_change"] * case["count_change"]
            assert product > 0 if label == "same" else product < 0
