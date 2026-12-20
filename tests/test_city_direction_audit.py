import calendar
import json

import pytest

from benchmark import city_direction_audit as audit


def test_public_inventory_no_imputed_directions():
    report = audit.run_audit()
    s = report["summary"]
    assert (s["n_cities"], s["n_calibrated"], s["n_raw_only"]) == (62, 41, 21)
    assert (s["n_paired_eligible"], s["n_unpaired_withheld"]) == (2071, 905)
    assert s["n_calibrated_rate_months"] == 1377
    assert s["rate_mae"]["raw_handover"] == pytest.approx(0.01833534146)
    assert s["rate_mae"]["residual_ai"] == pytest.approx(0.02301692683)
    assert s["direction"] is None and s["n_direction_scored"] == 0
    for c in report["cities"]:
        assert c["direction"] is None and "lacks_local" in c["direction_reason"]
        assert (c["rate_mae"]["residual_ai"] is None) == (c["status"] == "raw_only")
    json.dumps(report, allow_nan=False)


def test_false_claims_are_not_misses_or_abstentions():
    m = audit._metrics([(1, -1), (0, -1), (1, 0), (-1, -1), (0, 0)])
    assert m["false_issued"] == 2
    assert m["missed_changes"] == m["opposite_reversals"] == m["unsupported_directional_claims"] == 1
    assert m["accuracy_issued"] == 1 / 3 and m["three_class_accuracy"] == 2 / 5
    assert m["uncertainty_withheld"] is None and m["within_margin"] == 2
    assert audit._metrics([(0, 0)])["accuracy_issued"] is None


def test_rounding_ambiguity_removes_same_month_for_every_method():
    row = {"ym": "2023-02", "elig": True, "r_aqua": .02, "r_viirs": 0, "r_stage_a": .01, "r_ai": .04}
    scored, reasons = audit._direction([row], {2: {"rate": .000004}}, True)
    assert not scored and reasons == {"2023-02": "rounding_ambiguous"}
    row["r_stage_a"] = .01001
    scored, _ = audit._direction([row], {2: {"rate": .000004}}, True)
    assert scored == [{"ym": "2023-02", "reference": 1, "raw_handover": 0, "stage_a_point": 1, "residual_ai": 1}]


def _dataset():
    city = json.loads(audit.SOURCE.read_text(encoding="utf8"))["cities"][0]
    rows = {}
    for y in (2016, 2017, 2018, 2022):
        for month in range(1, 7):
            for d in range(1, calendar.monthrange(y, month)[1] + 1):
                rows[f"{y}-{month:02}-{d:02}"] = {
                    "aqua_present": 1, "viirs_present": 1,
                    "D_aqua": int(d == 1) * (3 if y == 2022 else 1), "O_aqua": 900 if y == 2016 else 600,
                    "D_viirs": int(d == 1), "O_viirs": 1000,
                }
    return city, rows


@pytest.mark.parametrize("version", ["bare", 1, 2])
def test_reconstruct_builder_and_pooled_reference(tmp_path, version):
    city, rows = _dataset()
    tag, = city["tiles"]
    payload = {city["city_id"]: rows}
    if version != "bare":
        payload = {"checkpoint_schema_version": version, "tile_tag": tag, "cities": payload,
                   "aqua_dates_deduplicated": version == 2, "viirs_dates_deduplicated": True}
    path = tmp_path / f"{tag}.json"
    original = json.dumps(payload)
    path.write_text(original)
    report = audit._audit([city], tmp_path)
    assert path.read_text() == original and list(tmp_path.iterdir()) == [path]
    record, = report["cities"]
    assert record["status"] == "calibrated_local"
    assert record["baselines"][2]["rate"] == 3000 / (29 * 900 + 56 * 600)
    assert (1 in record["baselines"]) == (version == 2)
    assert record["n_paired_eligible"] == (6 if version == 2 else 5)
    assert record["n_direction_scored"] == record["n_paired_eligible"]
    assert set(record["direction"]) == set(audit.RATES)
    assert all(m["n"] == record["n_direction_scored"] for m in record["direction"].values())
    assert record["direction"] == report["summary"]["direction"]
    json.dumps(report, allow_nan=False)


def test_raw_only_partial_training_and_absent_tile(tmp_path):
    city, rows = _dataset()
    assert audit._audit([city], tmp_path)["summary"]["n_unavailable"] == 1
    for row in rows.values():
        row["D_viirs"] = 0
    del rows["2017-02-28"]
    path = tmp_path / (city["tiles"][0] + ".json")
    path.write_text(json.dumps({city["city_id"]: rows}))
    data = audit._audit([city], tmp_path)
    assert data["summary"]["raw_only_direction"]["raw_handover"]["n"] == 4
    assert data["summary"]["direction"] is None
    assert data["cities"][0]["excluded_months"]["2022-02"] == "incomplete_aqua_baseline"


def test_invalid_checkpoint_rejected(tmp_path):
    city, rows = _dataset()
    path = tmp_path / (city["tiles"][0] + ".json")
    path.write_text('{"city": {"2022-05-01": {}, "2022-05-01": {}}}')
    with pytest.raises(ValueError, match="Duplicate"):
        audit._audit([city], tmp_path)
    path.write_text(json.dumps({city["city_id"]: {"2015-01-01": {}}}))
    with pytest.raises(ValueError, match="open dates"):
        audit._audit([city], tmp_path)
    for invalid in (True, 0.5, -1, 5000):
        rows["2017-03-01"]["D_viirs"] = invalid
        path.write_text(json.dumps({city["city_id"]: rows}))
        with pytest.raises(ValueError, match="tile counts"):
            audit._audit([city], tmp_path)

