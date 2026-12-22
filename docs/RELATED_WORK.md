# What changes when the satellite changes?

A briefing author needs to decide whether the evidence supports a sentence such as “Fire activity decreased in July.” Our contribution is to connect the choice of observation dates, the estimated rate and the decision to issue a direction in a single reproducible comparison. We use established regression, uncertainty estimation and abstention methods. We make no claim of algorithmic priority.

## Sensor comparison and calibration

[Li et al. (2018)](https://doi.org/10.1029/2017JD027823) compared MODIS and VIIRS fire radiative power across spatial scales and viewing angles. [NASA’s product overview](https://viirsland.gsfc.nasa.gov/Products/NASA/FireESDR.html) explains the relationship between their detection algorithms. Our outcome is different from radiative power. We estimate detected fire cell-days per thousand usable land cell-days on the Aqua scale. A [ridge correction](../science/methods/residual_ai.py) learns the error remaining after single-factor calibration. Removing that correction while retaining the gate isolates its contribution.

## From mapped detections to a reportable claim

[NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/content/active_fire/) distributes timely active-fire observations. Our retrospective analysis asks whether a monthly comparison supports a direction. The analyst can inspect dates, switch sensors and export the reasoning. FIRMS points do not supply the reference labels. An increase in detections does not establish an increase in burned area.

## Selective prediction

[Geifman and El-Yaniv (2017)](https://papers.nips.cc/paper/2017/hash/4a8423d5e91fda00bb7e46540e2b0cf1-Abstract.html) study the trade-off between coverage and risk when a classifier can decline to answer. We combine a calendar completeness check with a practical change margin and an error allowance estimated from held-out training years. We count both reversals and directions issued when Aqua stays within the margin. We claim no population risk guarantee. In the [open sweep](../benchmark/risk_coverage_results.json), two simpler rules each reached 42 error-free claims against 41 for Residual AI.

## Missing observations

Detection rates vary with observation conditions, as documented in [Detection rates of the MODIS active fire product in the United States](https://pubs.usgs.gov/publication/70032007). The [July 2024 replay](https://the-third-eye-redemption.vercel.app/mission?view=case) first holds Aqua fixed and restricts its calendar to the 20 dates VIIRS covered. Only then does it compare sensors. This ordering attributes 59.3% of the observed gap to date selection in that example. The remainder can include differences in usable pixels. The replay cannot reveal what VIIRS would have measured on missing days.

## Choosing which observations to retrieve

[Ma et al. (2019)](https://proceedings.mlr.press/v97/ma19c.html) study how to acquire informative missing features. Our [archive experiment](../benchmark/equal_budget_repair_results.json) gives each policy a single three-day block from a simulated outage. We count recovered and lost decisions, including cases where retrieving more data causes a withdrawal. A simple uncertainty-spread rule led this comparison. These retrospective trials do not establish a benefit to practitioners.

## Originality matrix

| Existing line of work | Primary focus | What THE THIRD EYE adds |
|---|---|---|
| MODIS–VIIRS intercomparison ([Li et al. 2018](https://doi.org/10.1029/2017JD027823), [NASA Fire ESDR](https://viirsland.gsfc.nasa.gov/Products/NASA/FireESDR.html)) | Physical FRP / pixel-level sensor characterization | Clear-sky land cell-day rate ($R = 1000\cdot\Sigma D / \Sigma O$) coupled to monthly trend-direction auditing and explicit missing-date attribution (`59.3%` in CA Jul 2024). |
| Active-fire portals ([NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/content/active_fire/)) | Near-real-time fire detection mapping | Retrospective sensor-switch decision gating that refuses to publish when calibration error or missing days could flip a trend. |
| Selective prediction ([Geifman & El-Yaniv 2017](https://papers.nips.cc/paper/2017/hash/4a8423d5e91fda00bb7e46540e2b0cf1-Abstract.html)) & Split Conformal ([Lei et al. 2018](https://doi.org/10.1080/01621459.2017.1307116)) | General risk–coverage & distribution-free prediction sets | Domain-specific 3-class directional conformal sets under cross-continent shift (`USA → Morocco`) and counterfactual block-fragility certificates (`SHA-256`). |
| Multi-scale spatial monitoring | Fixed administrative or pixel grids | Target-free hierarchical scale escalation (`0 → +25 → +50 km → Abstain`) with empirical proof that wider-area reliability (`89.7%` on `253` escalated calls) does not substitute for city-interior attribution (`26.5%`). |

## Isolating AI vs simpler methods (matched-coverage & ablation summary)

| Evaluation & regime | Component compared | Key metric | What it isolates |
|---|---|---|---|
| Sealed 2020–2021 (`46` CA/BC months) | `Single factor + gate` vs `Residual AI + gate` | MAE `0.02128 → 0.01910` (`-10.3%`); directional `26/31` vs `25/31` (`0` unsupported for both) | Learned residual improves continuous estimation; the uncertainty gate supplies zero-unsupported restraint. |
| `42` small cities (`1,571` mo, approximately matched `21.3–21.6%` coverage) | `Training allowance (AI)` vs `Learned AI gate (LOCO)` vs `Learned Raw gate (LOCO)` | `82.2%` (`60` false) vs `85.8%` (`48` false) vs `86.2%` (`46` false) | At approximately matched coverage, learned reliability gating cuts false calls by `20%` over the fixed training allowance; Raw VIIRS matches AI at small-box scale. |
| `42` cities multi-scale (`1,562` matched mo, `+50 km`) | `Raw VIIRS` vs `Stage A` vs `Residual AI` (continuous MAE) and `Consensus + 80% Allowance` (selected directions) | MAE: `0.02057` vs `0.01906` vs `0.01931`; Selected directions (`20.6%` cov): `91.9%` (`8` rev, `+8.82 pp`, 28-cluster 95% CI `[+3.40, +15.94 pp]`) | Simpler Stage A calibration achieves the lowest continuous error at `+50 km`; separately, gated Consensus + Allowance raises selected directional accuracy across `20.6%` of months. |
| `42` cities adaptive escalation (`1,562` mo) | `Fixed 0 km (Cons+Allow)` vs `Adaptive Cons+Allow` | Coverage `20.8% → 37.0%` (`+16.2 pp`); own-scale `86.0%` (`81` false) vs local-`0 km` `58.3%` | Adaptive resolution recovers broader-area coverage (`227/253` = `89.7%`) while exposing the local attribution boundary (`67/253` = `26.5%`). |

[Scientific appendix](SCIENTIFIC_APPENDIX.md) · [Reproduction guide](submission/REPRODUCTION_AUDIT_GUIDE.md)
