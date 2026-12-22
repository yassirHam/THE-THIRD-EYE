"""Experimental city call filtering on temporal splits, never a publication gate."""
import argparse
import calendar
import json
import math
from collections import defaultdict
from pathlib import Path

from benchmark import city_direction_audit as audit
from benchmark.city_audit_v2 import load, require, validate


def _gate(rows, method, year):
    history = [r for r in rows if int(r["ym"][:4]) < year and r[method] != 0]
    if len(history) < 5:
        return "sparse"
    return "low_agreement" if 4 * sum(r[method] == r["reference"] for r in history) < 3 * len(history) else None


def _stats(calls):
    issued = [(correct, reason) for correct, reason in calls if correct is not None]
    retained = [correct for correct, reason in issued if reason is None]
    return {
        "n": len(calls), "within_margin": len(calls) - len(issued),
        "baseline_issued": len(issued), "baseline_correct": sum(c for c, _ in issued),
        "baseline_false": sum(not c for c, _ in issued),
        "baseline_accuracy": sum(c for c, _ in issued) / len(issued) if issued else None,
        "baseline_coverage": len(issued) / len(calls) if calls else None,
        "issued": len(retained), "correct": sum(retained), "false": len(retained) - sum(retained),
        "withheld": len(issued) - len(retained),
        "sparse_withheld": sum(r == "sparse" for _, r in issued),
        "accuracy": sum(retained) / len(retained) if retained else None,
        "coverage": len(retained) / len(calls) if calls else None,
    }


def evaluate(data, discrepancies=None):
    years = (2022, 2023, 2024, 2025) if discrepancies is not None else (2023, 2024, 2025)
    results = {}
    for method, field in audit.RATES.items():
        by_year = {y: [] for y in years}
        for city in data["cities"]:
            if city["status"] != "calibrated_local":
                continue
            rows = city["scored_months"]
            for year in years:
                if discrepancies is None:
                    reason = _gate(rows, method, year)
                for r in rows:
                    if int(r["ym"][:4]) != year:
                        continue
                    if discrepancies is not None:
                        threshold, targets = discrepancies[city["city_id"]]
                        effect = targets[r["ym"]][field]
                        reason = "sensor_gap" if abs(effect) <= audit.TAU + threshold + audit.HALF_UNIT else None
                    correct = r[method] == r["reference"] if r[method] else None
                    by_year[year].append((correct, reason))
        results[method] = {"all": _stats([pair for pairs in by_year.values() for pair in pairs]),
                           "by_year": {year: _stats(calls) for year, calls in by_year.items()}}
    return results


def _training_allowance(tiles, city):
    monthly = defaultdict(list)
    for tag in city["tiles"]:
        version, cities = tiles[tag]
        require(version == 2, "Expected V2 only")
        for iso, values in cities[city["city_id"]].items():
            if int(iso[:4]) not in audit.builder.TRAINING_YEARS:
                continue
            if values.get("aqua_present") and values.get("viirs_present"):
                monthly[iso[:7]].append(values)
    gaps = []
    for year in audit.builder.TRAINING_YEARS:
        for month in range(1, 13):
            rows = monthly[f"{year}-{month:02}"]
            require(len(rows) == len(city["tiles"]) * calendar.monthrange(year, month)[1], "Sparse training")
            def rate(sensor):
                return 1000 * sum(r["D_" + sensor] for r in rows) / sum(r["O_" + sensor] for r in rows)
            gaps.append(abs(rate("aqua") - rate("viirs")))
    return sorted(gaps)[math.ceil(.8 * len(gaps)) - 1]


def training_inputs(directory, data):
    require(validate(audit.run_audit(directory)) == data, "Checkpoints do not reproduce V2")
    tiles = {}
    inputs = {}
    for city in json.loads(audit.SOURCE.read_bytes())["cities"]:
        cid = city["city_id"]
        for tag in city["tiles"]:
            if tag not in tiles:
                tiles[tag] = audit._load_tile(directory / f"{tag}.json")
        rebuilt, baselines = audit._local_record(city, tiles)
        if rebuilt["status"] == "calibrated_local":
            targets = {row["ym"]: {field: row[field] - baselines[int(row["ym"][-2:])]["rate"]
                                   for field in audit.RATES.values()}
                       for row in rebuilt["monthly_2022_2025"] if row["elig"]}
            inputs[cid] = (_training_allowance(tiles, city), targets)
    return inputs


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ckpt-dir", type=Path)
    args = parser.parse_args()
    data = load()
    print(json.dumps(evaluate(data, training_inputs(args.ckpt_dir, data) if args.ckpt_dir else None), indent=2))
