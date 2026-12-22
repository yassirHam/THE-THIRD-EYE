# THE THIRD EYE | Can a wildfire trend survive a satellite change?

**Parallax Zero · IEEE CS AI Rising Stars**

In July 2024, California’s raw VIIRS chart showed a decline while MODIS Aqua showed a rise. Aqua covered all 31 days; VIIRS covered 20. Restricting Aqua to those same 20 dates lowers its rate from `0.3022` to `0.2093`, accounting for **59.3% of the gap** before switching sensors. The record cannot support publishing a decline.

## Principal contributions & frozen holdout results

1. **Missing-date & sensor-switch auditing:** Clear-sky land cell-day rates ($R = 1000\cdot\Sigma D / \Sigma O$) with strict calendar completeness and counterfactual block-fragility certificates ([simulator](../COUNTERFACTUAL_SIMULATOR.md)).
2. **Interpretable Residual AI + abstention gate:** Fitted strictly on `2016–2018` overlap (`2019` development only; `2020–2021` sealed). **On the frozen 2020–2021 holdout, the learned correction reduced mean absolute error by 10.3%**, while removing it let the same gate answer one more directional case correctly ([AI vs simpler methods](../RELATED_WORK.md#isolating-ai-vs-simpler-methods-matched-coverage--ablation-summary)).
3. **Multi-scale reliability & scope attribution:** Across all `42` calibrated cities (`1,562` matched months, `13` tiles), expanding footprints to `+50 km` raises `Consensus + 80% Allowance` accuracy from `83.1%` to `91.9%` (`+8.82 pp`, `28`-cluster 95% CI `[+3.40, +15.94 pp]`, reversals `19 → 8`). Target-free adaptive escalation (`0 → +25 → +50 km → Abstain`) reaches `86.0%` own-scale accuracy at `37.0%` coverage (`81` false), but among `253` escalated calls `227/253` (`89.7%`) matched the wider area vs `67/253` (`26.5%`) for the original `0 km` city—proving broader conclusions must always disclose their footprint.

| Holdout method (`2020–2021`) | Mean absolute error across 46 months | Correct directions out of 31 | Unsupported claims out of 15 |
|---|---:|---:|---:|
| Raw handover | 0.04177 | 27 | 1 |
| Single factor | 0.02128 | 30 | 4 |
| Single factor with uncertainty gate | 0.02128 | 26 | 0 |
| Residual AI with uncertainty gate | **0.01910** | **25** | **0** |

Aqua serves as the satellite reference (`0.01` margin). Residual AI withheld all 15 within-margin months and six of 31 decisive months. On the open `2022–2025` benchmark (`72` eligible CA/BC months), it answered 38 of 48 decisive cases with `0` errors; in a same-data threshold sweep, seasonal calibration and raw handover each reached 42 claims without error vs 41 for Residual AI and 40 without the learned correction.

Across **146 evaluated regional months** (`72` CA/BC open, `46` CA/BC sealed, `28` Northern Morocco local model `MA-RIF-MIDDLE-ATLAS-V1`), the system issued **66 directional claims (`45.2%` issuance rate)**, all agreeing with Aqua, and **withheld judgment in 80** (`0` observed errors; zero observed errors does not establish zero future risk).

## Limitations

- Omitting `2022` reverses the small pooled open MAE edge; `216` simulated outages reuse `72` months.
- Holdout used geoBoundaries polygons; a September 2021 Aqua outage excluded both regions.
- In [northern Australia](REGIONAL_TRANSFER_PROTOCOL.md), only 22 months qualified (`< 24` minimum), so transfer scores remain withheld.
- At small `0 km` city scale (`42` cities, `1,571` months), raw VIIRS has lower equal-box MAE (`0.018316` vs `0.022497`).
- Blind practitioner outcomes remain unmeasured; qualitative researcher feedback was excluded from the blind study ([protocol](PILOT_STUDY_PROTOCOL.md)).

[Live App](https://the-third-eye-redemption.vercel.app) · [Reproduce open results](REPRODUCTION_AUDIT_GUIDE.md) · [Holdout summary](../../eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json) · [Related work & ablation](../RELATED_WORK.md) · [Scientific appendix](../SCIENTIFIC_APPENDIX.md)
