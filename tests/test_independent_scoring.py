import json
from fractions import Fraction

import pytest

from benchmark import independent_scoring as s
from benchmark.adaptive_replay import OPEN, SOURCE
from benchmark.eligibility_audit import DATES, FOOTPRINTS, PRODUCTS, REVISION, synthetic_digest


@pytest.fixture
def rows():
    return [{"region": r, "sensor": sensor, "date": day, "revision": REVISION,
             "product": product, "footprint": size,
             "footprint_sha256": synthetic_digest("geometry", r),
             "file_sha256": synthetic_digest("file", r, sensor, day),
             "archive_status": "present", "present": True,
             "D": (10 if sensor == "viirs" else 20), "O": size // 2, "P": size}
            for r, size in FOOTPRINTS.items() for sensor, product in PRODUCTS.items() for day in DATES]


def prepare(rows):
    return s.SyntheticCustodian(rows, expected_manifest_sha256=s.manifest_sha256())


def lock(run):
    return s.lock_predictions(run.packet, expected_packet_sha256=s.digest(run.packet))


def test_portable_source_hashes_leave_custody_bytes_strict(monkeypatch):
    original = s.Path.read_bytes
    expected = s.manifest_sha256()
    for ending in (b"\n", b"\r\n"):
        def read_checkout(path):
            return original(path).replace(b"\r\n", b"\n").replace(b"\n", ending)

        monkeypatch.setattr(s.Path, "read_bytes", read_checkout)
        assert s.manifest_sha256() == expected
    assert s.digest(b"a\r\nb") != s.digest(b"a\nb")


@pytest.mark.parametrize("name", list(s.PINNED))
def test_detect_real_parameter_drift(monkeypatch, name):
    original = s.Path.read_bytes

    def read_changed(path):
        return original(path) + (b" " if path.name == name else b"")

    monkeypatch.setattr(s.Path, "read_bytes", read_changed)
    with pytest.raises(ValueError, match="Frozen file"):
        s.manifest()


def test_open_prediction_parity():
    public = json.loads(SOURCE.read_text(encoding="utf-8"))
    config = s._configuration()
    seen = set()
    for c in public["cases"]:
        if c["split"] != OPEN:
            continue
        obs = c["observations"]
        region, period = c["case_id"].split(":")
        base = config[2][region][str(c["month"])]
        assert (base["D"], base["O"]) == (obs["aqua_baseline_d"], obs["aqua_baseline_o"])
        assert base["seasonal"] == public["seasonal_ratio_factors_by_region"][region]["factors_by_month"][str(c["month"])]
        if not c["paired_comparison_eligible"]:
            continue
        p = s._predict(config, region, period, obs["viirs_target_d"], obs["viirs_target_o"])
        for m in s.METHODS:
            assert round(p["rates"][m], 6) == c["predictions"][m]["target_rate"]
            assert round(p["rates"][m] - p["baseline"], 6) == c["predictions"][m]["effect"]
        assert p["direction"] == c["predictions"]["residual_ai"]["direction"]
        assert round(p["sigma"], 6) == c["predictions"]["residual_ai"]["sigma_hat"]
        seen.add(c["case_id"])
    assert len(seen) == 72


def test_blind_packet_and_one_join(rows):
    run = prepare(rows)
    for row in rows:
        if row["sensor"] == "aqua":
            row["D"] *= 3
    other = prepare(rows)
    assert run.packet == other.packet
    assert set(json.loads(run.packet)) == {"freeze", "eligible", "viirs"}
    blob = lock(run)
    assert json.loads(blob)["predictions"] == json.loads(lock(other))["predictions"]
    result = run.score(blob, expected_lock_sha256=s.digest(blob))
    assert result["synthetic_only"]
    assert len(result["months"]) == 20
    assert result["months"][0]["aqua_rate"] == 1000 * 20 / (473731 // 2)
    assert result["delta"] == pytest.approx(result["mae"]["residual_ai"] - result["mae"]["stage_a_point"])
    assert result["relative_reduction"] == pytest.approx(-result["delta"] / result["mae"]["stage_a_point"])
    assert set(result["regional_delta"]) == set(FOOTPRINTS)
    assert len(result["sensitivity"]) == 5
    assert all(x["remaining"] == 16 for x in result["sensitivity"])
    with pytest.raises(ValueError, match="consumed"):
        run.score(blob, expected_lock_sha256=s.digest(blob))


def test_exclusions_and_floor(rows):
    rows[0].update(present=False, archive_status="absent", D=None, O=None, P=None, file_sha256=None)
    run = prepare(rows)
    assert len(json.loads(run.packet)["viirs"]) == 19
    blob = lock(run)
    out = run.score(blob, expected_lock_sha256=s.digest(blob))
    assert len(out["months"]) == 19 and len(out["audit"]["ledger"]) == 20
    assert "GAUL-3218:2026-01" not in out["lock"]["predictions"]
    for row in rows:
        if row["sensor"] == "viirs":
            row["O"] = row["D"] = 0
    blocked = prepare(rows)
    assert not blocked.feasibility["floor_met"]
    with pytest.raises(ValueError, match="floor"):
        lock(blocked)


@pytest.mark.parametrize("field", ["region", "date", "product", "file_sha256"])
def test_invalid_inventory_stops(rows, field):
    rows[0][field] = "wrong"
    with pytest.raises(ValueError):
        prepare(rows)


def test_freeze_mismatch(rows, monkeypatch):
    with pytest.raises(ValueError, match="freeze"):
        s.SyntheticCustodian(rows, expected_manifest_sha256="wrong")
    run = prepare(rows)
    blob = lock(run)
    monkeypatch.setitem(s.PINNED, "residual_model.json", "0" * 64)
    with pytest.raises(ValueError, match="Frozen file"):
        run.score(blob, expected_lock_sha256=s.digest(blob))


def test_wrong_digests_or_unexpected_target(rows):
    run = prepare(rows)
    with pytest.raises(ValueError, match="Packet digest"):
        s.lock_predictions(run.packet, expected_packet_sha256="wrong")
    packet = json.loads(run.packet)
    packet["aqua"] = {}
    raw = s._encode(packet)
    with pytest.raises(ValueError, match="packet mismatch"):
        s.lock_predictions(raw, expected_packet_sha256=s.digest(raw))
    with pytest.raises(ValueError, match="lock digest"):
        run.score(lock(run), expected_lock_sha256="wrong")


@pytest.mark.parametrize("tamper", ["drop", "edit", "timestamp", "packet"])
def test_tampered_lock_even_after_rehash(rows, tamper):
    run = prepare(rows)
    table = json.loads(lock(run))
    if tamper == "drop":
        table["predictions"].popitem()
    elif tamper == "edit":
        table["predictions"]["GAUL-3218:2026-01"]["rates"]["residual_ai"] += 0.001
    elif tamper == "timestamp":
        table["locked_at"] = "2020-01-01T00:00:00+00:00"
    else:
        table["packet_sha256"] = "bad"
    blob = s._encode(table)
    with pytest.raises(ValueError, match="timestamp|table mismatch"):
        run.score(blob, expected_lock_sha256=s.digest(blob))


def test_nonfinite_prediction_never_locks(rows, monkeypatch):
    run = prepare(rows)
    monkeypatch.setattr(s, "predict_residual_ai_rate", lambda *args: (float("nan"), 0, 0.01))
    with pytest.raises(ValueError, match="Invalid prediction"):
        lock(run)


def test_equality_abstains_and_zero_denominators_are_undefined():
    threshold = s.TAU + Fraction(1, 100)
    assert s._direction(threshold, threshold) == s._direction(-threshold, threshold) == 0
    assert s._direction(threshold + Fraction(1, 10**15), threshold) == 1
    assert s._ratio(0, 0)["value"] is None
    with pytest.raises(ValueError, match="reference join"):
        s._evaluate({}, {"unexpected": {}}, {})


def test_tie_zero_mae_and_reversal():
    baselines, targets, predictions = {}, {}, {}
    for reg in FOOTPRINTS:
        baselines[reg] = {}
        for i, m in enumerate(s.MONTHS, 1):
            key = reg + ":" + m
            baselines[reg][str(i)] = targets[key] = {"D": 0, "O": 1}
            predictions[key] = {"rates": dict.fromkeys(s.METHODS, 0), "direction": None}
    out = s._evaluate(predictions, targets, baselines)
    assert out["relative_reduction"] is None and out["delta"] == 0
    assert out["directions"]["withheld_within_margin"] == 20
    assert out["directions"]["correct_over_issued"]["value"] is None
    assert out["directions"]["correct_over_clear"]["value"] is None
    assert all(x["tie"] for x in out["sensitivity"])
    predictions["GAUL-3218:2026-01"]["rates"]["residual_ai"] = 2
    predictions["GAUL-826:2026-03"]["rates"]["stage_a_point"] = 1
    out = s._evaluate(predictions, targets, baselines)
    assert out["delta"] == 0.05 and out["sensitivity"][0]["sign_reversal"]
    assert out["sensitivity"][0]["delta"] == -1 / 16


def test_direction_classes_and_unequal_support():
    baselines, targets, predictions = {}, {}, {}
    for reg in FOOTPRINTS:
        baselines[reg] = {}
        for i, m in enumerate(s.MONTHS, 1):
            key = reg + ":" + m
            baselines[reg][str(i)] = {"D": 1, "O": 100000}
            targets[key] = {"D": 1 if i < 3 else 4, "O": 50000}
            predictions[key] = {"rates": dict.fromkeys(s.METHODS, 0),
                                "direction": {1: 1, 3: -1, 4: 1}.get(i)}
    decisions = s._evaluate(predictions, targets, baselines)["directions"]
    assert decisions["unsupported"] == decisions["reversed"] == decisions["correct"] == 2
    assert decisions["withheld_clear"] == 12 and decisions["withheld_within_margin"] == 2
    assert decisions["issued_over_eligible"] == s._ratio(6, 20)
    assert decisions["correct_over_issued"] == s._ratio(2, 6)
    assert decisions["correct_over_clear"] == s._ratio(2, 16)
