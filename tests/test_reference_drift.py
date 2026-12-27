"""Aqua drift study: sealed years stay out and the committed copy matches a fresh run."""

import json
from pathlib import Path

import pytest

from benchmark import aqua_overpass_time as overpass
from benchmark import reference_drift as drift

ROOT = Path(__file__).resolve().parents[1]


def test_sealed_years_are_never_requested_or_stored():
    assert not {2020, 2021} & set(overpass.YEARS)
    stored = json.loads(overpass.OUT.read_text(encoding="utf-8"))["by_region"]
    assert all(not {"2020", "2021"} & set(years) for years in stored.values())
    assert all(len(row["source_sha256"]) == 64 for years in stored.values() for row in years.values())


def test_committed_copy_is_current():
    assert drift.load(drift.OUT) == json.loads(json.dumps(drift.estimate()))


def test_published_decisions_are_reproduced_at_the_published_margin():
    study = drift.load(drift.OUT)
    assert study["margin"]["0.010"] == {"clear_aqua_changes": 48, "issued": 38, "correct": 38, "wrong": 0, "withheld": 34}


def test_monthly_margins_never_change_which_months_are_scored():
    study = drift.load(drift.OUT)["margin_relative"]
    assert set(study) == {"0.10", "0.25", "0.50"}
    for row in study.values():
        assert row["issued"] + row["withheld"] == 72
        assert row["correct"] + row["wrong"] == row["issued"]


def test_overpass_is_counted_once_and_night_or_terra_rows_are_ignored():
    square = [[-121, 39], [-119, 39], [-119, 41], [-121, 41]]
    head = "latitude,longitude,acq_date,acq_time,satellite,daynight\n"
    rows = [f"40,-120,2015-08-{d % 28 + 1:02d},{2100 + d},Aqua,D" for d in range(40)]
    text = head + "\n".join([*rows, *[rows[0]] * 50, "40,-120,2015-08-01,0900,Aqua,N", "40,-120,2015-08-01,1800,Terra,D", "10,-120,2015-08-01,2300,Aqua,D"])
    found = overpass.summarise(text, square)
    assert found["n_overpasses"] == 40
    assert found["median_solar_hour"] == pytest.approx(13 + 19.5 / 60, abs=0.01)
