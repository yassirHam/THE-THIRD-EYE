"""Tests for science.methods.matched_date_experiment."""

from __future__ import annotations

from datetime import date

import pytest

from science.methods.matched_date_experiment import (
    compute_matched_date_diagnostic,
    fit_seasonal_ratio_baseline,
)


def _synth_month_rows(year: int, month: int, missing_viirs_days: set[int]) -> list[dict]:
    rows = []
    for day in range(1, 31):
        # Days 10..15 have a huge wildfire spike
        spike = 400 if 10 <= day <= 15 else 50
        v_pres = 0 if day in missing_viirs_days else 1
        rows.append({
            "ADM1_CODE": 3218,
            "_date": date(year, month, day),
            "date": f"{year}-{month:02d}-{day:02d}",
            "aqua_file_present": 1,
            "viirs_file_present": v_pres,
            "D_aqua": int(spike * 1.4),
            "O_aqua": 100000,
            "D_viirs": spike if v_pres else None,
            "O_viirs": 100000 if v_pres else None,
            "D_aqua_common": int(spike * 1.4) if v_pres else None,
            "D_viirs_common": spike if v_pres else None,
            "O_common": 95000 if v_pres else None,
            "N_fp": 100000,
        })
    return rows


class TestMatchedDateDiagnostic:
    def test_decomposes_missing_date_shift_from_sensor_shift(self) -> None:
        rows = _synth_month_rows(2024, 6, missing_viirs_days={10, 11, 12, 13, 14, 15})
        diag = compute_matched_date_diagnostic(
            rows, adm1_code=3218, year=2024, month=6,
            aqua_baseline_rate=0.90, a_h=1.4, tau=0.05,
        )
        assert diag["aqua_days_present"] == 30
        assert diag["viirs_days_present"] == 24
        assert diag["shared_dates_count"] == 24
        # Full 30d Aqua sees the spike -> increase (> 0.90); VIIRS misses the spike -> decrease (< 0.90)
        assert diag["view_1_available_days"]["aqua_direction"] == "increase"
        assert diag["view_1_available_days"]["viirs_direction"] == "decrease"
        # Restricting Aqua to the same 24 dates drops Aqua dramatically (date-selection shift < 0)
        assert diag["view_2_matched_dates_fixed_aqua"]["date_selection_shift"] < 0
        # Common-pixel ratio recovers ~1.4 even on the 24 non-spike days
        assert diag["view_3_same_date_sensor_and_common_pixel"]["common_pixel_ratio_aqua_over_viirs"] == pytest.approx(1.4, rel=1e-3)

    def test_seasonal_ratio_baseline_refuses_sealed_years(self) -> None:
        rows = _synth_month_rows(2020, 6, missing_viirs_days=set())
        with pytest.raises(RuntimeError, match="Sealed"):
            fit_seasonal_ratio_baseline(rows, adm1_code=3218, fallback_a_h=1.4, training_years=(2020,))

    def test_seasonal_ratio_recovers_exact_monthly_factor(self) -> None:
        rows = _synth_month_rows(2016, 6, missing_viirs_days=set())
        res = fit_seasonal_ratio_baseline(rows, adm1_code=3218, fallback_a_h=1.2, training_years=(2016,))
        assert res["factors_by_month"]["6"] == pytest.approx(1.4, rel=1e-3)
        assert res["factors_by_month"]["1"] == pytest.approx(1.2, rel=1e-3)  # fallback for empty month


def test_missing_aqua_and_absent_calendar_rows():
    rows = _synth_month_rows(2024, 6, missing_viirs_days={7})
    rows.pop()
    rows[10]["aqua_file_present"] = 0
    rows[0]["D_viirs_common"] = None
    args = dict(adm1_code=3218, year=2024, month=6, aqua_baseline_rate=0.90, a_h=1.4)
    diag = compute_matched_date_diagnostic(rows, **args)
    assert diag["days_in_month"] == 30
    assert diag["missing_aqua_dates"] == ["2024-06-11", "2024-06-30"]
    assert diag["missing_viirs_dates"] == ["2024-06-07", "2024-06-30"]
    a = diag["view_2_matched_dates_fixed_aqua"]
    v = diag["view_3_same_date_sensor_and_common_pixel"]
    assert v["common_pixel_o_total"] == 26 * 95000
    assert v["viirs_calendar_shift"] > 0
    assert (a["date_selection_shift"] + v["sensor_shift_on_shared_dates"]
            + v["viirs_calendar_shift"]) == pytest.approx(diag["total_raw_gap_viirs_minus_aqua"], abs=3e-6)
    with pytest.raises(ValueError, match="Duplicate"):
        compute_matched_date_diagnostic(rows + rows[:1], **args)


class TestMissingDayGateIsComputed:
    """The gate counts must come from the rule, not from constants."""

    def _run(self, monkeypatch, dropped, aqua_target_rate):
        import science.methods.matched_date_experiment as mde

        monkeypatch.setattr(mde, "FROZEN_MISSING_DAY_PATTERNS", {"p": {"label": "p", "dropped_days": dropped}})
        # Prediction = VIIRS rate, with a fixed error allowance.
        monkeypatch.setattr(mde, "predict_from_spec", lambda _m, r, _u, _p: (r, 0.0, 0.001))
        case = {
            "case_id": "GAUL-3218:2024-06", "region_id": "GAUL-3218", "year": 2024, "month": 6,
            "observations": {"aqua_baseline_rate": 0.5, "aqua_target_rate": aqua_target_rate,
                             "viirs_target_rate": 1.2, "viirs_usable_fraction": 1.0},
        }
        out = mde.run_missing_day_stress_test(
            _synth_month_rows(2024, 6, set()), [case], {3218: 1.0}, {"GAUL-3218": {"abstention_z": 1.0}})
        row = out["by_pattern"]["p"]
        return row["third_eye_coverage_gate_withheld"], row["third_eye_false_verdicts_issued"]

    def test_one_missing_day_withholds(self, monkeypatch) -> None:
        assert self._run(monkeypatch, (12,), 1.2) == (1, 0)

    def test_complete_month_can_be_correct_or_false(self, monkeypatch) -> None:
        assert self._run(monkeypatch, (), 1.2) == (0, 0)
        # Aqua fell while the prediction rose: the counter must report the false verdict.
        assert self._run(monkeypatch, (), 0.1) == (0, 1)
