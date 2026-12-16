"""Offline rehearsal only. Synthetic custodian and reference-blind prediction stage."""

import json
from calendar import monthrange
from collections import defaultdict
from datetime import datetime, timezone
from fractions import Fraction
from hashlib import sha256
from math import fsum, isfinite
from pathlib import Path

from benchmark.eligibility_audit import FOOTPRINTS, MONTHS, audit
from eval.baselines import predict_residual_ai_rate

ROOT = Path(__file__).resolve().parents[1]
TAU = Fraction(1, 100)
METHODS = ("raw_handover", "stage_a_point", "seasonal_ratio", "residual_ai")
PINNED = {
    "residual_model.json": "01c6a3d57493923dc9dfb36be3b0721c28756543cc7aaa0aecc41e90dfc6f095",
    "factor_registry.json": "09bc8fe3ca260433c2610326bbc0e7884fb22087160c1e9898eacea308ca8926",
    "independent_baselines.json": "bbb94989eff7724bd2cab2df630432104331106cf246f9307f4e49ba9632e95a",
}
FILES = ("benchmark/independent_scoring.py", "benchmark/eligibility_audit.py",
         "eval/baselines.py", "eval/metrics.py", "docs/UNSEEN_EVALUATION_PROTOCOL.md")


def _encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def digest(blob):
    return sha256(blob).hexdigest()


def _source_digest(raw):
    """Normalize only Git checkout line endings, never packet or lock bytes."""
    return digest(raw.replace(b"\r\n", b"\n"))


def _configuration():
    data = {}
    for name, expected in PINNED.items():
        raw = (ROOT / "benchmark" / name).read_bytes()
        if _source_digest(raw) != expected:
            raise ValueError(f"Frozen file mismatch: {name}")
        data[name] = json.loads(raw)
    return (data["residual_model.json"]["by_region"], data["factor_registry.json"]["by_region"],
            data["independent_baselines.json"])


def manifest():
    """Portable text identities for the rehearsal, not an external signature."""
    _configuration()
    files = {f"benchmark/{name}": value for name, value in PINNED.items()}
    files.update({name: _source_digest((ROOT / name).read_bytes()) for name in FILES})
    return {"scope": "synthetic-only", "source_hash": "SHA-256 CRLF to LF",
            "files": files, "tau": str(TAU), "z": 1}


def manifest_sha256():
    return digest(_encode(manifest()))


def _direction(effect, threshold):
    return int(effect > threshold) - int(effect < -threshold)


def _predict(config, region, period, d, o):
    models, factors, baselines = config
    year, month = map(int, period.split("-"))
    capacity = FOOTPRINTS[region] * monthrange(year, month)[1]
    if type(d) is not int or type(o) is not int or not 0 <= d <= o <= capacity or o == 0:
        raise ValueError("Invalid monthly VIIRS support")
    base = baselines[region][str(month)]
    baseline = Fraction(1000 * base["D"], base["O"])
    raw = 1000 * d / o
    model = models[region]
    # The model serializes its own base factor to eight decimal places.
    if model["abstention_z"] != 1 or model["a_h"] != round(factors[region]["full_training"], 8):
        raise ValueError("Frozen factor or threshold mismatch")
    residual, _, sigma = predict_residual_ai_rate(raw, o / capacity, (month - 0.5) / 12, model)
    rates = {"raw_handover": raw, "stage_a_point": raw * factors[region]["full_training"],
             "seasonal_ratio": raw * base["seasonal"], "residual_ai": residual}
    if any(type(x) not in (float, int) or not isfinite(x) or x < 0 for x in (*rates.values(), sigma)):
        raise ValueError("Invalid prediction")
    direction = _direction(Fraction(residual) - baseline, TAU + Fraction(sigma))
    return {"rates": rates, "baseline": float(baseline), "sigma": sigma, "direction": direction or None}


def _predictions(packet):
    if set(packet) != {"freeze", "eligible", "viirs"} or packet["freeze"] != digest(_encode(manifest())):
        raise ValueError("Freeze or prediction packet mismatch")
    eligible = packet["eligible"]
    planned = {f"{r}:{m}" for r in FOOTPRINTS for m in MONTHS}
    if set(eligible) != planned or not all(type(v) is bool for v in eligible.values()):
        raise ValueError("Invalid eligibility grid")
    expected = {key for key in planned if eligible[key]}
    if set(packet["viirs"]) != expected or len(expected) < 14:
        raise ValueError("Incomplete or infeasible prediction inputs")
    for r in FOOTPRINTS:
        # Six of ten distinct months necessarily span both five-month windows.
        if sum(eligible[f"{r}:{m}"] for m in MONTHS) < 6:
            raise ValueError("Infeasible regional cohort")
    config = _configuration()
    predictions = {}
    for key in sorted(expected):
        counts = packet["viirs"][key]
        if set(counts) != {"D", "O"}:
            raise ValueError("Expected VIIRS counts only")
        predictions[key] = _predict(config, *key.split(":"), counts["D"], counts["O"])
    return predictions


def lock_predictions(packet_bytes, *, expected_packet_sha256):
    """Run separately on the count-limited packet. Return immutable JSON bytes."""
    if digest(packet_bytes) != expected_packet_sha256:
        raise ValueError("Packet digest mismatch")
    packet = json.loads(packet_bytes)
    if packet_bytes != _encode(packet):
        raise ValueError("Noncanonical packet")
    table = _predictions(packet)
    return _encode({"packet_sha256": expected_packet_sha256, "predictions": table,
                    "locked_at": datetime.now(timezone.utc).isoformat()})


