# Nested uncertainty calibration

**Experimental replay on previously examined months.** The [temporal audit](TEMPORAL_LEAKAGE_AUDIT.md) identified a training dependency in the published error scale. The experiment isolates that dependency while preserving the frozen point estimates. No production model, threshold or public artifact is replaced.

Run from the repository root with `python -m science.methods.nested_uncertainty`. The [module](../science/methods/nested_uncertainty.py) prints a JSON report and reads local public artifacts only. Run `python -m pytest tests/science/test_nested_uncertainty.py tests/test_monthly_uncertainty.py tests/test_uncertainty_correction.py -q` for the related regression checks.

## Training reconstruction and parity

No isolated training parquet was identified in the checkout. The training reconstruction selects 2016–2018 ISO weeks from the two published nonsealed `calendar.*.json` files under `frontend/public/artifacts/artifacts/ieee-real-ca-bc-v1/GAUL-*/stage_a_own_support_v1/own_support_all_conf/2002-07_to_2025-12_ex_sealed_2020_2021/`. These calendars also contain public dates outside training. Selection happens before constructing any feature, target or fold. The experiment uses no sealed dates, proposed new observations or private parquet inputs.

The experiment requires both sensors for all 156 ISO weeks per region. Each Monday and Sunday must match the ISO year and week. Reject duplicates, partial file calendars, invalid counts, insufficient processed coverage, annual support below one footprint per sensor or any training year without positive detections on both sensors. Weekly rates and usable fractions are recomputed from counts with the builder's fixed footprint sizes of 473,731 and 1,101,703 cells.

The annual Stage A factor uses 100% processed coverage. The original residual training rows and fold factors use the 99% threshold. British Columbia VIIRS in 2017-W22 has seven files and 99.99764% processed coverage. This accounts for the difference between the 155 complete weeks for the British Columbia full Stage A factor and 156 weeks in its ridge fit. California uses 156 weeks for both. This distinction does not change the 100% monthly eligibility rule.

The full factors reproduce [the registry](../benchmark/factor_registry.json) to absolute tolerance 10⁻¹². Rebuilding the original model from weekly training observations reproduces the [saved model](../benchmark/residual_model.json) at its stored precision for the adjusted factor, penalty, usable mean (California 0.89241464, British Columbia 0.52747620), intercept, weights, feature means and scales, penalty scores, error model and training diagnostics. The report stops on any discrepancy. Development diagnostics are outside parity scope.

## How outer-year leakage is prevented

1. Hold out one ISO year. Recompute the weekly factor, feature centering, standardization and ridge fit using the other two years.
2. Within those two years, validate each ridge penalty on each year in turn using the other year alone for fitting. Recompute factors and feature transforms in each inner fold. Select the smallest pooled absolute error on the original penalty grid, resolving exact ties by grid order. Reject missing folds and factor fallbacks.
3. Refit on both outer training years with the selected penalty. Predict the held year using its VIIRS inputs. Pool all outer predictions and fit the original error-scale function to their absolute residuals. Held Aqua observations now enter as calibration outcomes only after prediction.
4. Keep the published point predictor fixed. Change only the error scale and score on eligible public 2022–2025 months. Reconstruct the VIIRS rate, usable fraction, target Aqua rate, baseline and month phase from counts, footprints and calendar dates. The code checks that point predictions are identical.

| Region | Published λ | Hold 2016 | Hold 2017 | Hold 2018 | Published → nested weekly out-of-fold MAE |
|---|---:|---:|---:|---:|---:|
| California | 250 | 250 | 250 | 250 | 0.00976567 → 0.00976567 |
| British Columbia | 100 | 50 | 5 | 5 | 0.01356805 → 0.01409865 |

