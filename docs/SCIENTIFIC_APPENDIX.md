# THE THIRD EYE: Scientific appendix

## 1. Project Identity, Unified Eligibility & Scope Reconciliation

- **Core Question**: *"Can I put this apparent change in fire activity in my seasonal report, or could switching satellites explain it?"*
- **Evaluated Geography**: **California** (`GAUL-3218`, 473,731 native 1 km sinusoidal land cells) and **British Columbia** (`GAUL-826`, 1,101,703 cells), extracted directly from NASA LP DAAC granules (`MODIS/061/MYD14A1`, `NASA/VIIRS/002/VNP14A1`). Earlier Space Apps drafts referenced an Angola bounding rectangle prior to the cell-level US/Canada data pivot; Angola is excluded. The [v2 city audit](CITY_DIRECTION_AUDIT.md) includes 42 locally calibrated boxes and 20 raw-only boxes. The original v1 comparison remains available for reproduction.
- **Unified Eligibility Rule (Lab, Benchmark, Pilot, and Video)**: A region-month is **paired-comparison-eligible** only when both Aqua and VIIRS have complete daily files and 100% processed footprint coverage (**72 of 96** months in 2022–2025). The 24 partially observed months—such as California July 2024 (Aqua 31/31 days, VIIRS 20/31 days)—are withheld from public directional verdicts and reported separately as a sensitivity analysis.
- **Measurement Unit**: Detected fire cell-days per 1,000 usable land cell-days ($R = 1000 \cdot \sum D / \sum O$, summed before division). Practical margin: $\tau = 0.01$.
- **Strict Split Governance**:
  - **2016–2018 (Training & Error-Scale Calibration)**: The training years supply the single factor, seasonal factors and residual model. Ridge penalty selection uses leave-one-year-out validation. Each fold recomputes $a_H$ and feature centering from its training years. The same folds also supply weekly residuals at the selected penalty for error-scale calibration. This is a non-nested procedure. A held-out training year can affect penalty selection indirectly.
  - **2019 (Previously Inspected Development Data & Evidence Repair Pool)**: Excluded from current 2016–2018 fitting and error-scale calibration, but documented as **previously inspected development data** because an earlier release calibrated $\hat{\sigma}$ on 2019 outcomes (retained for development diagnostics and Evidence Repair candidate weeks; not an unseen holdout).
  - **2022–2025 (Descriptive Open Applicability)**: Primary = 72 calendar-eligible months; Sensitivity = all 96 months.
  - **2020–2021 (SEALED HOLDOUT — COMPLETED ONE-SHOT)**: Executed once with frozen `2016–2018` models via `eval/run_eval.py` (`eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json`, `eval_summary_sealed_2020_2021_all48.json`, `sealed_manifest.json`; raw daily parquet kept offline). Because P5 did not retain the original 2020–2021 FAO GAUL parquet, `2020–2021` NASA LP DAAC daily counts were freshly extracted using geoBoundaries ADM1 CA/BC polygons (`daily_parquet_sha256: e1847dedac7af3ef...`).

---

## 2. Table 1 — Underlying Continuous Rate Error & Competitor Comparison (All Numeric Predictions)

Counts every numeric prediction, including months where the system withheld a public directional verdict. Benchmarks THE THIRD EYE against both single-factor `a_H` and a peer-inspired per-region, per-calendar-month seasonal calibration baseline (Team LMA adaptation fitted on `2016–2018`):

| Open-Data Scope (2022–2025) | Raw Handover MAE | Single-Factor `a_H` MAE | Seasonal Competitor (LMA-style) MAE | Residual AI MAE |
|---|---:|---:|---:|---:|
| **72 Paired-Eligible Months (Primary Pooled)** | 0.02450 | 0.00952 | 0.01359 | **0.00909** (bias −0.00036) |
| ↳ California only (37 eligible months) | 0.01285 | 0.00727 | **0.00672** | 0.00686 |
| ↳ British Columbia only (35 eligible months) | 0.03682 | 0.01189 | 0.02084 | **0.01145** |
| All 96 Months incl. 24 Partial (Sensitivity) | 0.02670 | 0.01177 | 0.01520 | **0.01092** (bias −0.00041) |

