"""Experimental nested weekly calibration for the two public regional calendars."""

import json
from calendar import monthrange
from datetime import date, timedelta
from math import ceil
from pathlib import Path
from statistics import mean

import numpy as np

from eval.baselines import predict_residual_ai_rate
from science.methods import residual_ai as ai

ROOT = Path(__file__).resolve().parents[2]
CALENDARS = ROOT / "frontend/public/artifacts/artifacts/ieee-real-ca-bc-v1"
PERIOD = "2002-07_to_2025-12_ex_sealed_2020_2021"
FOOTPRINT = {"GAUL-3218": 473731, "GAUL-826": 1101703}
YEARS = (2016, 2017, 2018)
OPEN_YEARS = (2022, 2023, 2024, 2025)
SENSORS = ("MODIS_Aqua", "VIIRS_SNPP")


def _count(value, limit):
    if type(value) not in (int, float) or not 0 <= value <= limit or value != int(value):
        raise ValueError("Invalid count or footprint")
    return int(value)


def _training_pairs(calendar, region):
    """Select only the training slice of the public nonsealed regional calendar."""
    if (region not in FOOTPRINT or calendar["geometry_id"] != region
            or calendar["period_spec"] != PERIOD or calendar["policy_id"] != "own_support_all_conf"
            or calendar["method_id"] != "stage_a_own_support_v1"):
        raise ValueError("Unexpected calendar")
    series = calendar["weekly_series"]
    if sorted(s["sensor"] for s in series) != sorted(SENSORS):
        raise ValueError("Expected both sensors once")
    by_key = {}
    for sensor in series:
        for row in sensor["records"]:
            if row["year"] not in YEARS:
                continue
            key = row["year"], row["week_number"]
            pair = by_key.setdefault(key, {})
            if sensor["sensor"] in pair:
                raise ValueError("Duplicate training week")
            pair[sensor["sensor"]] = row
    return by_key


def _observations(region, pairs):
    # This experiment requires the complete published 3 × 52 paired training grid.
    expected = {(year, week) for year in YEARS for week in range(1, 53)}
    if region not in FOOTPRINT or pairs.keys() != expected:
        raise ValueError("Unexpected region or incomplete training years")
    capacity = 7 * FOOTPRINT[region]
    obs = []
    for (year, week), pair in sorted(pairs.items()):
        if type(year) is not int or type(week) is not int or set(pair) != set(SENSORS):
            raise ValueError("Invalid paired week")
        start = date.fromisocalendar(year, week, 1)
        end = start + timedelta(days=6)
        counts = []
        for sensor in SENSORS:
            row = pair[sensor]
            cov = row["processed_coverage"]
            if type(cov) not in (int, float) or not 0.99 <= cov <= 1:
                raise ValueError("Insufficient training coverage")
            # Calendar publication requires 100%. Training uses the original 99% rule.
            full = cov == 1
            if (row["sensor"] != sensor or row["year"] != year or row["week_number"] != week
                    or row["start_date"] != start.isoformat() or row["end_date"] != end.isoformat()
                    or row["days_in_period"] != 7 or row["days_with_file"] != 7
                    or row["comparison_eligible"] is not full or row["availability"] != "available"
                    or row["coverage_state"] != ("complete" if full else "partial")
                    or row["coverage_reasons"] != ([] if full else ["low_processed_coverage"])
                    or row["is_partial_period"] is not (not full)):
                raise ValueError(f"Invalid training week {region} {sensor} {year}-W{week}")
            o = _count(row["usable_land_cell_days"], capacity)
            d = _count(row["detected_fire_cell_days"], o)
            if not o:
                raise ValueError("Zero weekly support")
            counts.append((d, o))
        paired = all(r["comparison_eligible"] for r in pair.values())
        if any(r["paired_comparison_eligible"] is not paired for r in pair.values()):
            raise ValueError("Inconsistent published eligibility")
        (da, oa), (dv, ov) = counts
        obs.append(ai.PairedObservation(
            region, ai.REGIONS[int(region.split("-")[1])], year, (week - 0.5) / 52,
            1000 * dv / ov, ov / capacity, 1000 * da / oa, dv, ov, da, oa, f"{year}-W{week:02d}",
        ))
    for year in YEARS:
        group = [o for o in obs if o.year == year]
        if (min(sum(o.aqua_o for o in group), sum(o.viirs_o for o in group)) < FOOTPRINT[region]
                or ai._compute_pooled_a_h(group) is None):
            raise ValueError(f"Insufficient single-year support for {year}")
    return obs


