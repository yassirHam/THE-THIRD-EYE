import json

import pytest

from benchmark.open_diagnostics import ROOT, OPEN, _direction, _measure, diagnose, report


def test_frozen_tradeoffs():
    audit = report()
    assert audit["pooled"] == {
        "months": 72, "factor_mae": 0.00951598, "ai_mae": 0.0090885,
        "mae_reduction_pct": 4.49, "ai_closer": 48, "within_one_scale": 63,
    }
    assert audit["region_year"]["British Columbia 2024"]["mae_reduction_pct"] == -43.41
    assert audit["factor_scale_changes"] == 72
    assert audit["factor_decision_changes"] == 0
    assert audit["decisions"]["ai_margin_only"] == dict(issued=45, agree=42, unsupported=3, reversed=0)
    assert audit["decisions"]["ai_gated"] == dict(issued=38, agree=38, unsupported=0, reversed=0)
    assert audit["decisions"]["factor_shared_scale"]["agree"] == 36


def test_replay_matches_each_published_decision():
    data = ROOT / "benchmark"
    cases = json.loads((data / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    models = json.loads((data / "residual_model.json").read_text(encoding="utf-8"))["by_region"]
    bundle = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
    published = {c["case_id"]: c["predictions"]
                 for c in json.loads(bundle.read_text(encoding="utf-8"))["cases"]}
    eligible = [c for c in cases if c["split"] == OPEN and c["paired_comparison_eligible"]]
    for case in eligible:
        row = _measure(case, models[case["region_id"]])
        pred = published[case["case_id"]]
        assert row["ai_gated"] == (pred["residual_ai"]["direction"] or 0)
        assert row["factor_recomputed_scale"] == (pred["residual_ai_ablation"]["direction"] or 0)
    with pytest.raises(ValueError, match="duplicate"):
        diagnose(eligible + eligible[:1], models)
    with pytest.raises(ValueError, match="72 eligible"):
        diagnose(eligible[:-1], models)
    with pytest.raises(ValueError, match="Invalid"):
        diagnose([dict(eligible[0], year=2020)], models)


def test_margin_includes_boundary():
    assert _direction(0.01, 0.01) == _direction(-0.01, 0.01) == 0