- **Honest competitor finding**: Seasonal per-month calibration edges out Residual AI slightly in California (`0.00672` vs `0.00686`), but degrades sharply in British Columbia (`0.02084` vs `0.01145`) because sparse shoulder/winter counts in `2016–2018` overfit noisy monthly ratios. Pooled across both regions, Residual AI achieves the lowest MAE and signed bias.

---

## 3. Flagship Experiment — Matched-Date Missing-Day Decomposition & Stress Test

- **California July 2024 (`GAUL-3218:2024-07`, Aqua 31/31 days, VIIRS 20/31 days)**:
  1. **View 1 (Available days per sensor)**: Aqua (31d) = `0.3022` (`increase`, `+0.1190` vs baseline `0.1831`); VIIRS (20d) = `0.1455` (`decrease`, `-0.0376`). Total raw gap = `-0.1566`.
  2. **View 2 (Matched 20 dates on fixed Aqua)**: Restricting Aqua to VIIRS's exact 20 UTC dates drops Aqua from `0.3022` to `0.2093` (`-0.0929` shift = **59.3%** of the entire apparent gap before switching satellites!).
  3. **View 3 (Same-date sensor & verified `O_common` pixels)**: Remaining sensor shift = `-0.0637` (**40.7%**). On `9,177,265` mutually usable cell-days across shared dates, `Aqua_common = 0.2093`, `VIIRS_common = 0.1462` (`ratio = 1.4314`, closely matching California's `1.473` factor).
- **Frozen Missing-Day Stress Test across all 72 complete paired-eligible 2022–2025 months**:

| Frozen Missing-Day Mask (`n = 72`) | Aqua Flips (Dates Alone) | Stage A Flips | Stage A MAE (Complete → Masked) | Unguarded AI Flips | THE THIRD EYE |
|---|---:|---:|---:|---:|---:|
| CA Jul 2024 real pattern (11 days: 10–15, 24–28) | 10 / 72 | 15 / 72 | `0.00952` → `0.01572` | 10 / 72 | 72 / 72 withheld |
| 7-day mid-month outage (days 12–18) | 4 / 72 | 5 / 72 | `0.00952` → `0.01208` | 3 / 72 | 72 / 72 withheld |
| 10-day late-month gap (days 20–29) | 8 / 72 | 9 / 72 | `0.00952` → `0.02168` | 10 / 72 | 72 / 72 withheld |

The Third Eye withholds every incomplete month by rule, so it issues no direction under these masks. The last column shows the rule working. It is not an accuracy score.

---

## 4. Table 2 — Issued Decisions & Full Confusion Breakdown (`72` Paired-Eligible Months)

48 decisive Aqua-to-Aqua reference months (`increase` or `decrease`) + 24 within-margin reference months (`|Δ_Aqua| ≤ 0.01`):

| Method | Correct Dir. | Opposite Reversals | Missed Changes | Unsupported Claims | Withheld (Decisive / Margin) |
|---|---:|---:|---:|---:|---:|
| **Raw handover (A)** | 43 / 48 | 0 | **5** | **3** | 0 / 0 |
| **Single-factor `a_H` (B)** | 42 / 48 | **1** | **5** | **2** | 0 / 0 |
| **Seasonal-factor competitor** | 42 / 48 | 0 | **6** | **2** | 0 / 0 |
| **Stage A finite audit (D)** | 42 / 48 | **1** | 0 | **2** | 5 / 22 |
| **Residual AI (E, 2016–2018 OOF-calibrated)** | 38 / 48 | **0** | **0** | **0** | **10** / 24 |
| **Ablation: Residual AI with residual removed** | 36 / 48 | 0 | 0 | 0 | 12 / 24 |
| **Block-bootstrap baseline (C)** | *Unavailable at whole-region monthly granularity (1 block/period < minimum 2 blocks)* |

---

## 5. Open Development Experiment, Real Failures & Pilot Status

1. **Risk–Coverage Frontier & Matched-Caution Audit (`72` Eligible Months, `benchmark/run_risk_coverage.py`)**: Sweeping abstention thresholds across the 72 open paired-eligible months (`2020–2021` sealed holdout excluded), Residual AI reaches `41` zero-error directional claims (`AURC = 0.002737`) vs `40` (`AURC = 0.003454`) for single-factor `a_H` with the learned residual removed under the identical OOF error gate. Explicitly reporting the strongest simple competitors on the same open sweep: the seasonal-factor competitor (`42` zero-error claims, `AURC = 0.001352`) and margin-gated raw handover (`42` zero-error claims, `AURC = 0.001018`) each reach `42` clean claims at strict thresholds, though with substantially worse continuous rate error (`0.01359` and `0.02450` vs `0.00909`). Together with the sealed `2020–2021` holdout, this shows precisely where Residual AI earns its complexity: **`-10.3%` lower continuous rate-estimation MAE on sealed `2020–2021` (`0.01910` vs `0.02128`)**.
2. **Equal-Budget "One Extra Look at the Archive" Experiment (`216` Trials: `72` Complete Months × `3` 9-Day Masks, `benchmark/run_equal_budget_repair.py`)**: Evaluated on **previously examined `2022–2025` open years** (with `2024–2025` also used to compare selectors — NOT an independent holdout; independent/sealed status belongs strictly to `2020–2021`), giving every selector the exact same 1-block (3-day) reveal budget and explicitly counting **both recovered and lost correct claims** before vs. after:
   - **`2024–2025` split (`96` trials, before = `47` correct, `0` errors, MAE `0.01264`)**: `uncertainty_aware_spread` had the highest observed net score (`47->50` correct, `+3/-0`, net `+3.00`, MAE `0.00996`, `-21.21%`), ahead of `ai_evidence_selector` (`47->49`, `+3/-1`, net `+2.00`, MAE `0.01052`, `-16.79%`), `random_block` 25-seed mean (`47->48.96`, `+3.00/-1.04`, net `+1.96`, MAE `0.01085`, `-14.18%`), and `highest_activity_neighbor` (`47->48`, `+3/-2`, net `+1.00`, MAE `0.01021`, `-19.30%`).
   - **Pooled `2022–2025` (`216` trials, before = `105` correct, `3` errors, MAE `0.01405`)**: `uncertainty_aware_spread` had the highest observed net score (`105->111` correct, `+8/-2`, errors `3->1`, net `+8.00`, MAE `0.01190`, `-15.32%`), ahead of `highest_activity_neighbor` (`105->109`, `+8/-4`, errors `3->0`, net `+7.00`, MAE `0.01216`, `-13.45%`), `ai_evidence_selector` (`105->108`, `+5/-2`, errors `3->1`, net `+5.00`, MAE `0.01220`, `-13.17%`), and `random_block` (`105->107.3`, `+6.5/-4.2`, errors `3->0.3`, net `+5.00`, MAE `0.01211`, `-13.80%`).
   - **Best method in our 3-day archive-gap benchmark (interactively replayable)**: The model-assisted `uncertainty_aware_spread` rule had the highest observed net score in both overlapping samples. Six days remain missing after retrieval. These experimental decisions bypass the complete-month check and would still be withheld from publication. In contiguous nine-day gaps the neighbor rule sees identical surrounding observations for all three blocks and takes the earliest on a tie. **Precise 47 -> 50 decomposition**: all 3 recovered `2024–2025` trials come from **California, September 2025** across the 3 simulated outages, where *any* of the 3 available blocks recovers the `decrease` verdict (demonstrating the value of retrieving more observations). **California, June 2025** demonstrates the value of choosing *which* observations to retrieve: under the mid-month outage, revealing **June 16–18** (`uncertainty_aware_spread`) preserves the correct `decrease` verdict (`|err| = 0.000038`), whereas **June 10–12** (`ai_evidence_selector` and `highest_activity_neighbor`) causes the system to withdraw that correct conclusion. All 5 trials are interactively replayable in `/mission?view=results` (`#replay-3day-gap`, leading with California June 2025) and kept strictly distinct from the 2019 calibration-week drawer. Freezing this rule and testing on previously unexamined months is required for independent confirmation; Residual AI is credited strictly for its demonstrated continuous rate-accuracy gain (`-10.3%` sealed MAE; lowest pooled open MAE `0.00909`).
3. **One-Observation 2019 Dev Pool Experiment (`72` Eligible Months, no automatic shrinkage)**: Algebraic non-equivalence vs `highest_activity` is verified (`31.9%` top-1 agreement, `0.310` Spearman; `0.0%` vs `least_covered`), with raw scenario spread earning the lowest MAE (`0.009215`) vs `ai_evidence_repair` (`0.009257`).
4. **Featured real failure (`GAUL-826:2022-11`, British Columbia · Nov 2022, paired-eligible)**: Aqua declined (`-0.0338`), Stage A `a_H` reversed to `increase`, and Residual AI's point estimate also leaned positive (`+0.0394` error); the estimated shift (+0.005590) was already inside the ±0.01 practical margin before the additional uncertainty allowance.
5. **Original v1 city comparisons**. Across 41 locally calibrated boxes (34 US and 7 Moroccan), raw VIIRS had the lowest MAE in 24, single-factor calibration in 11, the seasonal ratio in 3 and Residual AI in 3. Residual AI beat the single factor in 16 of 41 direct comparisons. The other entries in the [city catalog](../frontend/public/artifacts/global_cities/global_cities_summary.json) do not enter this comparison. See [REGIME_ADAPTIVE_HARMONIZATION.md](REGIME_ADAPTIVE_HARMONIZATION.md) for the retrospective comparison. Forcing zero reduced residual error in 37 of 41 boxes overall but worsened 89 of the 125 months with zero VIIRS and positive Aqua detections. Raw cities with regional Residual AI outperformed the switching rule across 1,449 months (MAE 0.017908 vs 0.018328). In the published V2 monthly release (`global_cities_summary_v2.json`, `regimeHarmonizerV2.json`; `42` calibrated cities, `1,571` city box-months), raw VIIRS remains lowest on cities (`0.018316` equal-box MAE vs `0.022496` Residual AI) and experimental training-only discrepancy filtering in [CITY_UNCERTAINTY.md](CITY_UNCERTAINTY.md) still leaves `60–81` false directional claims (`21–28` reversals).
6. **Blind Practitioner Pilot (`/pilot`, protocol v4)**: Counterbalanced 8-case trial comparing a **Conventional Calibrated Calendar (`a_H`)** vs **THE THIRD EYE**, showing **both sensors' target-month file counts** in both conditions, shuffling within each set with a recorded seed (`20261203` in `benchmark/pilot_sets.json` + recorded per-participant seed in `/pilot`), removing ordered case-type hints from setup instructions, and keeping target Aqua fire rates locked until all 8 decisions are submitted. One [qualitative review](submission/PILOT_STUDY_PROTOCOL.md) is separate from the blind trial. No blind participant outcomes are available.
7. **Sealed `2020–2021` One-Shot Holdout (`N = 46` paired-eligible months: `31` decisive + `15` within-margin; `2021-09` ineligible in CA & BC due to missing Aqua days)**:
   - **Raw handover (A)**: `27/31` correct, `0` reversals, `4` missed, `1` unsupported, all-46 MAE `0.04177`.
   - **Single-factor `a_H` (B)**: `30/31` correct, `0` reversals, `1` missed, **`4` unsupported**, all-46 MAE `0.02128`.
   - **Stage A finite audit (D)**: `30/31` correct, `0` reversals, `0` missed, **`4` unsupported** (`1` decisive / `11` margin withheld), all-46 MAE `0.02128`.
   - **Residual AI (E, frozen 2016–2018)**: **`25/31` correct, `0` reversals, `0` missed, `0` unsupported** (`6` decisive / `15` margin withheld), all-46 MAE **`0.01910`** (**−10.3%** vs `a_H` and ablation `0.02128`).
   - **All-48 sensitivity**: Residual AI `27/33` correct, `0` reversals, `0` missed, `0` unsupported, MAE **`0.01985`** vs `0.02209` (`a_H` / Stage A, `4` unsupported) and `0.04357` (raw).
8. **Aqua is a satellite reference; Suomi NPP ended 2 Nov 2026; FIRMS points remain strictly separate.**

## How to interpret partial months

For each region-month, start with the Aqua rate on its available dates. Restrict Aqua to the shared dates, switch to VIIRS on those dates, then return to all available VIIRS dates. These three signed differences sum to the observed VIIRS minus Aqua gap, up to rounding. The final step matters in April 2022 in both regions because Aqua missed dates VIIRS observed. The shared-date difference can still reflect different usable pixels. Comparing only mutually usable pixels is a separate diagnostic.

In British Columbia in May and November 2025, both sensors had every daily file, but processing did not cover the entire footprint. Both months failed the predeclared completeness rule. The calendar check alone would miss these exclusions.

In British Columbia in September 2022, the raw VIIRS shift of −0.008934 lay inside the ±0.01 margin. The corrected shift (+0.025794) and Aqua (+0.026161) both indicated an increase. Single-factor calibration also recovered the increase.

## Statistical interpretation

The risk comparison integrates the fraction of incorrect or unsupported claims at each count from 10 to 44 and divides by the interval width. This is the common range above the original lower limit. The seasonal rule reaches 44 claims, the learned and ablated methods 45 and raw VIIRS 46. The previous 10–48 label concealed unequal upper limits. Recomputing over identical counts gives gated raw VIIRS the lowest normalized area (0.001018). Unreachable counts appear as null. All thresholds in this sweep are exploratory.



The frozen rule issued 25 correct directions among 31 decisive holdout cases (80.6% coverage) and 38 among 48 decisive open cases (79.2%). No issued direction disagreed with Aqua in either sample. These small samples share seasonal patterns, geography and measurement errors. Treating each decision as independent would overstate precision. Aqua itself can miss fires.

Zero observed errors does not mean a zero error rate. With no error in n claims, the one-sided 95% upper bound is 1 − 0.05^(1/n): 11.3% for the 25 holdout claims and 7.6% for the 38 open claims. These bounds assume independent months, so the real uncertainty is wider.

**How sensitive is the rate improvement to the years observed?** Run `python benchmark/year_block_sensitivity.py`. For each of the 72 eligible open region-months, including abstentions, we subtract Residual AI absolute error from single-factor absolute error against Aqua. The mean reduction is 0.000427 detected fire cell-days per thousand usable land cell-days using the published rounded predictions.

We exhaustively resampled four calendar years with replacement (256 ordered draws). Each block keeps both regions, all eligible months and both methods together. Each draw weights region-months equally. The central 95% of resampled mean differences spans **−0.000547 to +0.001402**. Omitting 2022 alone changes the estimate to −0.000019, a small advantage for the single factor.

This exploratory range crosses zero. Four blocks cannot establish reliable interval coverage or capture dependence across years. This analysis describes the open cohort only. The sealed 10.3% reduction is a point estimate from two years. The public summaries lack paired monthly errors for a comparable holdout analysis. No model or threshold changed.

## Aqua reference drift

Aqua began drifting to a later overpass time in July 2021 and stopped routine orbit maneuvers in January 2022 ([NSIDC notice](https://nsidc.org/data/user-resources/data-announcements/ongoing-changes-terra-and-aqua-orbits-impacting-modis-snow-and-sea-ice-products)). Our factors were learned on 2016–2018, before the drift. All 72 open months from 2022 to 2025 fall inside it, while the sealed 2020–2021 window lies mostly before it.

Fire activity changes through the afternoon, so a later overpass can sample a different part of the day. The drift could therefore change the Aqua-to-VIIRS relationship without any change in fires. We measured the delay: about 3 minutes in 2022 and 67 minutes in 2025 in both regions. The Aqua/VIIRS ratio fell in California and rose in British Columbia, with overlapping ranges, so the effect on fire rates is unproven. Read open-period agreement and error as agreement with a moving reference. [The drift study](REFERENCE_DRIFT.md) gives the method and the sensitivity checks. [QUAL-002](QUALITY_REGISTRY.md) records the working hypothesis.

## Observation limits and future validation

Removing cloud and missing classes avoids counting an unseen cell as a day without fire. If conditions on missing dates differ from those observed, the rate can still be biased. Matching dates removes one source of discrepancy. The stricter common-cell check requires usable observations from both instruments in the same cell on the same UTC day. Neither check recovers unobserved fires.

Aqua agreement measures cross-sensor consistency. Exploratory comparisons against official incident counts and burned area now appear in [ENVIRONMENTAL_COMPARISON.md](ENVIRONMENTAL_COMPARISON.md) (CAL FIRE SRA counts and `603,692` burned acres) and [BC_ENVIRONMENTAL_COMPARISON.md](BC_ENVIRONMENTAL_COMPARISON.md) (BC Wildfire Service `7,173` fires and `4,997,721.79 ha`), showing comparable directional agreement without establishing a learned-correction ordering advantage. Mapped fire perimeter polygons and burn-severity validation over matched footprints remain future work. The [Northern Morocco regional study](submission/REGIONAL_TRANSFER_PROTOCOL.md) is independent of the city-box results. Of 48 candidate months, 28 met regional eligibility requirements. Local Residual AI issued three correct directions and withheld 25 months. The fixed conversion had the lowest MAE.

Future NOAA-20 and NOAA-21 comparisons would need platform-specific product and quality checks, new overlap estimates and independent time splits. We have not evaluated those transitions or transferred the Suomi NPP calibration to them.

## Open monthly diagnostics

Run `python benchmark/open_diagnostics.py` to recompute the following comparisons from the eligible open counts and frozen coefficients. Each row pools months within one region and year. A positive reduction means lower mean absolute error (MAE) after adding the residual. The reference is Aqua.

| Region | Year | Months | Single-factor MAE | Residual MAE | MAE reduction | Within one error allowance |
|---|---|---:|---:|---:|---:|---:|
| British Columbia | 2022 | 9 | 0.011053 | 0.007654 | 30.75% | 8 |
| British Columbia | 2023 | 11 | 0.016325 | 0.017532 | -7.39% | 9 |
| British Columbia | 2024 | 7 | 0.004853 | 0.006960 | -43.41% | 7 |
| British Columbia | 2025 | 8 | 0.012906 | 0.011267 | 12.70% | 6 |
| California | 2022 | 9 | 0.003470 | 0.003332 | 3.96% | 9 |
| California | 2023 | 11 | 0.006280 | 0.006164 | 1.84% | 11 |
| California | 2024 | 7 | 0.008019 | 0.007011 | 12.57% | 6 |
| California | 2025 | 10 | 0.011244 | 0.010690 | 4.93% | 7 |

The residual estimate was closer to Aqua in 48 of 72 months. British Columbia in 2023 illustrates why the number of wins and the size of errors both matter. The residual estimate was closer in seven of eleven months, yet its MAE rose by 7.39%. These small, temporally related groups describe variation in this sample. They cannot establish a stable advantage in a new year.

The error allowance targets roughly the 75th percentile of scaled absolute errors on weekly training folds. Monthly absolute error fell within one allowance in 63 of 72 cases (87.5%). This measures the size of rate errors. It gives no guaranteed probability that a direction is correct.

| Decision rule on the same 72 months | Issued | Agreed with Aqua | Aqua within margin | Reversed |
|---|---:|---:|---:|---:|
| Residual with practical margin only | 45 | 42 | 3 | 0 |
| Residual with additional error allowance | 38 | 38 | 0 | 0 |
| Single factor with residual model’s allowance | 36 | 36 | 0 | 0 |
| Single factor with recomputed allowance | 36 | 36 | 0 | 0 |

The extra allowance withheld four directions that agreed with Aqua along with all three unsupported directions. The threshold sweep shares the residual model’s allowance with the single-factor and seasonal estimates to hold caution fixed for each month. The evaluation harness instead recomputes the allowance using the single-factor rate when it removes the residual. That changes all 72 allowance values and zero decisions at the frozen threshold. The two procedures may diverge at other thresholds.
