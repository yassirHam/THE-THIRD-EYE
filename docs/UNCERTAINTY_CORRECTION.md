# A conservative year-by-year check on the published scale

## Rule fixed before this replay

The [monthly replay](MONTHLY_UNCERTAINTY.md) already exposed the 2025
coverage shortfall. This is one retrospective candidate, with no search
over alternatives. It cannot supply an independent test.

For a region and test year, keep the published scale as the minimum
half-width. For each earlier open year in that region, divide each eligible
month's absolute Residual AI rate error against Aqua by its published
scale. Sort the ratios and take the one-based rank ceil(0.8 × (n + 1)),
where n counts that year's eligible months. Keep the 80% target from the
monthly replay. Skip years with fewer than four months because that rank
would exceed n. Use the largest of 1 and all supported earlier-year
quantiles as a single multiplier throughout the test year. With no
supported years use 1. Round the resulting half-width up to a millionth.

This rule gives each season a separate check even when it contributed
few months. A difficult year can widen every subsequent interval in its
region, which can hurt precision and suppress useful claims. The rule
cannot anticipate a new error regime. It offers no coverage guarantee.

Use 2022 for initial history and compare the published and candidate
allowances on 2023–2025. Preserve the frozen point estimate and the
practical margin of 0.010. Issue a direction only when the absolute
baseline-relative effect exceeds this margin plus the allowance.
Report coverage, mean half-width, interval score, issued accuracy,
unsupported directions, reversals and withheld decisive Aqua cases.
Inspect 2025 misses and changed cases after scoring. Do not update the
rule from those findings.

## Verdict after scoring

**Keep the published model.** The wider intervals cover three more
observations, all in 2025. The mean interval score worsens in every
region-year where the allowance increases. Each score equals twice the
half-width plus ten times the distance outside the interval. A lower
score rewards narrower intervals and smaller misses.

Each arrow goes from published to candidate. Widths and scores use
detected fire cell-days per 1,000 usable land cell-days. Directional
results were unchanged, including zero unsupported claims and zero
reversals in every row. Clear withheld counts are a subset of all
withheld months, where Aqua exceeded the practical margin.

| Region and year | Multiplier | Covered | Mean half-width | Mean score | Correct / issued | Withheld (clear) |
|---|---:|---:|---:|---:|---:|---:|
| California 2023 | 1 | 11/11 | 0.012736 | 0.025473 | 4/4 | 7 (2) |
| California 2024 | 1 | 6/7 | 0.012414 | 0.036042 | 4/4 | 3 (0) |
| California 2025 | 1.596 | 7 → 9 of 10 | 0.012719 → 0.020298 | 0.040911 → 0.041989 | 5/5 | 5 (2) |
| British Columbia 2023 | 1 | 9/11 | 0.024917 | 0.068396 | 8/8 | 3 (0) |
| British Columbia 2024 | 1.173 | 7/7 | 0.017206 → 0.020179 | 0.034413 → 0.040357 | 3/3 | 4 (2) |
| British Columbia 2025 | 1.173 | 6 → 7 of 8 | 0.017277 → 0.020262 | 0.055999 → 0.056460 | 4/4 | 4 (1) |
| All 2025 | — | 13 → 16 of 18 | 0.014745 → 0.020282 | 0.047617 → 0.048421 | 9/9 | 9 (3) |
| All test years | — | 46 → 49 of 54 | 0.016425 → 0.018656 | 0.044127 → 0.045165 | 28/28 | 26 (7) |

## Why 2025 fell short

Four of five published misses occurred in August or September. Both
regions underestimated Aqua in August. In September they missed in
opposite directions. California also slightly exceeded its allowance
in November. All five directional calls still agreed with Aqua.

| 2025 case | Estimate minus Aqua | Published half-width | Candidate half-width | Candidate covers |
|---|---:|---:|---:|---|
| California Aug | −0.019799 | 0.014597 | 0.023295 | Yes |
| California Sep | +0.024042 | 0.014192 | 0.022649 | No |
| California Nov | +0.012937 | 0.012516 | 0.019974 | Yes |
| British Columbia Aug | −0.010345 | 0.009491 | 0.011131 | Yes |
| British Columbia Sep | −0.036865 | 0.020564 | 0.024116 | No |

California's multiplier came from a single October 2024 miss because
the required rank was seven of seven. British Columbia's came from the
tenth of eleven errors in 2023. The rule widened 25 intervals, including
seven in British Columbia in 2024 that already covered Aqua. Mean
half-width rose 37.6% in 2025 and 13.6% overall. The five misses do
not establish a seasonal cause. These dependent, previously examined
observations cannot establish how the rule will perform on new years.

Run `python benchmark/uncertainty_correction.py` for every changed
width, published miss and earlier-year quantile. Run
`python -m pytest -q tests/test_uncertainty_correction.py` for checks.
