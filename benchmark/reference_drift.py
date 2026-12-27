"""Exploratory checks on the reference itself. No model, factor, margin or published score changes.

    python benchmark/reference_drift.py          # print
    python benchmark/reference_drift.py --write  # refresh docs/site copy
    python benchmark/reference_drift.py --check  # fail if the committed copy is stale

1. Aqua overpass time against the Aqua/VIIRS ratio, each year compared with the same months of 2013-2019.
2. A naive rule (always answer "decrease") beside the published decisions.
3. The published decisions under other change margins.
4. California decisions under other Aqua baselines.
5. The published decisions when the margin follows the usual activity of the month.
Everything here was designed after the open results were known, so none of it is confirmatory.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BENCH = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
CALENDAR = ROOT / "benchmark/california_long_calendar_2002_2025.json"
OVERPASS = ROOT / "benchmark/aqua_overpass_time.json"
OUT = ROOT / "frontend/src/content/referenceDrift.json"
REGIONS = {"GAUL-3218": "California", "GAUL-826": "British Columbia"}
STABLE = range(2013, 2020)
OPEN = range(2022, 2026)
SEALED = {2020, 2021}
RELATIVE_MARGINS = (0.10, 0.25, 0.50)
MARGIN_FLOOR = 0.001  # a month with no usual fire would otherwise have a margin of zero


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def ratio(rows) -> float:
    da, oa, dv, ov = (sum(r[k] for r in rows) for k in ("aqua_d", "aqua_o", "viirs_d", "viirs_o"))
    return (da / oa) / (dv / ov)


def direction(effect: float, margin: float) -> int:
    return (effect > margin) - (effect < -margin)


def california_ratio(months) -> dict:
    full = [m for m in months if not m["sealed"] and m["year"] not in SEALED
            and m["aqua_days"] == m["viirs_days"] == m["days_in_month"]]
    by = {(m["year"], m["month"]): m for m in full}
    out = {}
    for year in OPEN:
        cal = [m for m in range(1, 13) if (year, m) in by]
        past = [ratio([by[(y, m)] for m in cal if (y, m) in by]) for y in STABLE]
        out[str(year)] = {"n_months": len(cal), "ratio": round(ratio([by[(year, m)] for m in cal]), 3),
                          "same_months_2013_2019": {"mean": round(float(np.mean(past)), 3),
                                                    "min": round(min(past), 3), "max": round(max(past), 3)}}
    return out


def month_bootstrap(rows, draws=4000, seed=20261226) -> list[float]:
    rng = np.random.default_rng(seed)
    a = np.array([[r["aqua_d"], r["aqua_o"], r["viirs_d"], r["viirs_o"]] for r in rows], dtype=float)
    s = a[rng.integers(0, len(a), (draws, len(a)))].sum(axis=1)
    return [round(float(x), 3) for x in np.percentile((s[:, 0] / s[:, 1]) / (s[:, 2] / s[:, 3]), [2.5, 97.5])]


def case_row(c) -> dict:
    o = c["observations"]
    return {"aqua_d": o["aqua_target_d"], "aqua_o": o["aqua_target_o"],
            "viirs_d": o["viirs_target_d"], "viirs_o": o["viirs_target_o"]}


def score(cases, tau, baseline=None) -> dict:
    out = dict.fromkeys(("clear_aqua_changes", "issued", "correct", "wrong", "withheld"), 0)
    for c in cases:
        o, ai = c["observations"], c["predictions"]["residual_ai"]
        base = baseline(c) if baseline else o["aqua_baseline_rate"]
        margin = tau(base) if callable(tau) else tau
        ref = direction(o["aqua_target_rate"] - base, margin)
        call = direction(ai["target_rate"] - base, margin + ai["sigma_hat"])
        out["clear_aqua_changes"] += ref != 0
        out["issued"] += call != 0
        out["withheld"] += call == 0
        out["correct"] += call != 0 and call == ref
        out["wrong"] += call != 0 and call != ref
    return out


def estimate() -> dict:
    bench, cal, overpass = load(BENCH), load(CALENDAR), load(OVERPASS)
    if {int(y) for r in overpass["by_region"].values() for y in r} & SEALED:
        raise ValueError("Sealed years must not appear")
    cases = [c for c in bench["cases"] if c["paired_comparison_eligible"] and c["year"] in OPEN]
    if len(cases) != 72:
        raise ValueError("Unexpected open cohort")
    tau = bench["practical_margin_tau"]

    passes = {}
    for rid, name in REGIONS.items():
        years = overpass["by_region"][rid]
        stable = float(np.mean([years[str(y)]["median_solar_hour"] for y in STABLE]))
        passes[name] = {"stable_mean_solar_hour": round(stable, 2),
                        "delay_minutes": {str(y): round(60 * (years[str(y)]["median_solar_hour"] - stable)) for y in OPEN}}

    bc = {}
    for year in OPEN:
        rows = [case_row(c) for c in cases if c["region_id"] == "GAUL-826" and c["year"] == year]
        bc[str(year)] = {"n_months": len(rows), "ratio": round(ratio(rows), 3)}

    full = [m for m in cal["months"] if not m["sealed"] and m["aqua_days"] == m["viirs_days"] == m["days_in_month"]]
    ca_cases = [c for c in cases if c["region_id"] == "GAUL-3218"]
    aqua = {(m["year"], m["month"]): m for m in cal["months"] if not m["sealed"] and m["aqua_days"] == m["days_in_month"]}

    def baseline(first, last):
        def rate(c):
            rows = [aqua[(y, c["month"])] for y in range(first, last + 1) if (y, c["month"]) in aqua]
            return 1000 * sum(r["aqua_d"] for r in rows) / sum(r["aqua_o"] for r in rows)
        return rate

    refs = [direction(c["reference_aqua_to_aqua"]["effect"], tau) for c in cases]
    return {
        "schema_version": "tte-reference-drift-v1",
        "status": "exploratory; designed after the open results were known",
        "overpass": passes,
        "ratio": {
            "California": california_ratio(cal["months"]),
            "British Columbia": bc,
            "california_intervals": {
                "2013-2019": month_bootstrap([m for m in full if m["year"] in STABLE]),
                "2024-2025": month_bootstrap([m for m in full if m["year"] in (2024, 2025)]),
            },
        },
        "naive_always_decrease": {"clear_aqua_changes": sum(r != 0 for r in refs), "correct": refs.count(-1),
                                  "wrong": len(refs) - refs.count(-1)},
        "margin": {f"{t:.3f}": score(cases, t) for t in (0.005, 0.01, 0.02, 0.04)},
        "margin_relative": {f"{r:.2f}": score(cases, lambda base, r=r: max(MARGIN_FLOOR, r * base)) for r in RELATIVE_MARGINS},
        "california_baseline": {"2016-2018 (published)": score(ca_cases, tau),
                                **{f"{a}-{b}": score(ca_cases, tau, baseline(a, b))
                                   for a, b in ((2003, 2011), (2012, 2019), (2003, 2019))}},
    }


def main() -> int:
    text = json.dumps(estimate(), indent=2) + "\n"
    if "--write" in sys.argv:
        OUT.write_text(text, encoding="utf-8", newline="\n")
    elif "--check" in sys.argv:
        if load(OUT) != json.loads(text):
            print("referenceDrift.json is stale; run with --write", file=sys.stderr)
            return 1
        print("Reference drift study matches the committed copy.")
        return 0
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
