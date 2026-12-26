"""Single-factor audit of one month against the same calendar month in a baseline period.

    R = 1000 * D / O          D: cell-days with fire, O: cell-days the satellite could see
    f = R_old / R_new         pooled over complete overlap months in the baseline years
    change = f * R_new(target) - R_old(baseline, same calendar month)
    a direction is given only if |change| > margin + error

`error` comes from leaving out one baseline year at a time. This is the simple correction described
in docs/, not the Residual AI model, whose coefficients are valid for two regions only.
"""
from __future__ import annotations

import csv
import hashlib
import json
from calendar import month_name, monthrange
from dataclasses import astuple, dataclass
from math import isfinite, sqrt
from pathlib import Path
from statistics import median
from typing import Iterable

MIN_TRAINING_MONTHS = 24
MIN_TRAINING_YEARS = 3
COLUMNS = ("year", "month", "old_d", "old_o", "old_days", "new_d", "new_o", "new_days")


@dataclass(frozen=True)
class Month:
    """One month for one area. Use None for anything not observed. Never use 0 for missing data."""

    year: int
    month: int
    old_d: int | None
    old_o: int | None
    old_days: int
    new_d: int | None
    new_o: int | None
    new_days: int

    @property
    def length(self) -> int:
        return monthrange(self.year, self.month)[1]

    def __post_init__(self) -> None:
        where = f"{self.year}-{self.month:02d}"
        for side in ("old", "new"):
            d, o, days = (getattr(self, f"{side}_{k}") for k in ("d", "o", "days"))
            if not 0 <= days <= self.length:
                raise ValueError(f"{where}: {side}_days must be between 0 and {self.length}")
            if (d is None) != (o is None):
                raise ValueError(f"{where}: give both {side}_d and {side}_o, or neither")
            if d is not None and not 0 <= d <= o:
                raise ValueError(f"{where}: {side}_d must be between 0 and {side}_o")
            if d is not None and days == 0:
                raise ValueError(f"{where}: {side} has counts but no observed day. Leave missing counts empty")

    def rate(self, side: str) -> float | None:
        """Rate for a complete month, otherwise None."""
        d, o, days = (getattr(self, f"{side}_{k}") for k in ("d", "o", "days"))
        return 1000 * d / o if o and days == self.length else None


