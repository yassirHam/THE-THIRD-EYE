"""Run the sealed 2020-2021 test of a registered region, once, after its open report is published.

The order is fixed: register, download and score 2022-2025, commit that report, and only then
download 2020-2021. The model is fitted again on the same 2016-2018 tables and must come out
identical to the published one, so nothing can be adjusted between the two tests.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

from benchmark.run_regional_transfer import ROOT, file_digest, read_daily, run


def report_name(prefix: str, sealed: bool = False) -> str:
    return f"benchmark/regional_transfer_{prefix}{'_sealed_2020_2021' if sealed else ''}.json"


def committed(name: str) -> bytes | None:
    """The file as committed, or None. A report that exists only on someone's computer does not count."""
    found = subprocess.run(["git", "show", f"HEAD:{name}"], cwd=ROOT, capture_output=True)
    return found.stdout if found.returncode == 0 else None


def published_open_report(protocol: dict, protocol_hash: str, prefix: str) -> dict:
    """Return the committed open report, or stop. Called before any sealed day is downloaded or read."""
    if "sealed_test" not in protocol:
        raise SystemExit("This protocol has no sealed test. 2020 and 2021 stay closed.")
    if protocol.get("registration", {}).get("status") != "registered":
        raise SystemExit("This protocol is a draft. 2020 and 2021 stay closed.")
    raw = committed(report_name(prefix))
    if raw is None:
        raise SystemExit(f"Commit the open report {report_name(prefix)} first. 2020 and 2021 stay closed.")
    report = json.loads(raw)
    if report["protocol_sha256"] != protocol_hash:
        raise SystemExit("The open report was made with another version of the protocol. 2020 and 2021 stay closed.")
    if report["status"] != "evaluated":
        raise SystemExit("The open years did not qualify, so the sealed test is not run. 2020 and 2021 stay closed.")
    if committed(report_name(prefix, sealed=True)) is not None:
        raise SystemExit("The sealed test of this region is already published. It runs once.")
    return report


def sealed_run(training: list[Path], sealed: list[Path], protocol: dict, protocol_hash: str,
               donors: list[dict], open_report: dict) -> dict:
    for path in training:
        if open_report["source_sha256"].get(path.name) != file_digest(path):
            raise SystemExit(f"{path.name} is not the training table used in the open report.")
    rules = protocol["sealed_test"]
    view = {
        **protocol, "evaluation_years": rules["years"],
        "min_eligible_evaluation_months": rules["min_eligible_months"],
        "min_evaluation_years_with_eligible_months": rules["min_years_with_eligible_months"],
    }
    daily, footprint, acquisition = read_daily([*training, *sealed], view, protocol_hash)
    if footprint != open_report["footprint_cells"] or acquisition != open_report["acquisition_route"]:
        raise SystemExit("The sealed tables do not match the open study area or download route.")
    result = run(daily, footprint, view, donors, with_repair=False)
    if result["status"] == "evaluated":
        # Through JSON, so both sides have the same number and key types.
        if json.loads(json.dumps(result["local_model"])) != open_report["local_model"]:
            raise SystemExit("The model differs from the published one. The sealed test is not scored.")
        for summary in result["methods"].values():
            # Two years are too few to resample by year.
            del summary["intervals_95"]
        del result["evidence_card"]
        result["primary_method"] = (
            rules["primary_method"] if rules["primary_method"] in result["methods"] else rules["fallback_method"]
        )
    result.update(split="sealed_2020_2021", acquisition_route=acquisition,
                  source_sha256={path.name: file_digest(path) for path in [*training, *sealed]})
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--protocol", type=Path, required=True)
    parser.add_argument("--prefix", required=True, choices=("portugal", "greece"))
    parser.add_argument("--tables", type=Path, required=True, help="Folder that holds the yearly tables.")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        raise SystemExit(f"{args.out} exists. The sealed test runs once.")
    protocol = json.loads(args.protocol.read_text(encoding="utf-8"))
    protocol_hash = file_digest(args.protocol)
    open_report = published_open_report(protocol, protocol_hash, args.prefix)
    for name, digest in protocol["frozen_inputs_sha256"].items():
        if file_digest(ROOT / name) != digest:
            raise SystemExit(f"Frozen input changed: {name}")
    models = json.loads((ROOT / "benchmark" / "residual_model.json").read_text(encoding="utf-8"))
    donors = [models["by_region"][region] for region in protocol["shared_donor_ids"]]

    def tables(years: list[int]) -> list[Path]:
        return [args.tables / f"{args.prefix}_daily_{year}.csv" for year in years]

    result = sealed_run(tables(protocol["training_years"]), tables(protocol["sealed_test"]["years"]),
                        protocol, protocol_hash, donors, open_report)
    result.update(protocol_version=protocol["protocol_version"], protocol_sha256=protocol_hash)
    args.out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Sealed test {result['status']}: {result['eligible_evaluation_months']} complete months. {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
