# Synthetic eligibility audit

`benchmark.eligibility_audit.audit(rows)` rehearses the coverage rules in
the [draft evaluation protocol](UNSEEN_EVALUATION_PROTOCOL.md) using
invented records. It performs no file or network access and computes no
rates, predictions or model scores. Nothing here establishes that a
candidate archive exists, is unseen, or meets the coverage floor.

## Fixed inventory

Each of 304 UTC dates from January 1 through October 31, 2026 requires
one row for every region and sensor combination. This makes 1,216 unique
rows. The function accepts no override for months, products, footprints,
exclusions or minimum sample size.

| Fields | Required synthetic values |
| --- | --- |
| `region`, `footprint` | GAUL-3218 with 473,731 cells or GAUL-826 with 1,101,703 cells |
| `sensor`, `product` | aqua with MYD14A1.061 or viirs with VNP14A1.002 |
| `date` | Exact YYYY-MM-DD UTC date in the fixed window |
| `revision`, `footprint_sha256` | synthetic-v1 and the fixture identity for that region's geometry |
| `archive_status`, `present` | present and true, or absent and false |
| `file_sha256` | Synthetic identity for the exact region, sensor and day when present, otherwise null |
| `D`, `O`, `P` | Integers satisfying 0 ≤ D ≤ O ≤ P ≤ footprint when present. All three must be null when absent. |

Unknown fields, duplicate or missing rows, unexpected dates, unresolved
retrievals, inconsistent indicators, incorrect identities and invalid
counts stop the audit with a validation error. An absent observation
requires its own explicit inventory row.

## Coverage ledger

The function returns all 20 region-months. Each exclusion includes
the sensor, affected dates and reason. A missing file or even one
unprocessed land cell disqualifies the month. For each sensor with
all files present, at least one day must have positive usable support.
This is equivalent to a positive monthly O total because O is
nonnegative. When a file is absent the total is unknown, so the ledger
reports missingness without inferring zero support.

The floor requires at least 14 eligible months overall, six per region,
and one in each of January–May and June–October per region. Any failure
sets `floor_met` to false and lists every violated condition. Passing
only describes feasibility in the synthetic fixture. No daily or monthly
sensor measurements, file digests or performance metrics are returned.

## Limits and checks

Predictable synthetic digests test identity mismatches. They provide no
authentication or proof of real geography. A real audit would require
independent registration, non-exposure review, a signed configuration,
actual geometry and file verification, and a custodian-controlled
retrieval log. Keep real records outside this fixture.

Run `python -m pytest -q tests/test_eligibility_audit.py` from the project
root to exercise the guard with synthetic rows.
