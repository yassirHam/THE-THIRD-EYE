"""Retrospective regional error-scale floor. No production model changes."""

import json
from fractions import Fraction
from math import ceil

if __package__:
    from . import monthly_uncertainty as monthly
else:
    import monthly_uncertainty as monthly


def fit_prior_years(history):
    """Retain the published floor and the largest supported annual quantile."""
    factor = Fraction(1)
    audit = []
    for year, rows in sorted(history.items()):
        rank = ceil((len(rows) + 1) * monthly.TARGET)
        quantile = None
        if rank <= len(rows):
            quantile = monthly.calibrate(rows)["scaled"]
            factor = max(factor, quantile)
        audit.append({
            "year": year, "months": len(rows), "rank": rank,
            "ratio": None if quantile is None else float(quantile),
        })
    return factor, audit


def _compare(row, factor):
    scores = {}
    for name, width in (("published", row["sigma"]), ("candidate", ceil(factor * row["sigma"]))):
        score = monthly._score(row, width)
        score["withheld_clear"] = not score["issued"] and row["reference"] != 0
        scores[name] = score
    return scores


def _summary(comparisons):
    if not comparisons:
        raise ValueError("Empty evaluation block")
    summary = {}
    for name in ("published", "candidate"):
        scores = [pair[name] for pair in comparisons]
        summary[name] = monthly._summary(scores)
        summary[name]["withheld_clear"] = sum(s["withheld_clear"] for s in scores)
    return summary


def _audit_case(case, row, scores):
    ai = case["predictions"]["residual_ai"]
    obs = case["observations"]
    return {
        "case_id": case["case_id"], "estimate": ai["target_rate"],
        "aqua": obs["aqua_target_rate"], "absolute_error": row["error"] / monthly.SCALE,
        "error_over_scale": round(row["error"] / row["sigma"], 4),
        "reference": row["reference"],
        **{name: {"half_width": score["width"] / monthly.SCALE,
                  "covered": score["covered"], "issued": score["issued"]}
           for name, score in scores.items()},
    }


def replay(cases):
    cases = sorted((c for c in cases if c["split"] == monthly.OPEN), key=lambda c: c["case_id"])
    blocks = monthly._blocks(cases)
    # _blocks keeps the incoming order within each eligible region-year.
    sources = {key: [] for key in blocks}
    for case in cases:
        if case["paired_comparison_eligible"]:
            sources[case["region_id"], case["year"]].append(case)
    folds, misses, changes = [], [], []
    yearly = {year: [] for year in monthly.YEARS[1:]}
    for region in monthly.REGIONS:
        history = {monthly.YEARS[0]: blocks[region, monthly.YEARS[0]]}
        for year in monthly.YEARS[1:]:
            factor, audit = fit_prior_years(history)
            pairs = []
            for case, row in zip(sources[region, year], blocks[region, year], strict=True):
                scores = _compare(row, factor)
                published, candidate = scores["published"], scores["candidate"]
                if not published["covered"]:
                    misses.append(_audit_case(case, row, scores))
                if candidate["width"] != published["width"]:
                    changes.append(_audit_case(case, row, scores))
                pairs.append(scores)
            folds.append({
                "region": region, "test_year": year, "earlier_years": audit,
                "multiplier": float(factor), "summary": _summary(pairs),
            })
            yearly[year].extend(pairs)
            history[year] = blocks[region, year]
    return {
        "scope": "Previously examined open years. No prospective coverage guarantee.",
        "target": float(monthly.TARGET),
        "pooled": _summary([pair for rows in yearly.values() for pair in rows]),
        "by_year": {str(year): _summary(rows) for year, rows in yearly.items()},
        "folds": folds, "published_misses": misses, "changed_widths": changes,
    }


def report():
    return replay(json.loads(monthly.SOURCE.read_text(encoding="utf-8"))["cases"])


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