def read_csv(path: str | Path) -> list[Month]:
    """Read the columns in COLUMNS. An empty count means missing, not zero."""
    with open(path, encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        absent = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
        if absent:
            raise ValueError(f"Missing columns: {', '.join(absent)}")
        rows = []
        for line, row in enumerate(reader, 2):
            try:
                value = {c: int(row[c]) if (row[c] or "").strip() else None for c in COLUMNS}
                value["old_days"] = value["old_days"] or 0
                value["new_days"] = value["new_days"] or 0
                rows.append(Month(**value))
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Line {line}: {exc}") from None
    return rows


def _factor(rows: list[Month]) -> float | None:
    old = sum(r.old_d for r in rows) / sum(r.old_o for r in rows)
    new = sum(r.new_d for r in rows) / sum(r.new_o for r in rows)
    return old / new if old > 0 and new > 0 else None


def audit(series: Iterable[Month], target: str, *, baseline_years: Iterable[int] = (2016, 2017, 2018),
          margin: float = 0.01, region: str = "this area") -> dict:
    """Return a verdict ('rose', 'fell' or 'cannot_say'), the reasons and a sentence safe to publish."""
    rows = sorted(series, key=lambda r: (r.year, r.month))
    by = {(r.year, r.month): r for r in rows}
    if len(by) != len(rows):
        raise ValueError("Each month may appear only once")
    if not isfinite(margin) or margin <= 0:
        raise ValueError("margin must be a positive number")
    try:
        year, month = map(int, target.split("-"))
        monthrange(year, month)
    except ValueError:
        raise ValueError("target must look like 2024-07") from None
    years = sorted(set(baseline_years))
    if not years or year in years:
        raise ValueError("The target year cannot belong to the baseline years")
    label = f"{month_name[month]} {year}"
    span = f"{years[0]}–{years[-1]}" if len(years) > 1 else str(years[0])
    numbers: dict[str, float | int | None] = {}

    def report(verdict: str, reasons: list[str]) -> dict:
        sentence = {
            "rose": f"The satellite fire-detection rate in {region} was higher in {label} than in the same month of {span}, after correcting for the change of satellite.",
            "fell": f"The satellite fire-detection rate in {region} was lower in {label} than in the same month of {span}, after correcting for the change of satellite.",
            "cannot_say": f"The available satellite data do not show whether fire detections in {region} rose or fell in {label} compared with the same month of {span}.",
        }[verdict]
        digest = hashlib.sha256(json.dumps([astuple(r) for r in rows]).encode()).hexdigest()
        return {"tool": "third_eye 0.1.0", "region": region, "target": target, "baseline_years": years,
                "verdict": verdict, "reasons": reasons, "sentence": sentence, "margin": margin,
                "unit": "fire cell-days per 1,000 usable cell-days", "numbers": numbers,
                "input_sha256": digest, "evaluated_against_reference": False}

    goal = by.get((year, month))
    if goal is None or goal.rate("new") is None:
        seen = goal.new_days if goal else 0
        length = monthrange(year, month)[1]
        return report("cannot_say", [f"The new satellite has {seen} of {length} days in {label}. Missing days are not days without fire."])
    base = [by.get((y, month)) for y in years]
    if any(r is None or r.rate("old") is None for r in base):
        return report("cannot_say", [f"The baseline is incomplete: the old satellite needs every {month_name[month]} of {span}."])
    training = [r for r in rows if r.year in years and r.rate("old") is not None and r.rate("new") is not None]
    if len(training) < MIN_TRAINING_MONTHS or len({r.year for r in training}) < MIN_TRAINING_YEARS:
        return report("cannot_say", [f"Only {len(training)} complete overlap months. At least {MIN_TRAINING_MONTHS} months across {MIN_TRAINING_YEARS} years are needed to learn a correction."])
    factor = _factor(training)
    if factor is None:
        return report("cannot_say", ["One satellite saw no fire in the overlap months, so no correction can be learned."])

    misses, predicted = [], []
    for held in sorted({r.year for r in training}):
        fold = _factor([r for r in training if r.year != held])
        if fold is None:
            return report("cannot_say", ["The correction cannot be tested on a year left out."])
        for r in training:
            if r.year == held:
                predicted.append(fold * r.rate("new"))
                misses.append(abs(r.rate("old") - predicted[-1]))
    relative = sqrt(sum(m * m for m in misses) / sum(p * p for p in predicted)) if any(predicted) else 0.0
    estimate = factor * goal.rate("new")
    baseline = 1000 * sum(r.old_d for r in base) / sum(r.old_o for r in base)
    error = median(misses) + relative * estimate
    change = estimate - baseline
    raw = goal.rate("new") - baseline
    numbers.update(training_months=len(training), factor=factor, baseline_rate=baseline,
                   new_satellite_rate=goal.rate("new"), corrected_rate=estimate, change=change,
                   error=error, needed_change=margin + error, uncorrected_change=raw)
    if abs(change) <= margin + error:
        reasons = [f"The corrected change ({change:+.4f}) is smaller than the change needed to answer (±{margin + error:.4f})."]
        if abs(raw) > margin:
            reasons.append(f"Without the correction the chart would show a {'rise' if raw > 0 else 'fall'} ({raw:+.4f}).")
        return report("cannot_say", reasons)
    reasons = [f"The corrected change ({change:+.4f}) is larger than the change needed to answer (±{margin + error:.4f})."]
    return report("rose" if change > 0 else "fell", reasons)
