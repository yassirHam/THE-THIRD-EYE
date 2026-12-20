# Does switching calibration by location help?

**A simpler rule had lower error.** Keep raw VIIRS for all 41 calibrated city boxes and apply Residual AI to California and British Columbia alone. This comparison uses previously examined 2022–2025 data. The rule and threshold choices were retrospective. Production models remain unchanged.

## Why zero matters

Of 1,377 eligible city box-months, 884 had a zero VIIRS rate. This does not establish fire absence. A candidate rule replaced the residual estimate with zero in those months.

| Aqua in the 884 months | Months | Original residual MAE | Zero rule MAE | Improved | Worsened |
|---|---:|---:|---:|---:|---:|
| Zero | 759 | 0.003395 | 0 | 521 | 0 |
| Positive | 125 | 0.038974 | 0.044550 | 0 | 89 |

For Maui in September 2025, Aqua recorded 0.24204 and VIIRS recorded zero. Replacing 0.00439 with zero increased absolute error from 0.23765 to 0.24204. Across all months, the zero rule reduced residual MAE in 37 of 41 boxes, tied in three and increased it in one. The number of boxes beating raw VIIRS rose from eight to 14.

## Comparison on the same eligible observations

The adaptive rule uses the zero-adjusted residual model if the 2016–2018 full factor is at least one and the range of leave-one-year-out factors divided by the full factor is at most 0.10. It uses raw VIIRS elsewhere. The gate inputs come from training folds, but selection after inspecting open results limits generalization.

Mean absolute error (MAE) uses detected fire cell-days per 1,000 usable land cell-days. Month-weighted columns give one vote to each eligible geography-month. The equal-location column averages location MAEs. The first two approaches below coincide with raw VIIRS on cities alone.

| Method | All 1,449 months | Equal location, 43 | Cities only, 1,377 months |
|---|---:|---:|---:|
| Raw cities, regional Residual AI | 0.017908 | 0.017908 | 0.018369 |
| Raw cities, regional single factor | 0.017929 | 0.017928 | 0.018369 |
| Adaptive | 0.018328 | 0.018335 | 0.018811 |
| Raw VIIRS | 0.018674 | 0.018638 | 0.018369 |
| Single factor | 0.020634 | 0.020628 | 0.021215 |
| Zero-adjusted residual | 0.021065 | 0.021064 | 0.021692 |
| Original residual | 0.022363 | 0.022372 | 0.023057 |

Raw VIIRS ranked first on cities alone. The adaptive rule selected the two regions and four cities. All four selected boxes had higher MAE than raw VIIRS, including Detroit (0.053449 versus 0.039028), Boulder (0.010945 versus 0.010120), Fresno (0.028242 versus 0.025569) and Sacramento (0.013917 versus 0.013487). All seven Moroccan boxes retained raw rates.

At spread thresholds 0.05, 0.10, 0.15 and 0.20 the pooled adaptive MAEs were 0.018236, 0.018328, 0.018650 and 0.018925. Neither the regions nor the city boxes form an independent new test. Some boxes overlap the broader regions.

Run `python benchmark/regime_adaptive_harmonizer.py` and `python -m pytest -q tests/test_regime_adaptive_harmonizer.py` to reproduce the comparison and check the frontend summary.
