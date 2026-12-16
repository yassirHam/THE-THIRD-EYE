"""Same-calendar-month contrasts for BC and a compact cross-region UI export."""

import json
from itertools import combinations
from math import isfinite
from pathlib import Path

if __package__:
    from . import environmental_comparison as ca
    from . import bc_incidents as bc
else:
    import environmental_comparison as ca
    import bc_incidents as bc

COUNTS = Path(__file__).with_name("bc_incidents.json")
FRONTEND = ca.ROOT / "frontend/src/content/environmentalComparison.json"


def _counts(data, aligned):
    if data["source"] != bc.SOURCE or set(data["years"]) != set(map(str, bc.YEARS)):
        raise ValueError("Invalid BC provenance or years")
    counts = {}
    for year in bc.YEARS:
        record = data["years"][str(year)]
        monthly, shifted = record["fires_by_month"], record["outside_nominal_season"]
        types = record["by_type"]
        if (len(monthly) != 12 or len(shifted) != 12
                or any(type(x) is not int or x < 0 for x in monthly + shifted + list(types.values()))
                or any(b > a for a, b in zip(monthly, shifted))
                or sum(monthly) != record["annual_total"] or sum(types.values()) != record["returned"]
                or sum(monthly) + record["duplicate_fires"] != types["Fire"]):
            raise ValueError("Inconsistent BC incident counts")
        counts[year] = [v - extra if aligned else v for v, extra in zip(monthly, shifted)]
    return counts


def compare(cases, data, *, aligned=False):
    counts = _counts(data, aligned)
    rates = {}
    for case in cases:
        if case["region_id"] != "GAUL-826" or case["year"] not in bc.YEARS:
            continue
        y, m = case["year"], case["month"]
        if (type(y) is not int or type(m) is not int or m not in range(1, 13)
                or (y, m) in rates or case["case_id"] != f"GAUL-826:{y}-{m:02d}"
                or case["unit"] != ca.RATE_UNIT or case["split"] != "open_applicability_2022_2025"
                or type(case["paired_comparison_eligible"]) is not bool):
            raise ValueError("Invalid open BC month")
        rates[y, m] = None
        if not case["paired_comparison_eligible"]:
            continue
        values = {"aqua": case["observations"]["aqua_target_rate"]}
        values.update({k: case["predictions"][k]["target_rate"] for k in ca.METHODS[1:]})
        if any(type(x) not in (int, float) or not isfinite(x) or x < 0 for x in values.values()):
            raise ValueError("Invalid BC rate")
        rates[y, m] = {k: round(v * 1_000_000) for k, v in values.items()}
    if len(rates) != 48:
        raise ValueError("Expected 48 BC region-months")
    pairs = []
    for a, b in combinations(bc.YEARS, 2):
        for m in range(1, 13):
            if rates[a, m] is None or rates[b, m] is None:
                continue
            diff = counts[b][m - 1] - counts[a][m - 1]
            changes = {k: rates[b, m][k] - rates[a, m][k] for k in ca.METHODS}
            pairs.append({
                "years": [a, b], "month": m, "count_change": diff,
                "rate_changes": {k: v / 1_000_000 for k, v in changes.items()},
                "comparison": {k: "unresolved" if not diff or abs(v) <= 1 else
                               "same" if v * diff > 0 else "opposite" for k, v in changes.items()},
            })
    return {
        "scope": data["scope"], "season_aligned_only": aligned,
        "eligible_months": sum(v is not None for v in rates.values()),
        "excluded_months": [f"{y}-{m:02d}" for (y, m), value in sorted(rates.items()) if value is None],
        "paired_contrasts": len(pairs), "pairs": pairs,
        "summary": {k: {label: sum(p["comparison"][k] == label for p in pairs)
                        for label in ("same", "opposite", "unresolved")} for k in ca.METHODS},
    }


def report(*, aligned=False):
    return compare(json.loads(ca.BUNDLE.read_text(encoding="utf8"))["cases"],
                   json.loads(COUNTS.read_text(encoding="utf8")), aligned=aligned)


def frontend_summary():
    regions = []
    for region, rid, scope, source, output in [
        ("California", "GAUL-3218", "CAL FIRE State Responsibility Area fires",
         "https://www.fire.ca.gov/our-impact/statistics", ca.report()),
        ("British Columbia", "GAUL-826", "BC Wildfire Service Fire incidents by ignition month",
         bc.SOURCE, report()),
    ]:
        examples = {}
        for label in ("same", "opposite"):
            pair = next(p for p in output["pairs"] if p["comparison"]["residual_ai"] == label)
            examples[label] = {
                "years": pair["years"], "month": pair["month"],
                "count_change": pair["sra_count_change" if rid == "GAUL-3218" else "count_change"],
                "rate_change": pair["rate_changes"]["residual_ai"],
            }
        regions.append({"region": region, "region_id": rid, "scope": scope, "source": source,
                        "examples": examples, **{key: output[key] for key in
                        ("eligible_months", "paired_contrasts", "summary")}})
    return {"years": list(bc.YEARS), "regions": regions}


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