[Tests](../tests/science/test_nested_uncertainty.py) perturb each outer year's Aqua targets and check that its own predictions, factor, centering, inner scores and penalty are unchanged. Changing one held VIIRS observation can change its prediction while the fitted parameters and other held predictions remain fixed. The final scale deliberately responds to the pooled errors. These are held-year diagnostics with some training years later than validation years. They cannot establish prospective performance or monthly coverage guarantees.

## Effect of nesting alone

Coverage counts months where the absolute rate error is at most the estimated scale. Width is the full symmetric interval width, twice the scale, in detections per 1,000 usable land cell-days. Direction requires a change strictly beyond 0.01 plus the scale. An issued direction against a within-margin or opposite Aqua reference is incorrect.

| Open year | Eligible | Covered published / nested | Mean width published / nested | Issued published / nested | Incorrect published / nested |
|---|---:|---:|---:|---:|---:|
| 2022 | 18 | 17 / 16 | 0.029847 / 0.028316 | 10 / 10 | 0 / 0 |
| 2023 | 22 | 20 / 20 | 0.037653 / 0.037862 | 12 / 12 | 0 / 0 |
| 2024 | 14 | 13 / 13 | 0.029621 / 0.028064 | 7 / 7 | 0 / 0 |
| 2025 | 18 | 13 / 12 | 0.029490 / 0.028484 | 9 / 9 | 0 / 0 |
| Pooled | 72 | 63 / 61 | 0.032099 / 0.031226 | 38 / 38 | 0 / 0 |

Nested selection removes the identified training dependency. It lowers observed monthly coverage by two cases and narrows intervals on average.

## Exploratory combination with earlier monthly errors

Use 2022 only for warmup and compare on the same 54 eligible months from 2023 through 2025. The [existing correction](../benchmark/uncertainty_correction.py) computes each region's multiplier from completed earlier years using **nested** scales throughout. For each earlier year take the ranked absolute-error-to-scale ratio at ceil(0.8 × (n + 1)) if supported. Use the largest such ratio or one, whichever is higher. Freeze it for the entire next year. The multiplier for California was 1, 1 and 1.59584 respectively. British Columbia used 1.08224 each year.

Follow the [monthly replay](../benchmark/monthly_uncertainty.py) at six-decimal published precision with corrected half-width rounded upward to a millionth. The 80% interval score is full width plus ten times the error beyond the nearest boundary. Lower scores favor narrower intervals with fewer or smaller misses. The target defines this scoring rule, without implying guaranteed coverage. Rounded results can differ slightly from the full-precision table above.

Each triple below gives **published / nested / combined** values.

| Period | Eligible | Covered | Mean full width | Mean 80% interval score | Issued | Incorrect |
|---|---:|---:|---:|---:|---:|---:|
| 2023 | 22 | 20 / 20 / 21 | 0.037653 / 0.037862 / 0.039929 | 0.046934 / 0.041758 / 0.040205 | 12 / 12 / 12 | 0 / 0 / 0 |
| 2024 | 14 | 13 / 13 / 13 | 0.029621 / 0.028064 / 0.029351 | 0.035227 / 0.033670 / 0.034958 | 7 / 7 / 7 | 0 / 0 / 0 |
| 2025 | 18 | 13 / 12 / 15 | 0.029490 / 0.028484 / 0.038086 | 0.047617 / 0.047502 / 0.047712 | 9 / 9 / 9 | 0 / 0 / 0 |
| Pooled | 54 | 46 / 45 / 49 | 0.032850 / 0.032196 / 0.036572 | 0.044127 / 0.041576 / 0.041347 | 28 / 28 / 28 | 0 / 0 / 0 |

The combined method covered three more months than the published method. Its pooled score was slightly better than nesting alone, but the wider 2025 intervals carried a penalty large enough to make its 2025 score worse than both alternatives. No improvement in the count of correct directional claims was observed. The months are dependent, the design is retrospective and weekly calibration still transfers across time scales. Keep this analysis separate from production and any [proposed independent evaluation](UNSEEN_EVALUATION_PROTOCOL.md).
