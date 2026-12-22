"""Validate and reproduce the versioned open city audit without modifying V1."""
import argparse
import hashlib
import json
import math
from pathlib import Path

from benchmark import city_direction_audit as audit

NAME = "city_direction_audit_open_v2.json"
PUBLIC = audit.builder.DEFAULT_PUBLIC_OUT / NAME
BUNDLE = audit.builder.DEFAULT_BUNDLE_OUT / NAME
PUBLIC_SHA = "052a1cbeb1466e56e563b9388a9bb7a3666cb8fdc0f14003765f704c4d0fa7ca"
EXPORT_SHA = "551ae08a15fb055a044a7e4978988caa9697874d0c625deb8a9bb49cc79592bb"


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def _validate_city(c, meta):
    cid = meta["city_id"]
    require(all(c[k] == meta[k] for k in ("city_id", "name", "country")), f"Invalid identity {cid}")
    calibrated = c["status"] == "calibrated_local"
    require(c["status"] in ("calibrated_local", "raw_only") and c["checkpoint_schema_version"] == 2,
            f"Invalid status or version {cid}")
    require(c["n_training_months"] == (36 if calibrated else None), f"Unexpected training support {cid}")
    rows = c["scored_months"]
    excluded = c["excluded_months"]
    months = {r["ym"] for r in rows}
    require(len(months) == len(rows) and not months.intersection(excluded)
            and months.union(excluded) == audit.MONTHS and all(v == "unpaired" for v in excluded.values()),
            f"Invalid open month inventory {cid}")
    require(c["n_paired_eligible"] == c["n_direction_scored"] == len(rows)
            and c["n_unpaired_withheld"] == len(excluded) and c["direction_reason"] is None,
            f"Inconsistent coverage {cid}")
    labels = {"reference", *(audit.RATES if calibrated else ["raw_handover"])}
    for row in rows:
        require(set(row) == labels | {"ym"} and all(
            type(row[k]) is int and row[k] in (-1, 0, 1) for k in labels), f"Invalid labels {cid}")
    rates = c["rate_mae"]
    require(rates.keys() == audit.MAE.keys(), f"Unexpected methods {cid}")
    for k, v in rates.items():
        expected = calibrated or k == "raw_handover"
        require((type(v) in (float, int) and math.isfinite(v) and v >= 0) if expected else v is None,
                f"Invalid MAE {cid}")
    stats = audit._summarize(rows)
    require(stats == c["direction"], f"Direction totals disagree {cid}")
    # Strict public whitelist. Do not copy input paths, free text or private checkpoint metadata.
    return {**{k: c[k] for k in ("city_id", "name", "country", "status", "checkpoint_schema_version",
                                 "n_paired_eligible", "n_unpaired_withheld", "n_direction_scored",
                                 "n_training_months", "rate_mae", "direction_reason")},
            "direction": stats, "scored_months": sorted(rows, key=lambda r: r["ym"]),
            "excluded_months": excluded}


def validate(data):
    registry = json.loads(audit.SOURCE.read_text(encoding="utf8"))["cities"]
    records = {c["city_id"]: c for c in data["cities"]}
    require(data["scope"] == "retrospective_city_boxes" and data["source"] == "local_open_checkpoints"
            and data["tau"] == audit.TAU, "Wrong audit scope")
    require(len(records) == len(data["cities"]) == len(registry) == 62
            and records.keys() == {m["city_id"] for m in registry}, "Wrong city inventory")
    cities = [_validate_city(records[m["city_id"]], m) for m in registry]
    summary = audit.summarize_cities(cities)
    require(summary == data["summary"], "Aggregate metrics disagree")
    return {"scope": data["scope"], "source": data["source"], "tau": audit.TAU,
            "source_sha256": EXPORT_SHA, "schema_version": 2, "summary": summary, "cities": cities}


def serialized(data):
    return (json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode()


def load():
    raw = PUBLIC.read_bytes().replace(b"\r\n", b"\n")
    require(hashlib.sha256(raw).hexdigest() == PUBLIC_SHA, "Unexpected V2 public audit digest")
    data = json.loads(raw, object_pairs_hook=audit._unique)
    require(data == validate(data), "Unexpected public audit contents")
    return data


def publish(source):
    raw = Path(source).read_bytes()
    require(hashlib.sha256(raw).hexdigest() == EXPORT_SHA, "Expected original open V2 Colab export")
    result = validate(json.loads(raw, object_pairs_hook=audit._unique))
    for target in (BUNDLE, PUBLIC):
        target.write_bytes(serialized(result))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", type=Path, help="original verified Colab audit")
    args = parser.parse_args()
    if args.publish:
        publish(args.publish)
    require(serialized(load()) == BUNDLE.read_bytes().replace(b"\r\n", b"\n"), "Bundle differs")
    print("V2 city audit verified")
