"""Turn a draft regional transfer protocol into a registered one.

Run it once per region, after review and before any daily observation is downloaded.
Every export carries the hash of the registered file, so a later edit makes its exports unusable.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from benchmark.run_regional_transfer import ROOT, file_digest

FROZEN = (
    "benchmark/residual_model.json",
    "benchmark/run_regional_transfer.py",
    "benchmark/run_sealed_transfer.py",
    "benchmark/regional_transfer_repair.py",
    "science/methods/residual_ai.py",
    "science/methods/masked_repair_benchmark.py",
    "pipeline/acquisition/regional_transfer_earthdata.py",
)


def register(path: Path, reviewer: str, commit: str, day: str) -> dict:
    protocol = json.loads(path.read_text(encoding="utf-8"))
    if protocol["registration"]["status"] != "draft":
        raise SystemExit(f"{path.name} is already registered. Do not change it.")
    if not reviewer.strip():
        raise SystemExit("Name the person who reviewed the protocol.")
    protocol["base_commit"] = commit
    protocol["registration"] = {"status": "registered", "registered_by": reviewer.strip(), "registered_on": day}
    protocol["frozen_inputs_sha256"] = {name: file_digest(ROOT / name) for name in FROZEN}
    path.write_text(json.dumps(protocol, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return protocol


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", type=Path)
    parser.add_argument("--reviewer", required=True, help="Reviewer name to publish in the protocol file.")
    args = parser.parse_args()

    def git(*command: str) -> str:
        return subprocess.run(["git", *command], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()

    if git("status", "--porcelain", "--", *FROZEN, str(args.protocol.resolve())):
        raise SystemExit("Commit the protocol and the frozen code first.")
    register(args.protocol, args.reviewer, git("rev-parse", "HEAD"), datetime.now(timezone.utc).date().isoformat())
    print(f"Registered {args.protocol.name}, sha256 {file_digest(args.protocol)}. Commit and push this file now.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