def _strict_folds(rows, years):
    # The production helper accepts a fallback. Never supply a pooled full-data factor.
    folds = ai._prepare_loyo_folds(rows, fallback_a_h=float("nan"))
    if ({f["hold_yr"] for f in folds} != set(years)
            or any(not f["a_h_recomputed"] or not np.isfinite(f["a_h"]) for f in folds)):
        raise ValueError("Incomplete folds or fallback factor")
    return folds


def _nested(obs):
    held, predictions, audit = [], [], []
    for outer in _strict_folds(obs, YEARS):
        year = outer["hold_yr"]
        train = [o for o in obs if o.year != year]
        inner = _strict_folds(train, set(YEARS) - {year})
        lam, scores = ai._select_lambda_loyo(train, outer["a_h"], folds=inner)
        fit = ai._fit_ridge(outer["X_tr"], outer["y_tr"], lam)
        delta = ai._predict_ridge(outer["X_va"], *fit)
        pred = np.maximum(0.0, outer["a_h"] * outer["viirs_va"] + delta)
        if not np.isfinite(pred).all() or not all(np.isfinite(v) for v in scores.values()):
            raise ValueError("Nonfinite nested fit")
        audit.append({
            "held_year": year, "training_years": sorted(set(YEARS) - {year}),
            "a_h": outer["a_h"], "usable_mean": outer["usable_mean"],
            "ridge_lambda": lam, "inner_mae": scores, "predictions": pred.tolist(),
        })
        held.extend(outer["va_obs"])
        predictions.extend(pred.tolist())
    error = ai._fit_dev_error_model(held, predictions)
    error["oof_mae"] = error.pop("dev_mae")
    error["oof_rmse"] = error.pop("dev_rmse")
    return {"folds": audit, "error_model": error}


def fit_nested(region, pairs):
    """Fit only an experimental error scale using validated training weeks."""
    return _nested(_observations(region, pairs))


def _reconstruct(region, frozen, factor):
    folder = CALENDARS / region / "stage_a_own_support_v1/own_support_all_conf" / PERIOD
    path, = folder.glob("calendar.*.json")
    pairs = _training_pairs(json.loads(path.read_bytes()), region)
    obs = _observations(region, pairs)
    # Stage A uses complete weeks. Ridge and its original fold factors used c_min=0.99.
    complete = [o for o, key in zip(obs, sorted(pairs)) if pairs[key]["MODIS_Aqua"]["paired_comparison_eligible"]]
    rebuilt = ai._compute_pooled_a_h(complete)
    if rebuilt is None or not np.isclose(rebuilt, factor, rtol=0, atol=1e-12):
        raise ValueError("Factor parity failed")
    original = ai.fit_region_residual_model(region, obs[0].region_name, factor, obs, [])
    for field in ("a_h", "ridge_lambda", "usable_mean", "intercept", "weights", "feature_means",
                  "feature_scales", "loyo_cv_mae_by_lambda", "error_model", "train_diagnostics"):
        if original[field] != frozen[field]:
            raise ValueError(f"Training parity failed for {region}: {field}")
    return _nested(obs)


def _open_rows(cases, frozen, nested):
    expected = {(r, y, m) for r in FOOTPRINT for y in OPEN_YEARS for m in range(1, 13)}
    rows = []
    for case in cases:
        if case["split"] == "dev_2019" and case["year"] == 2019:
            continue
        r, y, m = case["region_id"], case["year"], case["month"]
        eligible = case["paired_comparison_eligible"]
        if (case["split"] != "open_applicability_2022_2025" or (r, y, m) not in expected
                or case["case_id"] != f"{r}:{y}-{m:02d}" or type(eligible) is not bool):
            raise ValueError("Invalid or duplicate open case")
        expected.remove((r, y, m))
        if not eligible:
            continue
        days = monthrange(y, m)[1]
        tau = case["practical_margin_tau"]
        if (tau != 0.01 or frozen[r]["abstention_z"] != 1
                or any(case[k] != days for k in ("days_in_period", "aqua_days_with_file", "viirs_days_with_file"))):
            raise ValueError("Unexpected gate or incomplete month")
        capacity = days * FOOTPRINT[r]
        def rate(d, o, limit):
            support = _count(o, limit)
            if not support:
                raise ValueError("Zero monthly support")
            return 1000 * _count(d, support) / support
        viirs = rate(case["viirs_d"], case["viirs_o"], capacity)
        target = rate(case["aqua_d_target"], case["aqua_o_target"], capacity)
        baseline = rate(case["aqua_d_baseline"], case["aqua_o_baseline"], 3 * 31 * FOOTPRINT[r])
        reference = int(target - baseline > tau) - int(target - baseline < -tau)
        usable = case["viirs_o"] / capacity
        if reference != case["reference_direction"] or round(usable, 6) != case["viirs_usable_fraction"]:
            raise ValueError("Inconsistent open reference or footprint")
        point, _, original = predict_residual_ai_rate(viirs, usable, (m - 0.5) / 12, frozen[r])
        spec = dict(frozen[r], error_model=nested[r]["error_model"])
        check, _, alternative = predict_residual_ai_rate(viirs, usable, (m - 0.5) / 12, spec)
        if point != check:
            raise ValueError("Point prediction changed")
        rows.append({"id": case["case_id"], "year": y, "region": r, "point": point, "target": target,
                     "baseline": baseline, "effect": point - baseline, "tau": tau, "reference": reference,
                     "original": original, "nested": alternative})
    if expected or len(rows) != 72:
        raise ValueError("Unexpected open cohort")
    return sorted(rows, key=lambda row: row["id"])


