"""Synthetic-only rehearsal of the draft 2026 coverage rules. No file I/O."""

from calendar import monthrange
from hashlib import sha256


FOOTPRINTS = {"GAUL-3218": 473731, "GAUL-826": 1101703}
PRODUCTS = {"aqua": "MYD14A1.061", "viirs": "VNP14A1.002"}
MONTHS = tuple(f"2026-{month:02d}" for month in range(1, 11))
DATES = tuple(f"{month}-{day:02d}" for number, month in enumerate(MONTHS, 1)
              for day in range(1, monthrange(2026, number)[1] + 1))
REVISION = "synthetic-v1"
FIELDS = frozenset({
    "region", "sensor", "date", "product", "revision", "footprint", "footprint_sha256",
    "archive_status", "present", "file_sha256", "D", "O", "P",
})


def synthetic_digest(*parts):
    """Predictable fixture identities only. These cannot authenticate any real file."""
    return sha256("|".join((REVISION, *parts)).encode("ascii")).hexdigest()


def _validate(row, region, sensor, day):
    footprint = FOOTPRINTS[region]
    if (row["revision"] != REVISION or row["product"] != PRODUCTS[sensor]
            or type(row["footprint"]) is not int or row["footprint"] != footprint
            or row["footprint_sha256"] != synthetic_digest("geometry", region)):
        raise ValueError("Synthetic provenance mismatch")
    if (type(row["present"]) is not bool or row["archive_status"] not in ("present", "absent")
            or row["present"] != (row["archive_status"] == "present")):
        raise ValueError("Unresolved retrieval or inconsistent presence indicator")
    d, o, p = row["D"], row["O"], row["P"]
    if not row["present"]:
        if any(value is not None for value in (d, o, p, row["file_sha256"])):
            raise ValueError("Absent records require null counts and file digest")
        return "absent_file", False
    if row["file_sha256"] != synthetic_digest("file", region, sensor, day):
        raise ValueError("Synthetic file identity mismatch")
    if not all(type(value) is int for value in (d, o, p)) or not 0 <= d <= o <= p <= footprint:
        raise ValueError("Invalid daily counts")
    return ("partial_footprint" if p < footprint else None), o > 0


def audit(rows):
    """Validate the full fixed grid, then return a count-free region-month ledger."""
    inventory = {(r, s, day): None for r in FOOTPRINTS for s in PRODUCTS for day in DATES}
    for row in rows:
        if type(row) is not dict or row.keys() != FIELDS:
            raise ValueError("Unexpected inventory schema")
        key = (row["region"], row["sensor"], row["date"])
        if not all(type(v) is str for v in key) or key not in inventory:
            raise ValueError("Unexpected inventory key")
        if inventory[key] is not None:
            raise ValueError("Duplicate inventory entry")
        inventory[key] = _validate(row, *key)
    if None in inventory.values():
        raise ValueError("Incomplete inventory. Explicit absence required")

    ledger = []
    accepted = {r: [] for r in FOOTPRINTS}
    for region in FOOTPRINTS:
        for month in MONTHS:
            dates = [day for day in DATES if day.startswith(month)]
            exclusions = []
            for sensor in PRODUCTS:
                issues = {}
                complete = True
                has_support = False
                for day in dates:
                    issue, positive = inventory[region, sensor, day]
                    if issue:
                        issues.setdefault(issue, []).append(day)
                    if issue == "absent_file":
                        complete = False
                    has_support |= positive
                # Only a complete series of reported zeros proves zero monthly support.
                if complete and not has_support:
                    issues["zero_monthly_support"] = dates
                for reason, affected in issues.items():
                    exclusions.append({"sensor": sensor, "reason": reason, "dates": affected})
            if not exclusions:
                accepted[region].append(month)
            ledger.append({"region": region, "month": month, "eligible": not exclusions,
                           "exclusions": exclusions})

    by_region = {r: len(months) for r, months in accepted.items()}
    total = sum(by_region.values())
    failures = []
    if total < 14:
        failures.append("fewer_than_14_total")
    for region, months in accepted.items():
        if len(months) < 6:
            failures.append(f"{region}:fewer_than_6")
        if not set(months).intersection(MONTHS[:5]):
            failures.append(f"{region}:missing_jan_may")
        if not set(months).intersection(MONTHS[5:]):
            failures.append(f"{region}:missing_jun_oct")
    return {
        "synthetic_only": True, "planned_months": len(ledger),
        "eligible_months": total, "eligible_by_region": by_region,
        "floor_met": not failures, "stop_reasons": failures, "ledger": ledger,
    }