def _totals(rows, sensor, eligible):
    totals = defaultdict(lambda: {"D": 0, "O": 0})
    for row in rows:
        key = row["region"] + ":" + row["date"][:7]
        if row["sensor"] == sensor and eligible[key]:
            for name in ("D", "O"):
                totals[key][name] += row[name]
    return dict(totals)


class SyntheticCustodian:
    """One-shot rehearsal. Only the packet crosses to the predictor."""

    def __init__(self, rows, *, expected_manifest_sha256):
        self._manifest = manifest()
        if digest(_encode(self._manifest)) != expected_manifest_sha256:
            raise ValueError("Unexpected freeze")
        self._inventory = _encode(list(rows))
        self._inventory_digest = digest(self._inventory)
        records = json.loads(self._inventory)
        self._audit = audit(records)
        self._used = False
        self._packet = None
        if self._audit["floor_met"]:
            eligible = {r["region"] + ":" + r["month"]: r["eligible"] for r in self._audit["ledger"]}
            self._packet = _encode({"freeze": expected_manifest_sha256, "eligible": eligible,
                                    "viirs": _totals(records, "viirs", eligible)})
        self._prepared = datetime.now(timezone.utc)

    @property
    def feasibility(self):
        return json.loads(_encode(self._audit))

    @property
    def packet(self):
        if self._packet is None:
            raise ValueError("Feasibility floor failed")
        return self._packet

    def score(self, lock, *, expected_lock_sha256):
        if self._used:
            raise ValueError("Custodian run already consumed")
        self._used = True
        if digest(lock) != expected_lock_sha256:
            raise ValueError("Prediction lock digest mismatch")
        signed = json.loads(lock)
        if set(signed) != {"packet_sha256", "predictions", "locked_at"} or _encode(signed) != lock:
            raise ValueError("Invalid lock encoding")
        stamp = datetime.fromisoformat(signed["locked_at"])
        if stamp.tzinfo != timezone.utc or not self._prepared <= stamp <= datetime.now(timezone.utc):
            raise ValueError("Invalid lock timestamp")
        packet = json.loads(self.packet)
        if (signed["packet_sha256"] != digest(self.packet)
                or _encode(signed["predictions"]) != _encode(_predictions(packet))):
            raise ValueError("Prediction table mismatch")
        if digest(self._inventory) != self._inventory_digest:
            raise ValueError("Inventory changed")
        # No Aqua totals or reference rates are formed before the verified lock.
        targets = _totals(json.loads(self._inventory), "aqua", packet["eligible"])
        result = _evaluate(signed["predictions"], targets, _configuration()[2])
        return {"synthetic_only": True, "manifest": self._manifest, "audit": self.feasibility,
                "inventory_sha256": self._inventory_digest, "lock_sha256": expected_lock_sha256,
                "lock": signed, "scored_at": datetime.now(timezone.utc).isoformat(), **result}


def _ratio(n, d):
    return {"numerator": n, "denominator": d, "value": n / d if d else None}


def _delta(rows):
    return fsum(r["paired_loss"] for r in rows) / len(rows)


def _evaluate(predictions, targets, baselines):
    if predictions.keys() != targets.keys() or not targets:
        raise ValueError("Incomplete reference join")
    rows = []
    for key, p in predictions.items():
        region, month = key.split(":")
        base = baselines[region][str(int(month[-2:]))]
        aqua = Fraction(1000 * targets[key]["D"], targets[key]["O"])
        reference = _direction(aqua - Fraction(1000 * base["D"], base["O"]), TAU)
        losses = {m: abs(p["rates"][m] - float(aqua)) for m in METHODS}
        rows.append({"region": region, "month": month, "aqua_rate": float(aqua),
                     "absolute_errors": losses, "reference": reference, "issued": p["direction"],
                     "paired_loss": losses["residual_ai"] - losses["stage_a_point"]})
    mae = {m: fsum(r["absolute_errors"][m] for r in rows) / len(rows) for m in METHODS}
    delta = _delta(rows)
    issued = [r for r in rows if r["issued"] is not None]
    clear = sum(r["reference"] != 0 for r in rows)
    correct = sum(r["reference"] == r["issued"] for r in issued)
    directions = {
        "correct": correct, "unsupported": sum(r["reference"] == 0 for r in issued),
        "reversed": sum(r["reference"] == -r["issued"] for r in issued),
        "withheld_clear": sum(r["reference"] != 0 and r["issued"] is None for r in rows),
        "withheld_within_margin": sum(r["reference"] == 0 and r["issued"] is None for r in rows),
        "issued_over_eligible": _ratio(len(issued), len(rows)),
        "correct_over_issued": _ratio(correct, len(issued)),
        "correct_over_clear": _ratio(correct, clear),
    }
    sensitivity = []
    for i in range(0, len(MONTHS), 2):
        omitted = MONTHS[i:i + 2]
        kept = [row for row in rows if row["month"] not in omitted]
        change = _delta(kept)
        sensitivity.append({"omit": list(omitted), "remaining": len(kept), "delta": change,
                            "tie": change == 0, "sign_reversal": change * delta < 0})
    return {"months": rows, "mae": mae, "delta": delta,
            "relative_reduction": -delta / mae["stage_a_point"] if mae["stage_a_point"] else None,
            "regional_delta": {reg: _delta([r for r in rows if r["region"] == reg]) for reg in FOOTPRINTS},
            "directions": directions, "sensitivity": sensitivity}
