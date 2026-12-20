"""Regression tests for benchmark.aggregate_pilot_results."""

from __future__ import annotations

import csv
from pathlib import Path

import pytest

from benchmark.aggregate_pilot_results import aggregate_pilot_csvs

HEADER = [
    "consent_given", "set_id", "trial_index", "benchmark_sha256", "protocol_shuffle_seed", "session_shuffle_seed", "assignment_method",
    "participant_id", "role", "years_exp", "order_group", "case_id", "slot_type",
    "condition", "paired_comparison_eligible", "chosen_direction", "approved_publish",
    "confidence_1_5", "seconds_elapsed", "aqua_reference_direction",
    "is_unsupported_claim", "is_supported_withheld", "prior_exposure",
]


def _make_participant_rows(pid: str = "P01", *, flip_first: bool = False) -> list[dict[str, str]]:
    cases = [
        ("GAUL-3218:2024-07", "calibrated_calendar", "increase", "true", "true", "false"),
        ("GAUL-3218:2023-02", "calibrated_calendar", "insufficient_evidence", "false", "false", "false"),
        ("GAUL-826:2022-11", "calibrated_calendar", "increase", "true", "true", "false"),
        ("GAUL-826:2023-09", "calibrated_calendar", "increase", "true", "false", "false"),
        ("GAUL-826:2022-08", "the_third_eye", "insufficient_evidence", "false", "false", "false"),
        ("GAUL-3218:2023-04", "the_third_eye", "insufficient_evidence", "false", "false", "false"),
        ("GAUL-826:2022-12", "the_third_eye", "insufficient_evidence", "false", "false", "true"),
        ("GAUL-826:2025-08", "the_third_eye", "decrease", "true", "false", "false"),
    ]
    rows = []
    for i, (cid, cond, ch, pub, unsup, withh) in enumerate(cases):
        if i == 0 and flip_first:
            ch, pub, unsup = "insufficient_evidence", "false", "false"
        rows.append({
            "participant_id": pid,
            "trial_index": str(i + 1),
            "benchmark_sha256": "9393004e3e4b3dc478d1fce2b42891b70311f6c9913a2a01a88801a442d95a27",
            "protocol_shuffle_seed": "20261203",
            "session_shuffle_seed": "42",
            "assignment_method": "random",
            "consent_given": "true",
            "set_id": "set_1" if i < 4 else "set_2",
            "prior_exposure": "no",
            "role": "GIS Analyst",
            "years_exp": "4",
            "order_group": "group_a",
            "case_id": cid,
            "slot_type": "test",
            "condition": cond,
            "paired_comparison_eligible": "false" if i in (0, 4) else "true",
            "chosen_direction": ch,
            "approved_publish": pub,
            "confidence_1_5": "4",
            "seconds_elapsed": "20",
            "aqua_reference_direction": ("increase", "within_margin", "decrease", "increase",
                                         "decrease", "within_margin", "decrease", "decrease")[i],
            "is_unsupported_claim": unsup,
            "is_supported_withheld": withh,
        })
    return rows


def _write_csv(path: Path, rows: list[dict[str, str]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=HEADER)
        w.writeheader()
        w.writerows(rows)


@pytest.mark.parametrize("answer", ["", "yes", "unsure"])
def test_blind_aggregation_requires_negative_exposure_screen(tmp_path: Path, answer: str) -> None:
    rows = _make_participant_rows()
    rows[0]["prior_exposure"] = answer
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="ineligible prior_exposure"):
        aggregate_pilot_csvs(tmp_path)


def test_identical_duplicate_csv_counted_once(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)
    _write_csv(tmp_path / "pilot_results_P01_copy.csv", rows)

    summary = aggregate_pilot_csvs(tmp_path)
    assert summary["n_participants"] == 1
    assert summary["n_total_decisions"] == 8
    assert summary["n_duplicate_rows_deduplicated"] == 8
    assert summary["calibrated_calendar"]["n_decisions"] == 4
    assert summary["calibrated_calendar"]["unsupported_claims_approved"] == 2
    assert summary["the_third_eye"]["n_decisions"] == 4
    assert summary["the_third_eye"]["unsupported_claims_approved"] == 0
    assert summary["the_third_eye"]["supported_trends_withheld"] == 1


def test_conflicting_duplicate_raises(tmp_path: Path) -> None:
    _write_csv(tmp_path / "pilot_results_P01_a.csv", _make_participant_rows("P01", flip_first=False))
    _write_csv(tmp_path / "pilot_results_P01_b.csv", _make_participant_rows("P01", flip_first=True))

    with pytest.raises(ValueError, match="Conflicting duplicate"):
        aggregate_pilot_csvs(tmp_path)


def test_incomplete_participant_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")[:-1]  # only 3 in the_third_eye
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="expected 4 decisions per condition"):
        aggregate_pilot_csvs(tmp_path)


def test_outside_protocol_case_id_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    rows[0]["case_id"] = "outside-protocol"
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="Unregistered case_id"):
        aggregate_pilot_csvs(tmp_path)


def test_mixed_condition_within_registered_set_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    # Swap condition between 1 case in set_1 and 1 case in set_2 (keeps 4+4 count but violates set assignment)
    rows[0]["condition"] = "the_third_eye"
    rows[4]["condition"] = "calibrated_calendar"
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="Invalid set-to-condition assignment"):
        aggregate_pilot_csvs(tmp_path)


