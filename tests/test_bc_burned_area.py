"""Offline verification of BC Wildfire Service burned-area comparison and UI parity."""

import json
from pathlib import Path

from benchmark import bc_burned_area as bba

ROOT = Path(__file__).resolve().parents[1]


def test_bc_burned_area_snapshot_and_frontend_parity():
    rep = bba.report()
    ui = json.loads((ROOT / "frontend/src/content/bcBurnedArea.json").read_text(encoding="utf-8"))

    assert ui == rep
    assert rep["eligible_months"] == 35
    assert rep["paired_contrasts"] == 41
    assert rep["total_fires"] == 7173
    assert rep["null_size_fires"] == 0
    assert rep["total_burned_ha"] > 4_900_000
    for method_row in rep["summary_all"].values():
        assert sum(method_row.values()) == 41
    for method_row in rep["summary_peak_may_oct"].values():
        assert sum(method_row.values()) == rep["peak_season_contrasts"]
    for rho in rep["spearman_vs_burned_ha"].values():
        assert -1.0 <= rho <= 1.0
    for rho in rep["spearman_vs_ignition_counts"].values():
        assert -1.0 <= rho <= 1.0
