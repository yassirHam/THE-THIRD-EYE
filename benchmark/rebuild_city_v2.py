"""Rebuild V2 from open per-tile checkpoints only after full Colab parity."""
import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from benchmark import city_direction_audit as audit, regime_adaptive_harmonizer as regime
from benchmark.city_audit_v2 import load, require, serialized, validate

SUMMARY = "global_cities_summary_v2.json"
MANIFEST = "manifest_v2.json"
REGIME = regime.FRONTEND_OUT.with_name("regimeHarmonizerV2.json")


def harmonizer(payload):
    data = regime.analyze(payload, json.loads(regime.BENCHMARK_PATH.read_bytes()),
                          json.loads(regime.MODEL_PATH.read_bytes()))
    result = regime.frontend_summary(data)
    result["all_geographies"] = result.pop("all_43")
    result["cities"] = result.pop("cities_41")
    result["scope"] = (f"Retrospective diagnostic across {len(data['geographies'])} calibrated geographies. "
                       "The rule uses 2016–2018 fold summaries and was designed after examining "
                       "open results. Production models remain unchanged.")
    return result


def check_parity(payload, verified):
    records = {c["city_id"]: c for c in payload["cities"]}
    require(len(records) == len(payload["cities"]) == len(verified["cities"]), "Incomplete inventory")
    for city in verified["cities"]:
        cid = city["city_id"]
        record = records[cid]
        require(record["checkpoint_schema_version"] == 2 and record["status"] == city["status"],
                f"Version or status mismatch {cid}")
        checked = audit._city(record, None)
        require(checked["rate_mae"] == city["rate_mae"], f"MAE mismatch {cid}")
        eligible = {r["ym"] for r in record["monthly_2022_2025"] if r["elig"]}
        require(eligible == {r["ym"] for r in city["scored_months"]}, f"Month mismatch {cid}")


def build(ckpt_dir):
    verified = load()
    registry = {c["city_id"]: c for c in json.loads(audit.SOURCE.read_bytes())["cities"]}
    tags = {tag for c in registry.values() for tag in c["tiles"]}
    require({p.stem for p in ckpt_dir.glob("h??v??.json")} == tags, "Expected exactly the 17 open tiles")
    for tag in tags:
        version, cities = audit._load_tile(ckpt_dir / f"{tag}.json")
        require(version == 2 and set(cities) == {cid for cid, c in registry.items() if tag in c["tiles"]},
                f"Invalid V2 inventory {tag}")
    local = audit.run_audit(ckpt_dir)
    require(validate(local) == verified, "Reconstructed directions or rates differ from the Colab export")
    with TemporaryDirectory() as temp:
        manifest = audit.builder.build_global_cities_artifact(
            ckpt_dir, registry_override=registry, bundle_out=Path(temp), public_out=Path(temp))
        payload = json.loads((Path(temp) / "global_cities_summary.json").read_bytes())
    check_parity(payload, verified)
    # Omit wall-clock time so identical inputs produce byte-identical files.
    payload.pop("generated_at_utc")
    manifest.pop("generated_at_utc")
    raw = serialized(payload).rstrip(b"\n")
    manifest.update(artifact=SUMMARY, bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
                    audit_sha256=hashlib.sha256(serialized(verified)).hexdigest())
    return {SUMMARY: raw, MANIFEST: serialized(manifest)}, serialized(harmonizer(payload))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ckpt-dir", type=Path, required=True)
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    files, report = build(args.ckpt_dir)
    if args.publish:
        for root in (audit.builder.DEFAULT_BUNDLE_OUT, audit.builder.DEFAULT_PUBLIC_OUT):
            for name, raw in files.items():
                (root / name).write_bytes(raw)
        REGIME.write_bytes(report)
    print(files[MANIFEST].decode())


if __name__ == "__main__":
    main()