def test_order_group_mismatch_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    for r in rows:
        r["order_group"] = "group_b"  # claims group_b while set_1 uses calibrated_calendar
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="order_group"):
        aggregate_pilot_csvs(tmp_path)


@pytest.mark.parametrize("field,value", [
    ("is_unsupported_claim", "false"), ("is_supported_withheld", ""),
    ("aqua_reference_direction", "decrease"), ("paired_comparison_eligible", "true"),
    ("seconds_elapsed", "nan"), ("confidence_1_5", "7"),
])
def test_bad_trial_rejected(tmp_path, field, value):
    rows = _make_participant_rows()
    rows[0][field] = value
    _write_csv(tmp_path / "pilot_results_bad.csv", rows)
    with pytest.raises(ValueError):
        aggregate_pilot_csvs(tmp_path)

@pytest.mark.parametrize("field", ["consent_given", "order_group", "set_id"])
def test_missing_required_column(tmp_path, field):
    path = tmp_path / "pilot_results_missing.csv"
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=[k for k in HEADER if k != field], extrasaction="ignore")
        writer.writeheader()
        writer.writerows(_make_participant_rows())
    with pytest.raises(ValueError, match="consent|order_group|set_id"):
        aggregate_pilot_csvs(tmp_path)


def test_paired_analysis_preserves_tool_order(tmp_path):
    _write_csv(tmp_path / "pilot_results_a.csv", _make_participant_rows("A"))
    single = aggregate_pilot_csvs(tmp_path)
    assert not single["order_groups_balanced"]
    assert single["paired_action_accuracy_by_order"]["group_b"]["mean_difference_pp"] is None
    assert "unbalanced" in single["ieee_reporting_statement"]
    rows = _make_participant_rows("B")
    for row in rows:
        row["order_group"] = "group_b"
        row["condition"] = "the_third_eye" if row["set_id"] == "set_1" else "calibrated_calendar"
    _write_csv(tmp_path / "pilot_results_b.csv", rows)
    both = aggregate_pilot_csvs(tmp_path)
    assert both["order_groups_balanced"]
    assert both["paired_action_accuracy"] == {
        "participants": 2, "more_correct": 1, "same_correct": 0, "fewer_correct": 1,
        "mean_difference_pp": 0,
    }
    assert both["paired_action_accuracy_by_order"]["group_a"]["mean_difference_pp"] == 25
    assert both["paired_action_accuracy_by_order"]["group_b"]["mean_difference_pp"] == -25


@pytest.mark.parametrize("field,value", [
    ("trial_index", "2"), ("benchmark_sha256", "unknown"),
    ("session_shuffle_seed", "43"), ("protocol_shuffle_seed", "0"),
    ("assignment_method", "other"),
])
def test_rejects_mixed_or_invalid_session_metadata(tmp_path, field, value):
    rows = _make_participant_rows()
    rows[0][field] = value
    _write_csv(tmp_path / "pilot_results_bad.csv", rows)
    with pytest.raises(ValueError):
        aggregate_pilot_csvs(tmp_path)


def _write_sheet(path, rows):
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=HEADER + ["submission_id"])
        writer.writeheader()
        writer.writerows(rows)


def test_identical_browser_and_sheet_duplicates_are_deduplicated(tmp_path):
    browser = _make_participant_rows()
    sheet = [dict(row, submission_id="session-one") for row in browser]
    for row in sheet:
        for field in ("approved_publish", "is_unsupported_claim", "is_supported_withheld"):
            row[field] = row[field].upper()
    _write_csv(tmp_path / "pilot_results_browser.csv", browser)
    _write_sheet(tmp_path / "pilot_results_sheet.csv", sheet)
    result = aggregate_pilot_csvs(tmp_path)
    assert result["n_duplicate_rows_deduplicated"] == 8
    assert result["n_participants"] == 1


def test_duplicate_participant_with_different_submissions_is_rejected(tmp_path):
    rows = _make_participant_rows()
    _write_sheet(tmp_path / "pilot_results_a.csv", [dict(row, submission_id="first") for row in rows])
    _write_sheet(tmp_path / "pilot_results_b.csv", [dict(row, submission_id="second") for row in rows])
    with pytest.raises(ValueError, match="Multiple submission IDs"):
        aggregate_pilot_csvs(tmp_path)


def test_submission_cannot_belong_to_multiple_participants(tmp_path):
    rows = _make_participant_rows("P01") + _make_participant_rows("P02")
    _write_sheet(tmp_path / "pilot_results_sheet.csv", [dict(row, submission_id="shared") for row in rows])
    with pytest.raises(ValueError, match="multiple participants"):
        aggregate_pilot_csvs(tmp_path)


def test_partially_missing_submission_ids_allow_one_known_id(tmp_path):
    rows = [dict(row, submission_id="one" if i % 2 else "") for i, row in enumerate(_make_participant_rows())]
    _write_sheet(tmp_path / "pilot_results_sheet.csv", rows)
    assert aggregate_pilot_csvs(tmp_path)["n_participants"] == 1
    rows[0]["submission_id"] = "two"
    _write_sheet(tmp_path / "pilot_results_sheet.csv", rows)
    with pytest.raises(ValueError, match="Multiple submission IDs"):
        aggregate_pilot_csvs(tmp_path)
