"""python -m third_eye months.csv 2024-07 --region "My region" [--json]"""
from __future__ import annotations

import argparse
import json
import sys

from .core import audit, read_csv


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m third_eye", description="Check one month after a change of fire satellite.")
    parser.add_argument("csv", help="columns: year,month,old_d,old_o,old_days,new_d,new_o,new_days")
    parser.add_argument("month", help="month to check, for example 2024-07")
    parser.add_argument("--region", default="this area")
    parser.add_argument("--baseline", nargs="+", type=int, default=[2016, 2017, 2018], metavar="YEAR")
    parser.add_argument("--margin", type=float, default=0.01)
    parser.add_argument("--json", action="store_true", help="print the full report")
    args = parser.parse_args(argv)
    try:
        report = audit(read_csv(args.csv), args.month, baseline_years=args.baseline, margin=args.margin, region=args.region)
    except (OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        print(report["verdict"].replace("_", " ").upper(), *report["reasons"], report["sentence"], sep="\n")
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
