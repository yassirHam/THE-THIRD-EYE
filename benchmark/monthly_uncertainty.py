"""Retrospective year-block replay of monthly uncertainty on published open cases."""

import json
from fractions import Fraction
from math import ceil, isfinite
from statistics import mean

if __package__:
    from .adaptive_replay import OPEN, REGIONS, SCALE, SOURCE, YEARS, public_errors
else:
    from adaptive_replay import OPEN, REGIONS, SCALE, SOURCE, YEARS, public_errors


TARGET = Fraction(4, 5)
LEVELS = (Fraction(1, 2), Fraction(13, 20), TARGET)
CALIBRATORS = ("absolute", "scaled")
METHODS = ("fixed", "published_scale", *CALIBRATORS, "nested")


def _units(value):
    if type(value) not in (float, int) or not isfinite(value):
        raise ValueError("Expected finite monthly value")
    units = round(value * SCALE)
    if value != units / SCALE:
        raise ValueError("Expected six-decimal published values")
    return units


def _direction(effect, threshold):
    return int(effect > threshold) - int(effect < -threshold)


def _blocks(cases):
    cases = [c for c in cases if c["split"] == OPEN]
    # Reuse the public cohort checks, including the 96 total and 72 eligible cases.
    public_errors(cases)
    blocks = {(r, y): [] for r in REGIONS for y in YEARS}
    for case in cases:
        if not case["paired_comparison_eligible"]:
            continue
        obs = case["observations"]
        pred = case["predictions"]["residual_ai"]
        baseline = _units(obs["aqua_baseline_rate"])
        aqua = _units(obs["aqua_target_rate"])
        estimate = _units(pred["target_rate"])
        tau = _units(case["practical_margin_tau"])
        sigma = _units(pred["sigma_hat"])
        effect = _units(pred["effect"])
        reference = case["reference_aqua_to_aqua"]["direction"]
        # Separately published effects and differences of rounded rates can
        # disagree by one millionth. Use the published effect for issuance.
        if (baseline < 0 or tau <= 0 or sigma <= 0
                or abs(estimate - baseline - effect) > 1
                or type(reference) is not int or reference != _direction(aqua - baseline, tau)
                or pred["direction"] != (_direction(effect, tau + sigma) or None)):
            raise ValueError(f"Inconsistent monthly values for {case['case_id']}")
        blocks[case["region_id"], case["year"]].append({
            "error": abs(estimate - aqua), "effect": effect, "reference": reference,
            "tau": tau, "sigma": sigma,
        })
    return blocks


def calibrate(history, level=TARGET):
    """Finite-sample rank on monthly errors from completed earlier years."""
    if not 0 < level < 1:
        raise ValueError("Expected a quantile between zero and one")
    rank = ceil((len(history) + 1) * level)
    if rank > len(history):
        raise ValueError("Insufficient earlier months for the requested quantile")
    return {
        "absolute": sorted(r["error"] for r in history)[rank - 1],
        "scaled": sorted(Fraction(r["error"], r["sigma"]) for r in history)[rank - 1],
    }


def _widths(row, fit):
    return {
        "fixed": row["tau"],
        "published_scale": row["sigma"],
        "absolute": fit["absolute"],
        "scaled": ceil(fit["scaled"] * row["sigma"]),
    }


def _score(row, width):
    direction = _direction(row["effect"], row["tau"] + width)
    excess = max(0, row["error"] - width)
    return {
        "width": width, "covered": excess == 0,
        "interval_score": 2 * width + 2 * excess / (1 - TARGET),
        "issued": bool(direction),
        "correct": bool(direction) and direction == row["reference"],
        "unsupported": bool(direction) and row["reference"] == 0,
        "reversed": bool(direction) and direction == -row["reference"],
    }


def _summary(rows):
    n = len(rows)
    counts = {k: sum(r[k] for r in rows)
              for k in ("covered", "issued", "correct", "unsupported", "reversed")}
    issued = counts["issued"]
    return {
        "months": n, **counts, "withheld": n - issued,
        "empirical_coverage": round(counts["covered"] / n, 6),
        "accuracy_on_issued": round(counts["correct"] / issued, 6) if issued else None,
        "mean_half_width": round(mean(r["width"] for r in rows) / SCALE, 8),
        "mean_interval_score": round(float(mean(r["interval_score"] for r in rows)) / SCALE, 8),
    }


def replay(cases):
    blocks = _blocks(cases)
    folds = []
    pooled = {method: [] for method in METHODS}
    published_by_year = {year: [] for year in YEARS[1:]}
    reliability = {level: {m: 0 for m in CALIBRATORS} for level in LEVELS}
    for region in REGIONS:
        history = list(blocks[region, YEARS[0]])
        # The outer folds from completed years are the expanding inner
        # validation folds for the next year. They were scored out of time.
        losses = {key: 0 for key in CALIBRATORS}
        for i, year in enumerate(YEARS[1:], 1):
            fits = {level: calibrate(history, level) for level in LEVELS}
            fit = fits[TARGET]
            chosen = min(CALIBRATORS, key=losses.get)
            current = blocks[region, year]
            if not current:
                raise ValueError(f"Empty evaluation block for {region} {year}")
            scored = {method: [] for method in METHODS}
            for row in current:
                for level, other_fit in fits.items():
                    bands = _widths(row, other_fit)
                    for method in CALIBRATORS:
                        reliability[level][method] += row["error"] <= bands[method]
                widths = _widths(row, fit)
                widths["nested"] = widths[chosen]
                for method, width in widths.items():
                    scored[method].append(_score(row, width))
            folds.append({
                "region": region, "test_year": year, "prior_years": list(YEARS[:i]),
                "prior_months": len(history), "inner_validation_years": list(YEARS[1:i]),
                "choice": chosen, "absolute_half_width": fit["absolute"] / SCALE,
                "scale_multiplier": float(fit["scaled"]),
                "summary": {m: _summary(rows) for m, rows in scored.items()},
            })
            published_by_year[year].extend(scored["published_scale"])
            for method, rows in scored.items():
                pooled[method].extend(rows)
                if method in losses:
                    losses[method] += sum(r["interval_score"] for r in rows)
            history.extend(current)
    return {
        "scope": "Retrospective open replay. Dependent months, no coverage guarantee.",
        "target_coverage": float(TARGET), "initial_year": YEARS[0],
        "pooled": {m: _summary(rows) for m, rows in pooled.items()},
        "published_by_year": {str(y): _summary(rows) for y, rows in published_by_year.items()},
        "reliability": [
            {"nominal": float(level), "months": len(pooled["fixed"]), "covered": counts,
             "empirical": {m: round(k / len(pooled[m]), 6) for m, k in counts.items()}}
            for level, counts in reliability.items()
        ],
        "folds": folds,
    }


def report():
    return replay(json.loads(SOURCE.read_text(encoding="utf-8"))["cases"])


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
