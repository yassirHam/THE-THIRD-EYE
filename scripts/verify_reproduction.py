"""One-command clean-environment reproduction & verification report generator for THE THIRD EYE.

Recomputes and verifies all public zero-credential artifacts, SHA-256 fingerprints,
exploratory fragility validation, decision-cost sensitivity, and unit tests, then emits a
structured verification report (JSON + Markdown).

Note: Running this script inside the author's environment constitutes an internal
clean-environment engineering check, not an external independent reproduction.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

KEY_ARTIFACTS = [
    "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json",
    "benchmark/residual_model.json",
    "benchmark/factor_registry.json",
    "eval/sealed_2020_2021/sealed_manifest.json",
    "eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json",
    "frontend/src/content/counterfactualEvidence.json",
    "frontend/src/content/fragilityValidation.json",
    "frontend/src/content/decisionCostSensitivity.json",
    "frontend/src/content/regimeHarmonizer.json",
]

STEPS: list[tuple[str, list[str]]] = [
    ("open_benchmark_check", [sys.executable, "benchmark/run_benchmark.py", "--check"]),
    ("risk_coverage_check", [sys.executable, "benchmark/run_risk_coverage.py", "--check"]),
    ("counterfactual_stability_tests", [sys.executable, "-m", "pytest", "-q", "tests/test_counterfactual_stability.py"]),
    ("fragility_validation_tests", [sys.executable, "-m", "pytest", "-q", "tests/test_fragility_validation.py"]),
    ("decision_cost_sensitivity_tests", [sys.executable, "-m", "pytest", "-q", "tests/test_decision_cost_sensitivity.py"]),
    ("regime_harmonizer_tests", [sys.executable, "-m", "pytest", "-q", "tests/test_regime_adaptive_harmonizer.py"]),
    ("core_ieee_and_eval_tests", [
        sys.executable, "-m", "pytest", "-q",
        "tests/test_ieee_summary.py",
        "eval/test_eval_harness.py",
        "tests/test_risk_coverage_and_equal_budget.py",
        "tests/test_aggregate_pilot_results.py",
    ]),
    ("ieee_readiness_validator", [sys.executable, "docs/submission/check_submission_readiness.py"]),
]


def _sha256(path: Path) -> str | None:
    if not path.exists():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _git_head() -> str:
    try:
        out = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True, stderr=subprocess.DEVNULL)
        return out.strip()
    except Exception:
        return "unknown"


def main() -> int:
    parser = argparse.ArgumentParser(description="Run zero-credential reproduction verification and write a report.")
    parser.add_argument("--out-dir", type=Path, default=None, help="Optional directory to write reproduction_report.json and .md")
    parser.add_argument("--reviewer", type=str, default="internal-author-check", help="Reviewer label (e.g., external reviewer name or internal-author-check)")
    args = parser.parse_args()

    results = []
    all_ok = True
    for name, cmd in STEPS:
        t0 = time.perf_counter()
        proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
        elapsed = round(time.perf_counter() - t0, 2)
        ok = proc.returncode == 0
        if not ok:
            all_ok = False
        tail = (proc.stdout + "\n" + proc.stderr).strip().splitlines()[-3:]
        results.append({
            "step": name,
            "command": " ".join(cmd),
            "passed": ok,
            "returncode": proc.returncode,
            "seconds": elapsed,
            "tail": tail,
        })
        status = "PASS" if ok else "FAIL"
        print(f"[{status}] {name} ({elapsed}s)")

    hashes = {rel: _sha256(ROOT / rel) for rel in KEY_ARTIFACTS}
    report = {
        "schema_version": "the-third-eye.reproduction-report.v1",
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "reviewer": args.reviewer,
        "git_head": _git_head(),
        "python_version": platform.python_version(),
        "platform": platform.platform(),
        "all_passed": all_ok,
        "artifact_sha256": hashes,
        "steps": results,
    }

    if args.out_dir:
        args.out_dir.mkdir(parents=True, exist_ok=True)
        (args.out_dir / "reproduction_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        md_lines = [
            "# THE THIRD EYE — Reproduction Verification Report",
            "",
            f"- **Generated (UTC):** `{report['generated_at_utc']}`",
            f"- **Reviewer label:** `{report['reviewer']}`",
            f"- **Git HEAD:** `{report['git_head']}`",
            f"- **Python / OS:** `{report['python_version']}` · `{report['platform']}`",
            f"- **Overall result:** `{'ALL PASSED' if all_ok else 'FAILED'}`",
            "",
            "## Verification Steps",
            "| Step | Result | Duration (s) |",
            "|---|---|---:|",
            *[f"| `{r['step']}` | `{'PASS' if r['passed'] else 'FAIL'}` | {r['seconds']} |" for r in results],
            "",
            "## Verified Artifact SHA-256 Fingerprints",
            "| Artifact | SHA-256 (prefix) |",
            "|---|---|",
            *[f"| `{k}` | `{(v or 'MISSING')[:16]}` |" for k, v in hashes.items()],
            "",
        ]
        (args.out_dir / "reproduction_report.md").write_text("\n".join(md_lines), encoding="utf-8")

    print(f"\nOverall reproduction verification: {'ALL PASSED' if all_ok else 'FAILED'}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
