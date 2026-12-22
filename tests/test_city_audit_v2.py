import calendar
import json

import pytest

from benchmark import city_audit_v2 as version
from benchmark import city_uncertainty as experiment
from benchmark import rebuild_city_v2 as rebuild


def test_recompute_released_export():
    report = version.load()
    assert version.serialized(report) == version.BUNDLE.read_bytes().replace(b"\r\n", b"\n")
    stats = report["summary"]
    assert (stats["n_calibrated"], stats["n_raw_only"]) == (42, 20)
    assert stats["n_direction_scored"] == 2298 and stats["n_matched_direction"] == 1571
    assert stats["raw_only_direction"]["raw_handover"]["n"] == 727
    assert stats["direction"]["residual_ai"]["false_issued"] == 205
    assert all("baselines" not in c and "raw_only_reason" not in c for c in report["cities"])


@pytest.mark.parametrize("bad", ["id", "month", "label", "totals", "version", "coverage", "rate"])
def test_invalid_source_rejected(bad):
    data = version.load()
    c = data["cities"][0]
    rows = c["scored_months"]
    if bad == "id":
        c["city_id"] = "unknown"
    if bad == "month":
        rows[0]["ym"] = rows[1]["ym"]
    if bad == "label":
        rows[0]["reference"] = True
    if bad == "totals":
        data["summary"]["direction"]["residual_ai"]["issued"] += 1
    if bad == "version":
        c["checkpoint_schema_version"] = 1
    if bad == "coverage":
        c["n_unpaired_withheld"] += 1
    if bad == "rate":
        c["rate_mae"]["raw_handover"] = float("nan")
    with pytest.raises(ValueError):
        version.validate(data)


def test_v1_or_missing_inputs_cannot_replace_release(tmp_path):
    with pytest.raises(ValueError, match="17 open tiles"):
        rebuild.build(tmp_path)
    v1 = json.loads(version.audit.SOURCE.read_bytes())
    with pytest.raises(ValueError, match="Version"):
        rebuild.check_parity(v1, version.load())


def test_gate_excludes_current_year_and_future():
    history = [{"ym": f"2022-0{i}", "reference": 1, "raw": 1} for i in range(1, 6)]
    assert experiment._gate(history[:-1], "raw", 2023) == "sparse"
    history.extend({"ym": f"{year}-0{i}", "reference": -1, "raw": 1}
                   for year in (2023, 2024) for i in (1, 2))
    assert experiment._gate(history, "raw", 2023) is None
    assert experiment._gate(history, "raw", 2024) == "low_agreement"
    metrics = experiment.evaluate(version.load())["residual_ai"]["all"]
    assert metrics["n"] == 1193 and metrics["withheld"] == 301
    assert metrics["baseline_false"] == 149 and metrics["false"] == 40
    assert metrics["issued"] + metrics["withheld"] + metrics["within_margin"] == metrics["n"]


def test_training_allowance_only_uses_paired_training():
    rows = {f"{y}-{m:02}-{day:02}": dict(viirs_present=1, aqua_present=1,
                                          D_aqua=1, O_aqua=1000, D_viirs=3, O_viirs=1000)
            for y in (2016, 2017, 2018) for m in range(1, 13)
            for day in range(1, calendar.monthrange(y, m)[1] + 1)}
    city = {"city_id": "test", "tiles": ["t"]}
    tiles = {"t": (2, {"test": rows})}
    rows["2022-01-01"] = None
    assert experiment._training_allowance(tiles, city) == 2
    del rows["2016-02-29"]
    with pytest.raises(ValueError, match="Sparse"):
        experiment._training_allowance(tiles, city)


def test_training_allowance_pools_multi_tile_counts_and_is_target_invariant():
    rows_a, rows_b = {}, {}
    for y in (2016, 2017, 2018):
        for m in range(1, 13):
            for day in range(1, calendar.monthrange(y, m)[1] + 1):
                iso = f"{y}-{m:02}-{day:02}"
                rows_a[iso] = dict(viirs_present=1, aqua_present=1, D_aqua=1, O_aqua=500, D_viirs=4, O_viirs=500)
                rows_b[iso] = dict(viirs_present=1, aqua_present=1, D_aqua=1, O_aqua=1500, D_viirs=4, O_viirs=1500)
    city = {"city_id": "multi", "tiles": ["t1", "t2"]}
    tiles = {"t1": (2, {"multi": rows_a}), "t2": (2, {"multi": rows_b})}
    # Pooled across both tiles: Aqua rate = 2000/2000 = 1.0, VIIRS rate = 8000/2000 = 4.0 -> gap = 3.0.
    assert experiment._training_allowance(tiles, city) == pytest.approx(3.0)
    data = {
        "cities": [{
            "city_id": "multi", "status": "calibrated_local",
            "scored_months": [{"ym": "2022-01", "reference": 1, "raw_handover": 1, "stage_a_point": 1, "residual_ai": 1}],
        }],
    }
    discrepancies = {"multi": (0.02, {"2022-01": {"r_viirs": 0.025, "r_stage_a": 0.035, "r_ai": 0.05}})}
    evaluated = experiment.evaluate(data, discrepancies)
    assert evaluated["raw_handover"]["all"]["withheld"] == 1
    assert evaluated["stage_a_point"]["all"]["issued"] == 1
    assert evaluated["residual_ai"]["all"]["issued"] == 1
