# California satellite rates and CAL FIRE records

**Residual AI and raw VIIRS gave the same ordering in all 45 comparisons.**
Both moved in the same direction as CAL FIRE counts in 35 comparisons and
in opposite directions in 10. This exploratory check shows no ordering
advantage for the learned correction.

| Statewide satellite series, 2022–2025 | Same direction as counts | Opposite | Unresolved |
| --- | ---: | ---: | ---: |
| MODIS Aqua | 36 | 9 | 0 |
| Raw VIIRS | 35 | 10 | 0 |
| Single-factor VIIRS | 35 | 10 | 0 |
| Seasonal VIIRS | 35 | 10 | 0 |
| Residual AI | 35 | 10 | 0 |

For example, CAL FIRE recorded 314 fires in October 2023 and 346 in
October 2024 in its State Responsibility Area (SRA). Over those two
Octobers, the statewide residual estimate fell by 0.028165 detected
fire cell-days per 1,000 usable land cell-days.

## Sources and coverage

We used every year of the open California benchmark. Each monthly count
comes from the **fires** chart in Figure 9 of the [CAL FIRE Redbooks](https://www.fire.ca.gov/our-impact/statistics).
The twelve counts for each year sum to the State Responsibility total
on PDF page 6. The [transcription](../benchmark/cal_fire_sra.json)
includes the original links.

| Redbook and PDF page | Annual SRA fires | Eligible satellite months | Excluded months |
| --- | ---: | ---: | --- |
| [2022, p. 48](https://34c031f8-c9fd-4018-8c5a-4159cdff6b0d-cdn-endpoint.azureedge.net/-/media/calfire-website/misc-doc/2022-redbook---wildfire-activity-statistics.pdf?hash=77EE5093000CF6BF793B703BF951CC26&rev=1c2ac22a02b24a66b42d638024e3c0e5#page=48) | 3,333 | 9 | Apr, Jul, Aug |
| [2023, p. 50](https://34c031f8-c9fd-4018-8c5a-4159cdff6b0d-cdn-endpoint.azureedge.net/-/media/calfire-website/our-impact/fire-statistics/2023_redbook_final.pdf?hash=9593161EBE9D4EAC55B5ACD30F46228A&rev=e3ba4cccf9fe4d0e97a921189d85baaf#page=50) | 3,236 | 11 | Jul |
| [2024, p. 56](https://34c031f8-c9fd-4018-8c5a-4159cdff6b0d-cdn-endpoint.azureedge.net/-/media/calfire-website/our-impact/fire-statistics/2024_redbook_final.pdf?hash=B582200D6531921DC40B3AB1976D1180&rev=d0681f53a38b40dc968658ab8852a920#page=56) | 3,554 | 7 | May, Jun, Jul, Sep, Nov |
| [2025, p. 53](https://34c031f8-c9fd-4018-8c5a-4159cdff6b0d-cdn-endpoint.azureedge.net/-/media/calfire-website/our-impact/fire-statistics/2025_redbook_final.pdf?hash=5DAD3D413F42E51478A0111281078D60&rev=56dd7f891d5d4da5a9b959f71a0f6c00#page=53) | 3,693 | 10 | Jul, Dec |

Both months in each comparison must have `paired_comparison_eligible`
set to true in the published benchmark. Missing days or tiles excluded
11 of 48 months. No July qualified. The earlier transcription covered
2022, 2023 and 2025 only. Those 30 eligible months yielded 27 comparisons,
with 22 agreements for Aqua and 21 for each VIIRS method. Adding the
verified 2024 record contributes seven months and 18 comparisons.

## Interpretation and reproduction

For each calendar month, compare every eligible pair of years, subtracting
the earlier value from the later one. Equal fire counts or absolute rate
differences of at most 0.000001 are unresolved to allow for rounding.
These are point estimates, including months when the system withheld a
direction against its historical baseline. This exercise never changes
the baseline, trains a model or scores its published claims.

The SRA covers only part of California. A single fire may produce many
detected cell-days or none. These comparisons cannot establish fire counts,
burned area, or prediction accuracy. They reuse months, so the 45 pairs
are statistically dependent. Even a small count change can affect the
ordering.

From the repository root, run `python benchmark/environmental_comparison.py`
for all paired differences and `python -m pytest -q tests/test_environmental_comparison.py`
for the focused checks.

## Burned-area check (CAL FIRE SRA monthly acres)

Using the identical Graphic Figure 9 pages from the 2022–2025 CAL FIRE Redbooks
(`benchmark/ca_burned_area.json`, where every year's 12 monthly acres sum identically
to the State Responsibility Area annual total on PDF page 6 Table 1: `70,933` in 2022,
`24,971` in 2023, `430,791` in 2024, and `76,997` in 2025; total **603,692 acres**),
we compared the same 37 eligible statewide months (`45` contrasts, `18` peak May–Oct):

| Statewide series (37 eligible months / 45 contrasts) | All 45 contrasts (same / opp) | Peak May–Oct 18 contrasts (same / opp) | Spearman ρ vs SRA acres | Spearman ρ vs SRA counts |
|---|---:|---:|---:|---:|
| MODIS Aqua | 31 / 14 | 13 / 5 | 0.4279 | 0.4708 |
| Raw VIIRS | 32 / 13 | 13 / 5 | 0.4478 | 0.4813 |
| Single-factor VIIRS | 32 / 13 | 13 / 5 | 0.4478 | 0.4813 |
| Seasonal VIIRS | 32 / 13 | 13 / 5 | 0.4424 | 0.4585 |
| Residual AI | 32 / 13 | 13 / 5 | 0.4346 | 0.4704 |

All four VIIRS series matched CAL FIRE SRA burned-acres direction in 32 of 45
contrasts (13 of 18 in peak May–Oct), with comparable Spearman rank correlation
across methods (`0.4346` Residual AI vs `0.4478` raw) and no learned-correction
ordering advantage. The SRA excludes federal USFS lands, so statewide satellite
cell-days and SRA burned acres still measure distinct footprints.

Reproduce offline with `python benchmark/ca_burned_area.py` and
`python -m pytest -q tests/test_ca_burned_area.py`.
