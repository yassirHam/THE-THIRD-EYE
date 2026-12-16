# Open-benchmark robustness checks

Run `python benchmark/open_robustness.py` from the repository root. The script uses the 72 eligible California and British Columbia region-months in the 2022 to 2025 open evaluation and the frozen residual model.

## Calendar-month influence

The pooled MAE gain is single-factor MAE minus residual AI MAE, in detected fire cell-days per 1,000 usable land cell-days. The pooled gain is 0.0004275. The script omits each of the 37 calendar months represented in the eligible cohort in turn, removing all eligible cases for that month from both regions. The remaining gain ranges from 0.0001189 after omitting June 2025 to 0.0008790 after omitting August 2023. Every single-month omission retains a positive pooled gain. The separate year-block sensitivity analysis shows why this conclusion depends on the size of the block removed. Calendar-month omissions are descriptive and provide no confidence interval. [Year-block calculation](../benchmark/year_block_sensitivity.py)

## Decision coverage with different allowances

The comparison applies a fixed grid of multipliers to the frozen error allowance. Aqua directions and the practical margin are held fixed. Eligible coverage is issued directions divided by 72. Decisive coverage is the share of the 48 months where Aqua shows a decisive direction and the system issues a direction, including any reversals.

| Error allowance multiplier | Issued | Agreed with Aqua | Unsupported | Reversed | Eligible coverage | Decisive coverage |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 45 | 42 | 3 | 0 | 62.5% | 87.5% |
| 0.5 | 40 | 40 | 0 | 0 | 55.6% | 83.3% |
| 1 (frozen setting) | 38 | 38 | 0 | 0 | 52.8% | 79.2% |
| 1.5 | 31 | 31 | 0 | 0 | 43.1% | 64.6% |
| 2 | 28 | 28 | 0 | 0 | 38.9% | 58.3% |

Unsupported means the system issued a direction when Aqua's change fell within the practical margin. Reversed means it issued the opposite direction on a decisive Aqua case. These results describe previously examined months. A zero count in this sample gives no guarantee about new observations. The results support no change to the frozen operating threshold.
