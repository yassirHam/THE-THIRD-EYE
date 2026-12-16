# British Columbia ignition records and satellite rates

**Raw VIIRS agreed with the direction of the recorded fire-count change
in 26 of 41 contrasts. Residual AI agreed in 25.** The two methods gave
different orderings only for January 2024 versus January 2025. Fire
records fell from five to one, while the residual estimate rose by
0.000728 detected fire cell-days per 1,000 usable land cell-days.

| Province-wide monthly series | Same | Opposite | Unresolved |
| --- | ---: | ---: | ---: |
| MODIS Aqua | 23 | 17 | 1 |
| Raw VIIRS | 26 | 14 | 1 |
| Single-factor VIIRS | 26 | 14 | 1 |
| Seasonal VIIRS | 26 | 14 | 1 |
| Residual AI | 25 | 15 | 1 |

From January 2022 to January 2023, recorded ignitions increased from zero
to three and the residual estimate rose by 0.009982. In March of the same
years, recorded ignitions rose from 14 to 30 while the estimate fell by
0.001610. Both Februaries had two records, so the ordering is unresolved.

## Records and boundaries

The [BC Wildfire Service historical incident layer](https://open.canada.ca/data/en/dataset/e2dadc60-292f-4d98-b42b-56ca9e4fe694)
includes several types of incident. The [provincial season](https://news.gov.bc.ca/releases/2020FLNR0025-000815)
runs April through March. A fire-year filter alone can miss early calendar
months. We queried the [provincial WFS](https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetCapabilities)
by **ignition date**, one calendar year at a time, from January 2022
through December 2025. Each query includes January 1 and excludes the
following January 1. This includes the initial January–March even when
the assigned season started earlier. Dates follow the source's calendar
labels with no local time conversion.

| Calendar year | Dated records returned | Exact Fire type | Outside nominal season |
| --- | ---: | ---: | ---: |
| 2022 | 1,921 | 1,788 | 7 |
| 2023 | 2,387 | 2,296 | 15 |
| 2024 | 1,859 | 1,724 | 21 |
| 2025 | 1,501 | 1,365 | 11 |

The 16 December 2026 [aggregate](../benchmark/bc_incidents.json) contains
7,173 fires. We excluded 493 Nuisance Fire and two Duplicate records.
Every query must return as many features as matched. A combined
fire-year download would have stopped at 10,000 of 13,335 records.
The code validates dates, checks each fire label against the fire year
and number, deduplicates on that pair, and stops on conflicting dates.
There were no repeated Fire keys.

A separate metadata-only count for **fire years** 2022–2025 found 5,648
null ignition dates across all types and none among 7,192 Fire records.
The season and calendar populations differ. We never assign missing
dates to months. These checks cannot establish complete reporting,
precise ignition times or correct geography for every point.

## Comparison and limits

As in [California](ENVIRONMENTAL_COMPARISON.md), both months must have
passed the open benchmark's paired coverage checks. Of 48 region-months,
35 were eligible. They yield 41 same-calendar-month comparisons across
years. No July qualified. Compare later minus earlier, keeping ties in
counts or absolute rate changes at most 0.000001 unresolved. Restricting
the count series to nominal season matches removes 54 records. Residual
AI then yields 24 same, 14 opposite and 3 unresolved versus 25, 13 and
3 for raw VIIRS.

Monthly counts assign each incident to its recorded ignition month.
Satellite detections can recur across many cells and dates or miss a fire.
The provincial service's reporting extent can differ from the satellite
land mask. The comparisons reuse months and include point estimates for
which the claim checker abstains. This is descriptive evidence of
agreement and disagreement. It cannot establish predictive accuracy,
fire size, or the reliability of individual directional claims.

## Reproduce

- `python benchmark/bc_incidents.py` retrieves the public layers and prints
  the compact aggregate. Archive revisions can change the result.
- `python benchmark/bc_environmental_comparison.py` uses the local aggregate
  and public benchmark to print every contrast. Call `report(aligned=True)`
  for the season check. The function `frontend_summary()` builds the
  two-region UI extract from the California and BC reports.
- `python -m pytest -q tests/test_bc_environmental_comparison.py` verifies
  aggregation, exclusions, comparisons and frontend parity offline.

## Burned-area check (`CURRENT_SIZE`, hectares)

Using the identical BC Wildfire Service WFS layer and 7,173 verified Fire
records (`0` null sizes across `2022–2025`, totaling **4,997,721.79 ha**:
`133,789.58` ha in 2022, `3,886,155.70` ha in 2023, `371,940.04` ha in 2024,
and `605,836.47` ha in 2025), we also compared satellite detection rates
against monthly burned hectares attributed to ignition month:

| Province-wide series (35 eligible months / 41 contrasts) | All 41 contrasts (same / opp) | Peak May–Oct 16 contrasts (same / opp) | Spearman ρ vs burned ha | Spearman ρ vs ignition counts |
|---|---:|---:|---:|---:|
| MODIS Aqua | 23 / 18 | 11 / 5 | 0.4030 | 0.4789 |
| Raw VIIRS | 24 / 17 | 12 / 4 | 0.3591 | 0.4361 |
| Single-factor VIIRS | 24 / 17 | 12 / 4 | 0.3591 | 0.4361 |
| Seasonal VIIRS | 24 / 17 | 12 / 4 | 0.4062 | 0.4679 |
| Residual AI | 23 / 18 | 12 / 4 | 0.4339 | 0.5076 |

Because `CURRENT_SIZE` attributes each wildfire's final burned area to its
ignition month rather than the months it actively burned, multi-month megafires
and low-fire winter months (Nov–Mar) still create sign disagreements across
all satellite series. During peak fire season (May–Oct), every VIIRS series
matched burned-hectare direction in 12 of 16 contrasts, and Residual AI
recorded the highest rank correlation across all 35 eligible months against
both burned hectares (`ρ = 0.4339`) and ignition counts (`ρ = 0.5076`).

Reproduce offline with `python benchmark/bc_burned_area.py` and
`python -m pytest -q tests/test_bc_burned_area.py`.
