# Adaptive estimator replay

This retrospective replay asks whether choosing a different existing rate estimator for each region and year would have reduced error in California and British Columbia. It uses the four frozen estimates and Aqua rates already published for the open benchmark.

## Selection and scoring

At the start of each calendar year, choose the estimator with the lowest pooled mean absolute error (MAE) on earlier eligible open months in the same region. The choice requires at least two earlier years with eligible months and at least 12 eligible months in total. Single-factor calibration is the fallback when either requirement fails. Exact ties in the published six-decimal rates are resolved by considering raw VIIRS, single-factor calibration, seasonal calibration and Residual AI in that order. The selected estimator stays fixed for the entire year. Each comparison scores the same eligible region-months, including months where the directional system would withhold a claim.

## Results

| Evaluation months | Raw VIIRS | Single factor | Seasonal | Residual AI | Adaptive replay |
|---|---:|---:|---:|---:|---:|
| All 72 eligible months, 2022 to 2025 | 0.024503 | 0.009516 | 0.013588 | **0.009088** | 0.009364 |
| 32 eligible months with enough prior history, 2024 to 2025 | 0.016275 | 0.009556 | 0.013150 | **0.009214** | **0.009214** |

The rule used its fallback for 2022 and 2023 in both regions. In 2024 and 2025 it selected Residual AI in both regions. It therefore matched the fixed Residual AI estimator once enough history was available, and had higher error across the full period including fallback. The replay shows no added accuracy from switching methods on these cases. The two-year and 12-month minimums are design choices for this exploratory comparison.

The underlying months were previously examined. The replay constrains which years influence each choice, but independent temporal validation would require new months and a selection rule fixed before scoring. The MAE measures rate agreement with Aqua. Directional accuracy, uncertainty and applicability to other regions require separate evaluation.

Run `python benchmark/adaptive_replay.py` from the repository root to print the selection for each region and year, the amount of earlier evidence and the common-cohort MAEs.
