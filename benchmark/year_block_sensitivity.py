"""Paired sensitivity of open MAE to resampling whole years across both regions."""

import json
from itertools import product
from pathlib import Path
from statistics import mean

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"


def estimate():
    years = {year: [] for year in range(2022, 2026)}
    for case in json.loads(SOURCE.read_text(encoding="utf-8"))["cases"]:
        year = case["year"]
        if year not in years or not case["paired_comparison_eligible"]:
            continue
        target = case["observations"]["aqua_target_rate"]
        pred = case["predictions"]
        years[year].append(tuple(abs(pred[m]["target_rate"] - target)
                                 for m in ("stage_a_point", "residual_ai")))
    if [len(block) for block in years.values()] != [18, 22, 14, 18]:
        raise ValueError("Unexpected open cohort")

    def gain(draw):
        # Pool rows, preserving repeated years and varying eligible counts.
        return mean(base - ai for year in draw for base, ai in years[year])

    draws = [gain(draw) for draw in product(years, repeat=len(years))]
    return {
        "paired_mae_reduction": gain(years),
        "year_resamples": len(draws),
        "central_95_percent": np.percentile(draws, [2.5, 97.5]).tolist(),
        "omit_year": {year: gain([y for y in years if y != year]) for year in years},
    }


if __name__ == "__main__":
    print(json.dumps(estimate(), indent=2))
