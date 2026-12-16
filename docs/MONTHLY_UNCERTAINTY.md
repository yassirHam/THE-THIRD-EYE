# Monthly uncertainty on the open benchmark

**Neither monthly calibration reached its 80% coverage target.** The
published error allowance covered more observations, but its coverage
fell to 72.2% in 2025. This retrospective diagnostic leaves the production
model and all published decisions unchanged.

## Results on 54 eligible region-months in 2023–2025

The interval around a frozen Residual AI rate covers Aqua when the
absolute rate error is at most the half-width. All widths use detected
fire cell-days per 1,000 usable land cell-days. Direction is a separate
decision. Issue an increase or decrease only when the absolute estimated
change from the historical Aqua baseline exceeds the practical margin
of 0.010 **plus** the half-width. Score issued directions against the
Aqua change classified with the practical margin alone.

| Extra allowance | Aqua covered | Mean half-width | Mean interval score ↓ | Correct / issued | Withheld |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed at 0.010 | 34/54 (63.0%) | 0.010000 | 0.058649 | 28/28 | 26 |
| Published learned scale | 46/54 (85.2%) | 0.016425 | 0.044127 | 28/28 | 26 |
| Prior absolute errors | 39/54 (72.2%) | 0.012837 | 0.058760 | 29/29 | 25 |
| Prior scaled errors | 40/54 (74.1%) | 0.013778 | 0.045660 | 29/29 | 25 |
| Nested selection | 37/54 (68.5%) | 0.011764 | 0.056380 | 29/29 | 25 |

Every method abstained on 25 or 26 months. No issued direction reversed
the Aqua direction or claimed a change within the Aqua practical margin.
That conditional accuracy says little about the withheld cases. The
fixed and published allowances serve as comparisons and carry no nominal
coverage promise.

### Published scale by year

| Test year | Aqua covered | Mean half-width | Issued |
| --- | ---: | ---: | ---: |
| 2023 | 20/22 (90.9%) | 0.018827 | 12 |
| 2024 | 13/14 (92.9%) | 0.014810 | 7 |
| 2025 | 13/18 (72.2%) | 0.014745 | 9 |

### Reliability of the monthly calibrators

| Nominal | Absolute errors | Scaled errors |
| --- | ---: | ---: |
| 50% | 18/54 (33.3%) | 14/54 (25.9%) |
| 65% | 32/54 (59.3%) | 30/54 (55.6%) |
| 80% | 39/54 (72.2%) | 40/54 (74.1%) |

## How the replay works

1. Filter to eligible open months in California and British Columbia.
   Reserve 2022 for initial calibration (nine months per region). Before
   each test year, use only earlier complete years from the same region.
   Each region supplies 9, 20 and 27 earlier observations for 2023, 2024
   and 2025 respectively. All methods score the same months, including
   those where the original system abstained.
2. For nominal coverage p and n earlier errors, take the sorted error at
   one-based rank ceil((n + 1)p). Reject ranks above n. The absolute
   method uses this value directly. The scaled method first divides each
   error by its published scale, then multiplies the selected quantile
   by the new month's scale and rounds up to the next millionth if needed.
3. Nested selection chooses only the **interval method** at 80%, keeping
   the point estimator fixed. Compare the two calibrators on completed
   earlier validation years, each itself calibrated only on its past.
   Minimize total interval score over those months. The score equals
   twice the half-width plus ten times the distance outside the band.
   Default to absolute errors for ties or no validation years (2023).
   Both regions selected scaled errors in 2024 using 2023, and in 2025
   using 2023 and 2024. The two lower nominal levels never enter selection.

Months within a fire season can be dependent. Only three test years are
available, and changing coverage excludes some months. The quantile rule
does not guarantee future coverage under these conditions. The open data
were previously examined. Replaying earlier-year choices cannot replace
independent evaluation on untouched observations. Aqua is a satellite
reference and supplies no independent incident counts.

Run `python benchmark/monthly_uncertainty.py` for the pooled and regional
fold results and `python -m pytest -q tests/test_monthly_uncertainty.py`
for the checks.
