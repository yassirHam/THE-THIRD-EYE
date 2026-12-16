# What the learned correction contributes

Run `python benchmark/decision_contribution.py` from the repository root. It compares the same 72 eligible California and British Columbia region-months from 2022 to 2025 using the public site's frozen predictions. A direction counts as supported when it agrees with a decisive Aqua reference direction. A reversal opposes a decisive reference direction. An unsupported direction is issued when Aqua falls within the practical margin.

| Published method | Issued | Correct | Reversals | Unsupported | Same direction on 38 AI-issued cases | Correct cases gained / lost with AI |
|---|---:|---:|---:|---:|---:|---:|
| Residual AI + uncertainty allowance | 38 | 38 | 0 | 0 | 38 | |
| Raw VIIRS | 46 | 43 | 0 | 3 | 37 | 1 / 6 |
| Single factor | 45 | 42 | 1 | 2 | 38 | 0 / 4 |
| Seasonal ratio | 44 | 42 | 0 | 2 | 38 | 0 / 4 |
| Single factor + uncertainty allowance (ablation) | 36 | 36 | 0 | 0 | 36 | 2 / 0 |

The single-factor and seasonal estimates agreed with Aqua on every case the AI published. At the published settings, the learned correction added two correct directions over the uncertainty-gated ablation, in California in June 2022 and British Columbia in December 2023. Raw, single-factor and seasonal estimates also indicated the correct directions in both cases. The ungated single-factor estimate reversed the Aqua direction in British Columbia in November 2022. Residual AI withheld that direction and both unsupported single-factor directions.

| Published method | MAE across all 72 eligible months | MAE across the same 38 AI-issued months |
|---|---:|---:|
| Residual AI | 0.009089 | 0.012252 |
| Raw VIIRS | 0.024503 | 0.041961 |
| Single factor | 0.009516 | 0.011834 |
| Seasonal ratio | 0.013588 | 0.020652 |
| Single factor with the residual removed | 0.009516 | 0.011834 |

Adding the learned residual reduced the pooled rate error by about 4.49% compared with single-factor calibration. On the subset where the AI issued a direction, the single-factor estimate was closer on average. The same-month comparison applies to all methods in each column. These errors use the bundle's rounded rates in detected fire cell-days per 1,000 usable land cell-days. The ablation retains the single-factor rate and recomputes the allowance before deciding whether to issue a direction.

These comparisons describe the published open cohort at its frozen operating settings. The ungated methods can issue more directions. Use the risk-coverage analysis to compare methods at the same number of issued claims. The audit measures agreement with Aqua and leaves the sealed evaluation outside its scope.
