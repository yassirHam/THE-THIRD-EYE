"""Offline verification of CAL FIRE SRA monthly burned-acres comparison and UI parity."""

import json
from pathlib import Path

from benchmark import ca_burned_area as cba

ROOT = Path(__file__).resolve().parents[1]


def test_ca_burned_area_checksums_and_frontend_parity():
    rep = cba.report()
    ui = json.loads((ROOT / "frontend/src/content/caBurnedArea.json").read_text(encoding="utf-8"))

    assert ui == rep
    assert rep["eligible_months"] == 37
    assert rep["paired_contrasts"] == 45
    assert rep["annual_burned_acres"] == {
        "2022": 70933,
        "2023": 24971,
        "2024": 430791,
        "2025": 76997,
    }
    assert rep["total_burned_acres"] == 603692
    for row in rep["summary_all"].values():
        assert sum(row.values()) == 45
    for row in rep["summary_peak_may_oct"].values():
        assert sum(row.values()) == rep["peak_season_contrasts"]
    for rho in rep["spearman_vs_burned_acres"].values():
        assert -1.0 <= rho <= 1.0
    for rho in rep["spearman_vs_sra_counts"].values():
        assert -1.0 <= rho <= 1.0
