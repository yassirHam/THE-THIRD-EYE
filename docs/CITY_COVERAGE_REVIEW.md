# Research Lab evaluation coverage

## What the current data support

The [city summary](../frontend/public/artifacts/global_cities/global_cities_summary.json) and its build copy match byte for byte (SHA-256 `550ae9f9ec878a4e1c00851a433ea9697b64a18e9f364e9d8f5180958dc82d50`). All 62 city boxes have observations. All 17 source tiles were legacy v1 when this summary was produced. The summary records their names and coverage but omits the daily training counts required to reconstruct each local seasonal baseline.

| City boxes | Boxes | Eligible 2022–2025 box-months | Possible |
|---|---:|---:|---:|
| Morocco, calibrated | 7 | 231 | 336 |
| Morocco, raw only | 14 | 460 | 672 |
| USA, calibrated | 34 | 1,146 | 1,632 |
| USA, raw only | 7 | 234 | 336 |
| Total | 62 | 2,071 | 2,976 |

Of 905 withheld box-months, 744 fall in the 12 dates for which **no** city has a paired observation month. Local repairs cannot be assumed to recover them. Never count a missing date as zero. The 2,071 eligible comparisons include 694 raw-only months. Only 1,377 months enter the local four-method rate comparison.

## Why more downloads may not help

All 21 raw-only boxes already had 33 eligible training months. The [builder](../artifact_pipeline/build_global_cities_layer.py) requires at least 12, a positive pooled factor and valid factors when each training year is held out. The recorded training totals show two boxes with no detections by either sensor, six with detections by just one sensor, and 13 with positive totals for both. For those 13 the pooled totals alone cannot establish stability. Given the builder's tests, at least one held-out-year fit failed. The summary does not identify the failed fold.

Even local calibration can leave little evidence about trends. For example, in the Las Vegas box Aqua recorded zero detections in all 34 eligible evaluation months. A low rate error there cannot demonstrate skill at recognizing increases. Report the number of decisive reference cases and withheld calls beside any direction score.

## Reuse order

1. Check the original Colab output under `MyDrive/the_third_eye_export/_tile_checkpoints`. This working tree contains the summary but no daily city tile JSONs. A missing local file does not establish a gap in NASA's archive.
2. Start with `h17v05` for 18 Moroccan boxes, including all seven calibrated ones. Add `h16v06` and `h17v06` for the other three. In the USA, `h08v05` alone covers ten calibrated boxes. Require all contributing tiles for a multi-tile city.
3. Run the [checkpoint workflow](CITY_CHECKPOINT_COLAB.md) before any retrieval. Withhold ambiguous January dates in legacy tiles. Recompute [exploratory direction checks](CITY_DIRECTION_AUDIT.md) only where training and evaluation support them. Record the source version when comparing a new run with this snapshot.
4. Review results before any public status change. The [Lab labels](../frontend/src/lab/locationEvidence.ts) distinguish a local rate comparison from a regional direction audit. A new report does not automatically change the website. An enlarged box would be a new study area with its own identity and evaluation.

California and British Columbia already have regional direction checks. The [Australian Top End study](submission/REGIONAL_TRANSFER_PROTOCOL.md) has a separate registered gate. It qualified for 22 of 48 months against a minimum of 24. City data cannot fill those two missing months. Its scores remain withheld.
