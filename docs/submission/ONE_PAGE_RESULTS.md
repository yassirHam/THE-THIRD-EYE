# THE THIRD EYE | Can a wildfire trend survive a satellite change?

**Parallax Zero · IEEE CS AI Rising Stars**

A California analyst sees a decline in July 2024. Aqua covered all 31 days, while VIIRS covered 20. Restricting Aqua to those same 20 dates lowers its rate from 0.3022 to 0.2093. That change alone accounts for **59.3% of the gap** between the two records. The comparison cannot support publishing a decline.

## What did the AI improve?

A ridge model learns the error left after a single calibration factor converts VIIRS rates to the Aqua scale. A separate uncertainty estimate helps decide when to withhold a direction. We fitted both using 2016–2018 data with one year left out at a time. We had already inspected 2019 during development.

**On the frozen 2020–2021 holdout, the learned correction reduced mean absolute error by 10.3%.** Removing it let the same decision rule answer one more case correctly.

| Holdout method | Mean absolute error across 46 months | Correct directions out of 31 | Unsupported claims out of 15 |
|---|---:|---:|---:|
| Raw handover | 0.04177 | 27 | 1 |
| Single factor | 0.02128 | 30 | 4 |
| Single factor with uncertainty gate | 0.02128 | 26 | 0 |
| Residual AI with uncertainty gate | **0.01910** | **25** | **0** |

Rates count fire detections per 1,000 usable land cell-days. Aqua serves as the satellite reference. In 15 months its change fell within the 0.01 margin. Residual AI withheld all 15 and six of the 31 decisive months. All 25 directions it issued agreed with Aqua.

## Where simpler methods win

On the open 2022–2025 benchmark, 72 of 96 California and British Columbia region-months had complete paired coverage. The default model answered 38 of 48 decisive cases correctly and withheld the rest. In a separate threshold sweep, seasonal calibration and raw handover each reached 42 claims without an observed error, compared with 41 for Residual AI and 40 without the learned correction. Those thresholds were selected on the same data.

## What changes the conclusion?

In British Columbia in September 2025, the complete record supports an increase. Hide September 1–7 and the experimental estimate becomes inconclusive. Seven days is the smallest loss **among the tested whole blocks** that changes this result. The experiment cannot tell us what every possible selection of individual days would do. Publication requires complete coverage independently of the experimental estimate. [Inspect the block analysis](../COUNTERFACTUAL_SIMULATOR.md).

On the original v1 retrospective comparison of 41 cities and two regions, raw city rates plus regional single-factor calibration achieved a month-weighted error of **0.017929**, ahead of the adaptive rule at **0.018328**. Keeping raw city rates and using the learned correction in the two regions gave **0.017908**. These are descriptive comparisons on previously examined observations. [See the city and regional breakdown](../REGIME_ADAPTIVE_HARMONIZATION.md).

The [repaired v2 city audit](../CITY_DIRECTION_AUDIT.md) added 227 paired box-months. Of 62 cities, 42 supported local calibration. On those boxes, raw VIIRS had lower equal-box rate error than ungated Residual AI (0.018316 vs 0.022497). In the exploratory [City Reliability Lab](../CITY_RELIABILITY_LAB.md) (`1,571` box-months), AI+Raw consensus reached `77.5%` accuracy (`40.1%` coverage, `142` false), a LOCO learned reliability gate reached `85.8%` accuracy (`48` false, `21.6%` coverage at `p >= 0.75`), the Adaptive Method Router reached `85.6%` (`54` false, `23.8%` coverage), spatiotemporal double holdout reached `84.6%` (`p >= 0.75`) / `88.3%` (`p >= 0.80`), and 3-class Split Conformal Prediction measured `79.5%` LOCO, `79.1%` temporal, and `76.3%` USA→Morocco coverage at nominal `80%`.

In the 3rd fully evaluated regional ecosystem — Northern Morocco Rif & Middle Atlas (`MA-RIF-MIDDLE-ATLAS-V1`, `83,303` cells, `28/48` eligible months) — Local Residual AI issued `3` correct / `0` wrong / `25` withheld and Shared CA+BC issued `2` correct / `0` wrong / `26` withheld, giving **0 false claims across 146 regionally evaluated months across 2 continents**.

## Limitations and abstentions

- The two regions contribute repeated months. Omitting 2022 reverses the small rate advantage in the [open sensitivity analysis](../SCIENTIFIC_APPENDIX.md#statistical-interpretation). The 216 simulated outages reuse 72 months and are not independent tests. The completeness rule withheld every masked case.
- The holdout used geoBoundaries polygons in place of the original GAUL boundaries. A September 2021 Aqua outage excluded both regions that month. The raw holdout remains offline.
- In [northern Australia](REGIONAL_TRANSFER_PROTOCOL.md), only 22 months met the required coverage. The minimum was 24, so we withheld transfer scores.
- A researcher who had seen the cases provided [qualitative feedback](PILOT_STUDY_PROTOCOL.md). We excluded this review from the blind study. Practitioner outcomes remain unmeasured.

[Reproduce the open results](REPRODUCTION_AUDIT_GUIDE.md) · [Holdout summary](../../eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json) · [Scientific appendix](../SCIENTIFIC_APPENDIX.md)
