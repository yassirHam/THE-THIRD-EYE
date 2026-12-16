"""Check uncertaintyValidation.json against the retrospective uncertainty diagnostics."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_uncertainty_validation_json_matches_diagnostics():
    from benchmark import monthly_uncertainty, uncertainty_correction
    from science.methods import nested_uncertainty

    ui = json.loads((ROOT / "frontend/src/content/uncertaintyValidation.json").read_text(encoding="utf-8"))
    monthly = monthly_uncertainty.report()
    correction = uncertainty_correction.report()
    nested = nested_uncertainty.report()

    assert ui["months"] == monthly["pooled"]["published_scale"]["months"] == 54

    assert len(ui["reliability"]) == len(monthly["reliability"]) == 3
    for row, src in zip(ui["reliability"], monthly["reliability"], strict=True):
        assert row["nominal_pct"] == round(src["nominal"] * 100)
        assert row["absolute_covered"] == src["covered"]["absolute"]
        assert row["scaled_covered"] == src["covered"]["scaled"]
        assert row["absolute_pct"] == round(src["empirical"]["absolute"] * 100, 1)
        assert row["scaled_pct"] == round(src["empirical"]["scaled"] * 100, 1)

    sources = {
        "Fixed margin (0.010)": monthly["pooled"]["fixed"],
        "Published learned scale (frozen)": monthly["pooled"]["published_scale"],
        "Nested LOYO (leakage removed)": nested["combined"]["pooled"]["nested"],
        "Prior monthly absolute errors (80%)": monthly["pooled"]["absolute"],
        "Prior monthly scaled errors (80%)": monthly["pooled"]["scaled"],
        "Combined nested + conservative (80%)": nested["combined"]["pooled"]["combined"],
    }
    assert [m["label"] for m in ui["methods"]] == list(sources.keys())
    for row in ui["methods"]:
        src = sources[row["label"]]
        assert row["covered"] == src["covered"]
        assert row["mean_half_width"] == round(src["mean_half_width"], 6)
        assert row["mean_interval_score"] == round(src["mean_interval_score"], 6)
        assert row["issued"] == src["issued"]
        assert row["correct"] == src["correct"]
        assert row["incorrect"] == src["unsupported"] + src["reversed"]

    for yr in ui["published_by_year"]:
        src = monthly["published_by_year"][yr["year"]]
        assert yr["months"] == src["months"]
        assert yr["covered"] == src["covered"]
        assert yr["pct"] == round(src["empirical_coverage"] * 100, 1)

    c25 = ui["conservative_2025"]
    src25 = correction["by_year"]["2025"]
    assert c25["months"] == src25["published"]["months"] == src25["candidate"]["months"]
    assert c25["published_covered"] == src25["published"]["covered"]
    assert c25["candidate_covered"] == src25["candidate"]["covered"]
    assert c25["published_score"] == round(src25["published"]["mean_interval_score"], 6)
    assert c25["candidate_score"] == round(src25["candidate"]["mean_interval_score"], 6)
