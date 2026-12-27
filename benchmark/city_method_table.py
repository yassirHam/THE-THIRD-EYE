"""Where does a simple correction help? One row per calibrated city box, open months 2022-2025.

    python benchmark/city_method_table.py --write
    python benchmark/city_method_table.py --check

Reads the repaired v2 city summary only. Made after the open results were known: it describes, it does not select.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend/public/artifacts/global_cities/global_cities_summary_v2.json"
OUT = ROOT / "docs/CITY_METHOD_TABLE.md"
METHODS = {"raw_mae": "No correction", "stage_a_mae": "Simple factor", "seasonal_mae": "Seasonal factor", "residual_ai_mae": "Residual AI"}


def boxes() -> list[dict]:
    cities = json.loads(SOURCE.read_text(encoding="utf-8"))["cities"]
    return sorted((c for c in cities if c["status"] == "calibrated_local"), key=lambda c: (c["country"], c["name"]))


def lowest(scores: dict) -> set[str]:
    best = min(scores[m] for m in METHODS)
    return {m for m in METHODS if scores[m] == best}


def render() -> str:
    rows, wins = [], dict.fromkeys(METHODS, 0)
    data = boxes()
    for c in data:
        s = c["eval_2022_2025"]
        best = lowest(s)
        for m in best:
            wins[m] += 1
        cells = " | ".join(f"**{s[m]:.4f}**" if m in best else f"{s[m]:.4f}" for m in METHODS)
        rows.append(f"| {c['name']} | {s['n_paired_eligible']} | {cells} |")
    helped = sum(c["eval_2022_2025"]["stage_a_mae"] < c["eval_2022_2025"]["raw_mae"] for c in data)
    counts = ", ".join(f"{name[0].lower() + name[1:] if m != 'residual_ai_mae' else name} in {wins[m]}" for m, name in METHODS.items())
    return f"""# Where does a simple correction help?

Mean absolute error of the fire-detection rate against Aqua, over the open eligible months of 2022–2025. Lower is better. The lowest value of each row is in bold.

The simple factor had a lower error than no correction in {helped} of {len(data)} boxes. Lowest error by box: {counts}. Tied boxes count once for each tied method.

This table was made after the open results were known. It describes these boxes and cannot be used to choose a method for one of them. Boxes can overlap, share weather and have few fires, so the rows are not independent tests. A factor from one box must not be used in another place.

The same comparison is on the map in the [Research Lab](https://the-third-eye-redemption.vercel.app/lab?mode=expert): choose “All 62 cities”, then “Where does a simple correction help?”.

Refresh with `python benchmark/city_method_table.py --write`.

| City box | Months | {' | '.join(METHODS.values())} |
|---|---:|{'---:|' * len(METHODS)}
{chr(10).join(rows)}
"""


if __name__ == "__main__":
    text = render()
    if "--write" in sys.argv:
        OUT.write_text(text, encoding="utf-8", newline="\n")
    elif "--check" in sys.argv:
        if OUT.read_text(encoding="utf-8") != text:
            sys.exit("docs/CITY_METHOD_TABLE.md is stale: run --write")
        print("city table matches the published summary")
    else:
        print(text)
