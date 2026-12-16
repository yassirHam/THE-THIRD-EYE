"""Check public IEEE submission evidence. Historical NASA checks live in check_nasa_readiness.py."""

import argparse
import subprocess
import sys

from check_nasa_readiness import ROOT, SUBMISSION_DIR, Report, check_links, check_secrets


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--online", action="store_true", help="Also check external links")
    args = parser.parse_args()
    docs = [ROOT / "README.md", ROOT / "SECURITY.md", ROOT / "docs/README.md",
            ROOT / "docs/TEAM.md", ROOT / "docs/RELATED_WORK.md",
            ROOT / "docs/SCIENTIFIC_APPENDIX.md"]
    docs.extend(SUBMISSION_DIR / name for name in (
        "ONE_PAGE_RESULTS.md", "IEEE_NOMINATION_CHECKLIST.md", "IEEE_NOMINATION_DRAFT.md",
        "DEMO_SCRIPT.md", "PILOT_STUDY_PROTOCOL.md", "REGIONAL_TRANSFER_PROTOCOL.md",
        "REPRODUCTION_AUDIT_GUIDE.md",
    ))
    report = Report()
    missing = [str(doc) for doc in docs if not doc.is_file()]
    report.check("required documents", missing)
    present = [doc for doc in docs if doc.is_file()]
    report.check("links", check_links(present, args.online, report))
    report.check("credentials", check_secrets(present))
    for message in report.warnings:
        print("WARN", message)
    for message in report.failures:
        print("FAIL", message)
    tests = subprocess.run([sys.executable, "-m", "pytest", "-q", "tests/test_ieee_summary.py"], cwd=ROOT)
    if report.failures or tests.returncode:
        return 1
    print("IEEE document checks passed. Verify roster, endorsements, video and portal rules separately.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
