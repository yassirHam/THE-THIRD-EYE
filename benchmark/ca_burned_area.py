"""Official CAL FIRE SRA monthly burned-acres comparison vs California satellite rates.

Companion to benchmark/environmental_comparison.py and symmetric counterpart to
benchmark/bc_burned_area.py. Every year's 12 monthly values from Redbook Figure 9
must sum identically to the State Responsibility Area annual total on PDF page 6.
"""

from __future__ import annotations

import json
import math
from itertools import combinations
from pathlib import Path

if __package__:
    from . import environmental_comparison as ca
else:
    import environmental_comparison as ca

ROOT = ca.ROOT
ACRES_PATH = Path(__file__).with_name("ca_burned_area.json")
FRONTEND_OUT = ROOT / "frontend/src/content/caBurnedArea.json"
PEAK_MONTHS = {5, 6, 7, 8, 9, 10}


def _ranks(values: list[float]) -> list[float]:
    order = sorted(range(len(values)), key=lambda i: values[i])
    out = [0.0] * len(values)
    i = 0
    while i < len(values):
        j = i
        while j + 1 < len(values) and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg_rank = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            out[order[k]] = avg_rank
        i = j + 1
    return out


def _spearman(xs: list[float], ys: list[float]) -> float:
    rx, ry = _ranks(xs), _ranks(ys)
    mx = sum(rx) / len(rx)
    my = sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den = math.sqrt(sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry))
    return round(num / den, 4) if den > 0 else 0.0


def compare(cases: list[dict], acres_data: dict, counts_data: dict) -> dict:
    if acres_data["scope"] != "CAL FIRE State Responsibility Area" or set(acres_data["years"]) != set(map(str, ca.YEARS)):
        raise ValueError("Unexpected CAL FIRE burned-area scope or years")
    for y in ca.YEARS:
        yr = acres_data["years"][str(y)]
        monthly = yr["acres_by_month"]
        if (
            type(yr["annual_acres"]) is not int
            or len(monthly) != 12
            or any(type(v) is not int or v < 0 for v in monthly)
            or sum(monthly) != yr["annual_acres"]
        ):
            raise ValueError(f"Monthly acres sum mismatch for {y}")

    rates: dict[tuple[int, int], dict[str, float] | None] = {}
    for c in cases:
        if c["region_id"] != "GAUL-3218" or c["year"] not in ca.YEARS:
            continue
        y, m = c["year"], c["month"]
        if not c["paired_comparison_eligible"]:
            rates[y, m] = None
            continue
        vals = {"aqua": float(c["observations"]["aqua_target_rate"])}
        vals.update({k: float(c["predictions"][k]["target_rate"]) for k in ca.METHODS[1:]})
        rates[y, m] = vals

    if len(rates) != 48:
        raise ValueError("Expected 48 California open region-months")

    elig_keys = sorted(k for k, v in rates.items() if v is not None)
    acres_series = [float(acres_data["years"][str(y)]["acres_by_month"][m - 1]) for y, m in elig_keys]
    counts_series = [float(counts_data["years"][str(y)]["fires_by_month"][m - 1]) for y, m in elig_keys]

    spearman_acres = {k: _spearman([rates[ym][k] for ym in elig_keys], acres_series) for k in ca.METHODS}
    spearman_counts = {k: _spearman([rates[ym][k] for ym in elig_keys], counts_series) for k in ca.METHODS}

    pairs = []
    for a, b in combinations(ca.YEARS, 2):
        for m in range(1, 13):
            if rates[a, m] is None or rates[b, m] is None:
                continue
            da = acres_data["years"][str(b)]["acres_by_month"][m - 1] - acres_data["years"][str(a)]["acres_by_month"][m - 1]
            changes = {k: round(rates[b, m][k] - rates[a, m][k], 6) for k in ca.METHODS}
            pairs.append({
                "years": [a, b],
                "month": m,
                "is_peak_season": m in PEAK_MONTHS,
                "burned_acres_change": da,
                "rate_changes": changes,
                "comparison": {
                    k: "unresolved" if da == 0 or abs(v) <= 1e-6 else ("same" if v * da > 0 else "opposite")
                    for k, v in changes.items()
                },
            })

    peak_pairs = [p for p in pairs if p["is_peak_season"]]
    return {
        "scope": acres_data["scope"],
        "unit": acres_data["unit"],
        "eligible_months": len(elig_keys),
        "paired_contrasts": len(pairs),
        "peak_season_contrasts": len(peak_pairs),
        "total_burned_acres": sum(acres_data["years"][str(y)]["annual_acres"] for y in ca.YEARS),
        "annual_burned_acres": {str(y): acres_data["years"][str(y)]["annual_acres"] for y in ca.YEARS},
        "spearman_vs_burned_acres": spearman_acres,
        "spearman_vs_sra_counts": spearman_counts,
        "summary_all": {
            k: {lbl: sum(p["comparison"][k] == lbl for p in pairs) for lbl in ("same", "opposite", "unresolved")}
            for k in ca.METHODS
        },
        "summary_peak_may_oct": {
            k: {lbl: sum(p["comparison"][k] == lbl for p in peak_pairs) for lbl in ("same", "opposite", "unresolved")}
            for k in ca.METHODS
        },
    }


def report() -> dict:
    return compare(
        json.loads(ca.BUNDLE.read_text(encoding="utf-8"))["cases"],
        json.loads(ACRES_PATH.read_text(encoding="utf-8")),
        json.loads(ca.COUNTS.read_text(encoding="utf-8")),
    )


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-frontend", action="store_true", help="Write frontend/src/content/caBurnedArea.json")
    args = parser.parse_args()
    rep = report()
    if args.write_frontend:
        FRONTEND_OUT.write_text(json.dumps(rep, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(rep, indent=2))
