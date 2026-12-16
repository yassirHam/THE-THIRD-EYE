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

## Limitations and abstentions

- The two regions contribute repeated months. Omitting 2022 reverses the small rate advantage in the [open sensitivity analysis](../SCIENTIFIC_APPENDIX.md#statistical-interpretation). The 216 simulated outages reuse 72 months and are not independent tests. The completeness rule withheld every masked case.
- The holdout used geoBoundaries polygons in place of the original GAUL boundaries. A September 2021 Aqua outage excluded both regions that month. The raw holdout remains offline.
- In [northern Australia](REGIONAL_TRANSFER_PROTOCOL.md), only 22 months met the required coverage. The minimum was 24, so we withheld transfer scores.
- A researcher who had seen the cases provided [qualitative feedback](PILOT_STUDY_PROTOCOL.md). We excluded this review from the blind study. Practitioner outcomes remain unmeasured.

[Reproduce the open results](REPRODUCTION_AUDIT_GUIDE.md) · [Holdout summary](../../eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json) · [Scientific appendix](../SCIENTIFIC_APPENDIX.md)
