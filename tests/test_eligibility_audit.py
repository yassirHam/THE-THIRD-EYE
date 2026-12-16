from copy import deepcopy

import pytest

from benchmark.eligibility_audit import (
    DATES, FOOTPRINTS, PRODUCTS, REVISION, audit, synthetic_digest,
)


CA, BC = "GAUL-3218", "GAUL-826"


@pytest.fixture
def grid():
    return {
        (region, sensor, day): {
            "region": region, "sensor": sensor, "date": day, "footprint": footprint,
            "footprint_sha256": synthetic_digest("geometry", region),
            "revision": REVISION, "product": product, "archive_status": "present",
            "present": True, "file_sha256": synthetic_digest("file", region, sensor, day),
            "D": 1, "O": 8, "P": footprint,
        }
        for region, footprint in FOOTPRINTS.items()
        for sensor, product in PRODUCTS.items()
        for day in DATES
    }


def absent(row):
    row.update(archive_status="absent", present=False, D=None, O=None, P=None, file_sha256=None)


def test_complete_grid_pure_and_discloses_no_measurements(grid):
    assert len(grid) == 1216
    assert DATES[0] == "2026-01-01" and DATES[-1] == "2026-10-31"
    original = deepcopy(grid)
    out = audit(grid.values())
    assert original == grid
    assert out["synthetic_only"] and out["floor_met"] and not out["stop_reasons"]
    assert len(out["ledger"]) == out["planned_months"] == out["eligible_months"] == 20
    assert out["eligible_by_region"] == {CA: 10, BC: 10}
    for row in grid.values():
        row.update(D=18765, O=23567)
    assert out == audit(reversed(grid.values()))
    assert all(set(row) == {"region", "month", "eligible", "exclusions"} for row in out["ledger"])


@pytest.mark.parametrize("patch", [
    {"date": "2026-11-01"}, {"date": "2026-02-29"}, {"date": "2026-1-1"},
    {"date": "2026-01-01T00:00Z"}, {"region": "other"}, {"sensor": "other"},
    {"product": "MYD14A1.062"}, {"revision": "unknown"}, {"footprint": 473731.0},
    {"footprint": 473730}, {"footprint_sha256": "a" * 64},
    {"file_sha256": synthetic_digest("file", CA, "aqua", "2026-01-02")},
    {"present": 1}, {"archive_status": "transport_failure"}, {"archive_status": "absent"},
    {"present": False}, {"D": None}, {"D": True}, {"D": 0.0}, {"D": -1},
    {"D": 9}, {"O": 9.0}, {"O": -1}, {"O": 473732}, {"P": 7},
    {"P": 473732}, {"P": False}, {"exclude": True},
])
def test_invalid_record_stops_instead_of_excluding(grid, patch):
    grid[CA, "aqua", "2026-01-01"].update(patch)
    with pytest.raises(ValueError):
        audit(grid.values())


def test_no_trimming_or_duplicate_days(grid):
    rows = list(grid.values())
    with pytest.raises(ValueError, match="Incomplete"):
        audit(rows[1:])
    with pytest.raises(ValueError, match="Duplicate"):
        audit(rows[1:] + [rows[1]])
    del rows[0]["date"]
    with pytest.raises(ValueError, match="schema"):
        audit(rows)


def test_absent_does_not_mean_zero(grid):
    row = grid[CA, "aqua", "2026-01-01"]
    absent(row)
    row["D"] = 0
    with pytest.raises(ValueError, match="null"):
        audit(grid.values())
    row["D"] = None
    row["archive_status"] = "authentication_error"
    with pytest.raises(ValueError, match="retrieval"):
        audit(grid.values())


def test_all_exclusion_reasons_and_dates_are_preserved(grid):
    days = [d for d in DATES if d.startswith("2026-02")]
    for day in days:
        grid[CA, "viirs", day].update(D=0, O=0)
    for day in days[:2]:
        absent(grid[CA, "aqua", day])
    grid[CA, "aqua", days[2]]["P"] -= 1
    grid[CA, "viirs", days[-1]]["P"] -= 1
    out = audit(grid.values())
    assert len(days) == 28
    assert out["eligible_months"] == 19 and out["floor_met"]
    assert out["ledger"][1] == {
        "region": CA, "month": "2026-02", "eligible": False,
        "exclusions": [
            {"sensor": "aqua", "reason": "absent_file", "dates": days[:2]},
            {"sensor": "aqua", "reason": "partial_footprint", "dates": days[2:3]},
            {"sensor": "viirs", "reason": "partial_footprint", "dates": days[-1:]},
            {"sensor": "viirs", "reason": "zero_monthly_support", "dates": days},
        ],
    }


def test_cloudy_days_allowed_but_missing_data_never_imputed(grid):
    for day in DATES[:30]:
        grid[CA, "aqua", day].update(D=0, O=0)
    assert audit(grid.values())["eligible_months"] == 20
    absent(grid[CA, "aqua", DATES[30]])
    assert audit(grid.values())["ledger"][0]["exclusions"] == [
        {"sensor": "aqua", "reason": "absent_file", "dates": [DATES[30]]},
    ]


@pytest.mark.parametrize("ca_missing,bc_missing,failures", [
    ([1, 2, 3, 4], [9, 10], []),
    ([1, 2, 3, 4], [8, 9, 10], ["fewer_than_14_total"]),
    ([1, 2, 3, 4, 6], [], [f"{CA}:fewer_than_6"]),
    ([1, 2, 3, 4, 5], [], [f"{CA}:fewer_than_6", f"{CA}:missing_jan_may"]),
    ([], [6, 7, 8, 9, 10], [f"{BC}:fewer_than_6", f"{BC}:missing_jun_oct"]),
])
def test_floor_checks_all_constraints(grid, ca_missing, bc_missing, failures):
    for region, missing in [(CA, ca_missing), (BC, bc_missing)]:
        for m in missing:
            absent(grid[region, "viirs", f"2026-{m:02d}-01"])
    out = audit(grid.values())
    assert out["floor_met"] == (not failures)
    assert out["stop_reasons"] == failures
    assert len(out["ledger"]) == 20
    assert out["eligible_months"] == 20 - len(ca_missing) - len(bc_missing)
