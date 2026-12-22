# Does switching calibration by location help?

This page records the **original v1 study**. Its fixed sample of 41 calibrated cities and two regions supports reproduction of the original analysis. The [repaired v2 audit](CITY_DIRECTION_AUDIT.md) covers 42 calibrated cities. The [city uncertainty study](CITY_UNCERTAINTY.md) tests a different question, whether a method should withhold a direction.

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

## Repaired V2 update (42 calibrated cities / 44 geographies)

Publishing [`frontend/src/content/regimeHarmonizerV2.json`](../frontend/src/content/regimeHarmonizerV2.json) from [`global_cities_summary_v2.json`](../frontend/public/artifacts/global_cities/global_cities_summary_v2.json) adds January observations and New Orleans (`US-NEWORLEANS`), covering **44 calibrated geographies** (`2` regions + `42` cities, `1,643` total eligible months; `1,571` city box-months).

- **V2 zero-detection audit (`1,571` city box-months):** `1,032` (`65.7%`) had zero VIIRS detections (`896` Aqua-zero months where forcing zero reduced MAE `0.003094 → 0.000000` with `629` improved and `0` worsened; `136` Aqua-positive months where forcing zero worsened MAE `0.037635 → 0.042840` with `100` worsened and `0` improved). Forcing zero improved residual MAE in `36/42` cities, tied in `3`, and worsened `3`; cities beating raw rose from `11/42` to `17/42`.
- **V2 44-geography MAE comparison (`threshold = 0.10`):**

| Method (V2) | Month-weighted (1,643 mo) | Equal geography (44) | Cities only (42 cities, 1,571 mo) | Cities equal-geo (42) |
|---|---:|---:|---:|---:|
| Raw cities, regional Residual AI | **0.017953** | **0.017899** | 0.018359 | 0.018316 |
| Raw cities, regional single factor | 0.017971 | 0.017919 | 0.018359 | 0.018316 |
| Adaptive (`threshold = 0.10`, 5 selected) | 0.018345 | 0.018293 | 0.018769 | 0.018728 |
| Raw VIIRS | 0.018628 | 0.018612 | **0.018359** | **0.018316** |
| Single factor | 0.020325 | 0.020255 | 0.020821 | 0.020763 |
| Zero-adjusted residual | 0.020711 | 0.020632 | 0.021244 | 0.021179 |
| Original residual | 0.021968 | 0.021890 | 0.022558 | 0.022496 |

- **LOYO spread gating results (V2):** At `spread_threshold = 0.10`, the rule selected `5` geographies (California `0.004837`, British Columbia `0.012401`, Detroit `0.028743`, Fresno `0.070517`, Sacramento `0.057884`; Boulder dropped out relative to V1 and New Orleans failed the spread threshold with `ex_2018 = 5.107224`). All 3 selected cities still had higher `residual_ai_zp` MAE than raw VIIRS (`Detroit`: `0.050611` vs `0.036715`; `Fresno`: `0.025684` vs `0.023257`; `Sacramento`: `0.013393` vs `0.012384`), and all 7 Moroccan cities retained raw rates (`0.017554`). At spread thresholds `0.05`, `0.10`, `0.15`, and `0.20`, the rule selected `3`, `5`, `8`, and `10` geographies with month-weighted MAEs `0.018265`, `0.018345`, `0.018297`, and `0.018688` (equal-geography `0.018215`, `0.018293`, `0.018243`, and `0.018630`).
