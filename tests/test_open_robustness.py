import json

import pytest

from benchmark.open_diagnostics import report as diagnostic_report
from benchmark.open_robustness import ROOT, analyze, report


def test_month_omissions_cover_eligible_cohort_once():
    out = report()
    omissions = out["leave_calendar_month_out"]
    assert len(omissions) == 37
    assert sum(row["removed_region_months"] for row in omissions) == 72
    assert out["paired_mae_gain"] == pytest.approx(0.0004274826)
    assert min(omissions, key=lambda row: row["mae_gain"])["omitted_month"] == "2025-06"
    assert max(omissions, key=lambda row: row["mae_gain"])["omitted_month"] == "2023-08"
    assert all(row["mae_gain"] > 0 for row in omissions)


def test_allowance_results_partition_the_fixed_reference():
    out = report()
    rows = out["allowance_stress"]
    assert out["decisive_reference_months"] == 48
    assert [row["issued"] for row in rows] == [45, 40, 38, 31, 28]
    for row in rows:
        assert row["issued"] == row["agrees"] + row["unsupported"] + row["reversed"]
        assert row["issued"] + row["withheld"] == 72
        assert row["eligible_coverage"] == pytest.approx(row["issued"] / 72, abs=1e-6)
    current = diagnostic_report()["decisions"]
    for row, method in [(rows[0], "ai_margin_only"), (rows[2], "ai_gated")]:
        expected = current[method]
        assert row["agrees"] == expected["agree"]
        for key in ("issued", "unsupported", "reversed"):
            assert row[key] == expected[key]


def test_duplicate_period_rejected():
    def load(name):
        return json.loads((ROOT / "benchmark" / name).read_text(encoding="utf-8"))

    cases = load("cases_open_dev_applicability.json")
    cases.append(next(case for case in cases if case["split"] == "open_applicability_2022_2025"
                      and case["paired_comparison_eligible"]))
    with pytest.raises(ValueError, match="duplicate"):
        analyze(cases, load("residual_model.json")["by_region"])
