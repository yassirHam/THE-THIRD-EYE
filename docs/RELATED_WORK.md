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

[Scientific appendix](SCIENTIFIC_APPENDIX.md) · [Reproduction guide](submission/REPRODUCTION_AUDIT_GUIDE.md)