def _open_replay(records):
    rows = {"original": [], "nested": []}
    for row in records:
        for key in rows:
            width = row[key]
            limit = row["tau"] + width
            direction = int(row["effect"] > limit) - int(row["effect"] < -limit)
            rows[key].append((row["year"], abs(row["point"] - row["target"]) <= width, width,
                              bool(direction), bool(direction) and direction != row["reference"]))

    def summary(block):
        _, covered, widths, issued, incorrect = zip(*block)
        return dict(months=len(block), covered=sum(covered), mean_half_width=mean(widths), mean_width=2 * mean(widths),
                    issued=sum(issued), incorrect=sum(incorrect))

    return {k: {"all": summary(values), **{str(y): summary([row for row in values if row[0] == y])
                                          for y in OPEN_YEARS}} for k, values in rows.items()}


def _combined_report(records):
    # Use the same six-decimal precision and interval score as the monthly replay.
    from benchmark import monthly_uncertainty as monthly
    from benchmark.uncertainty_correction import fit_prior_years

    def units(x):
        return round(x * monthly.SCALE)

    blocks = {(r, y): [] for r in FOOTPRINT for y in OPEN_YEARS}
    for record in records:
        row = {"error": abs(units(record["point"]) - units(record["target"])),
               "effect": units(record["effect"]), "tau": units(record["tau"]),
               "sigma": units(record["nested"]), "published": units(record["original"]),
               "reference": record["reference"]}
        blocks[record["region"], record["year"]].append(row)

    yearly = {year: [] for year in OPEN_YEARS[1:]}
    choices = []
    for region in FOOTPRINT:
        history = {2022: blocks[region, 2022]}
        for year in yearly:
            factor, _ = fit_prior_years(history)
            choices.append({"region": region, "year": year, "multiplier": float(factor)})
            current = blocks[region, year]
            if not current:
                raise ValueError("Empty evaluation block")
            for row in current:
                widths = {"published": row["published"], "nested": row["sigma"],
                          "combined": ceil(factor * row["sigma"])}
                yearly[year].append({k: monthly._score(row, w) for k, w in widths.items()})
            history[year] = current

    def summary(block):
        result = {}
        for method in ("published", "nested", "combined"):
            scores = [s[method] for s in block]
            result[method] = monthly._summary(scores)
            result[method]["mean_width"] = round(2 * mean(s["width"] for s in scores) / monthly.SCALE, 8)
        return result

    return {"scope": "Exploratory open replay with 2022 warmup", "target": float(monthly.TARGET),
            "multipliers": choices, "pooled": summary([s for block in yearly.values() for s in block]),
            "by_year": {str(year): summary(block) for year, block in yearly.items()}}


def report():
    folder = ROOT / "benchmark"
    frozen = json.loads((folder / "residual_model.json").read_bytes())["by_region"]
    factors = json.loads((folder / "factor_registry.json").read_bytes())["by_region"]
    nested = {r: _reconstruct(r, frozen[r], factors[r]["full_training"]) for r in FOOTPRINT}
    cases = json.loads((folder / "cases_open_dev_applicability.json").read_bytes())
    records = _open_rows(cases, frozen, nested)
    return {"open_replay": _open_replay(records), "combined": _combined_report(records),
            "training": {r: {"original_lambda": frozen[r]["ridge_lambda"],
                             "outer_lambdas": {str(f["held_year"]): f["ridge_lambda"] for f in s["folds"]},
                             "error_model": s["error_model"]} for r, s in nested.items()}}


if __name__ == "__main__":
    print(json.dumps(report(), indent=2, allow_nan=False))
