# Moroccan city-box comparison

Run `python benchmark/morocco_city_diagnostics.py` to reproduce the analysis from the public city summary. The command lists all 21 Moroccan boxes with their published MAE, eligible and withheld counts, and any reason a local calibration was unavailable. [Published city summary](../frontend/public/artifacts/global_cities/global_cities_summary.json)

## Coverage and training

Seven boxes qualified for local calibration. The builder requires at least 12 eligible 2016–2018 training months, a positive pooled Aqua-to-VIIRS calibration factor, and valid factors after leaving each training year out. The 14 raw-only boxes lacked enough overlap evidence to satisfy the calibration requirements. They remain visible in the map and are excluded from the four-method comparison. For scored months, both sensors need complete daily coverage, all required tiles, and positive usable-land denominators. The builder also withholds ambiguous early-January Aqua dates from legacy checkpoints. All 21 Moroccan boxes use these checkpoints. [City bundle builder](../artifact_pipeline/build_global_cities_layer.py)

Of 1,008 possible box-months in 2022–2025, 691 were eligible and 317 withheld. Fifteen months are withheld across all 21 boxes. March 2024 is also withheld in two boxes. The seven calibrated boxes each contribute the same 33 months, for a four-method comparison across 231 box-months.

## Rate error against Aqua

Mean absolute error (MAE) is in detected fire cell-days per 1,000 usable land cell-days. Each row compares the same eligible months across all four methods. The lowest value in each row is bold.

| Calibrated box | Raw VIIRS | Single factor | Seasonal ratio | Residual AI |
|---|---:|---:|---:|---:|
| Casablanca | 0.010971 | **0.010693** | 0.011286 | 0.012351 |
| Fes | 0.004679 | **0.003575** | 0.003578 | 0.004437 |
| Kenitra / Maamora Forest | **0.011394** | 0.022485 | 0.020391 | 0.021145 |
| Larache / Ksar El Kebir | **0.018427** | 0.021282 | 0.021771 | 0.019016 |
| Meknes / Ifrane Middle Atlas | 0.004050 | **0.003431** | 0.004559 | 0.004054 |
| Tangier | **0.047123** | 0.047452 | 0.051398 | 0.047807 |
| Tetouan / Chefchaouen Rif | 0.035462 | 0.031789 | 0.031131 | **0.029580** |
| Mean over the seven boxes | **0.018872** | 0.020101 | 0.020588 | 0.019770 |

Raw VIIRS and the single-factor estimate each had the lowest error in three boxes. The residual estimate was lowest in Tetouan / Chefchaouen Rif. Its seven-box average was 1.65% below the single factor and 4.76% above raw VIIRS. Dropping Kenitra / Maamora Forest makes the residual estimate the lowest on average. Raw VIIRS stays lowest when any other single box is dropped.

These are descriptive averages of published city MAEs, which the builder rounds to six decimal places. Averaging per box or weighting by eligible month count gives the same result here. Boxes differ in area and fire activity, share excluded months, and can have correlated errors over time and space. The comparison covers continuous rates against Aqua in selected boxes with sufficient calibration data. It does not estimate directional claim accuracy, nationwide performance, or agreement with independently recorded wildfire events.

## Does the result hold every year?

The public bundle includes monthly values for three methods. Recomputing their MAEs against the monthly Aqua rates reproduces all 21 corresponding box-level scores within the rounding tolerance of 0.0000015. Each input rate and the published score can differ from the unrounded value by up to half a unit in the sixth decimal place. The seasonal method only has aggregate scores in this bundle.

| Year | Distinct calendar months | Box-months | Raw VIIRS | Single factor | Residual AI |
|---|---:|---:|---:|---:|---:|
| 2022 | 8 | 56 | 0.021383 | 0.022475 | 0.021328 |
| 2023 | 9 | 63 | 0.018788 | 0.019665 | 0.020087 |
| 2024 | 6 | 42 | 0.006487 | 0.008266 | 0.008383 |
| 2025 | 10 | 70 | 0.024371 | 0.025695 | 0.025069 |

Residual AI narrowly beat raw VIIRS in 2022. Raw VIIRS had lower average error in the other three years. In 2024 only six calendar months qualified, so variation across years may also reflect which seasons are represented. The region-wide California and British Columbia findings should not be extrapolated to Moroccan boxes.
