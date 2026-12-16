# Proposed second evaluation of satellite fire detection rates

**Draft v0.1 · 16 December 2026 · Awaiting independent review and registration**

No registration, data availability, prior non-exposure or evaluation result is asserted. The following rules are proposals for a single historical evaluation. They may be revised only before registration and before any candidate inspection. The [temporal audit](TEMPORAL_LEAKAGE_AUDIT.md) describes the model under review.

## Question and scope

Does the frozen regional residual correction reduce mean absolute rate error against Aqua relative to the frozen single-factor VIIRS correction on new paired region-months? The unit is detected fire cell-days per 1,000 usable land cell-days. The question concerns agreement with Aqua. It cannot establish the number of wildfire incidents, burned area, operational performance or future prediction skill.

Proposed window **1 January through 31 October 2026 UTC**, inclusive. Cross all ten calendar months with California (GAUL-3218) and British Columbia (GAUL-826) to obtain **20 planned region-months**. These months follow the previously examined 2022–2025 period. The [data card](DATA_CARD.md) records 2 November 2026 as the end of Suomi NPP coverage. October is the last complete candidate month by this calendar rule. Exclude November and later dates. Availability of actual paired observations remains unverified. Do not substitute another satellite, geography, date range or product version. Keep 2020–2021 closed.

## Conditions before access

1. **Exposure review.** An independent custodian collects dated, signed statements from every contributor who could influence study design, extraction, tuning or interpretation. Check access histories, exports, notebooks, prior presentations and analysis logs using provenance metadata only. Record any exposure to candidate files, maps, counts, rates, coverage patterns, model outputs or derived summaries at either regional scale. Generic awareness of fire seasons is recorded separately. If direct exposure occurred, records conflict or non-exposure cannot be verified, stop this campaign. No selective deletion of exposed months and no claim of an unseen result.
2. **Freeze.** The science lead and independent reviewer approve one clean revision. Archive the Git tree, dependency lockfiles, execution environment, release identifier, exact scoring invocation, extraction configuration, masks, polygon and grid hashes, model, factors, baseline D/O totals, seasonal factors, thresholds, output schema and signed exposure log. Record SHA-256 for every input and executable. Validate the exact frozen scorer with synthetic missing-day, duplicate, zero-support, threshold-equality and wrong-region cases, then reproduce published open predictions to their displayed precision. No candidate data may enter these checks.
3. **Register.** An independent party timestamps an immutable copy of this protocol, manifest and signed approvals before candidate retrieval. Record the timestamp, registration identifier and digest. A local draft or Git commit alone cannot demonstrate prior registration. If a required artifact, timestamp, approval or independent custodian is missing, stop.
4. **Separate access.** Only the custodian retrieves the candidate archive after registration. Log retrieval time, archive revision, product identifiers, per-file checksums and the exact planned region-day grid. Preserve the first complete retrieval snapshot. Record missing files explicitly. A transport or authentication error is a failed retrieval, never evidence that a satellite observation is absent. Resolve it before scoring under the same frozen archive version or stop. Keep candidate data physically separate from fitting, development and earlier holdout storage.

### Current public configuration fingerprints

These are local file-byte checksums for review. A signed manifest must still capture the entire execution environment and the scoring implementation.

| File | SHA-256 |
|---|---|
| `benchmark/residual_model.json` | `2bcc199901ffefe3b8931aa9f8e8260e202b5fcf007be9b1f2e2a8233feaee38` |
| `benchmark/factor_registry.json` | `275f7efcdfd869a5c1b31dada03fc8632c09c26375009e2843e8830a5fda3667` |

## Measurement and eligibility

Use the existing daily 1 km sinusoidal grid with Aqua MODIS `MYD14A1.061` and Suomi NPP VIIRS `VNP14A1.002`, FAO GAUL 2015 level 1 boundaries and the original registered land mask. Require exact footprint identity, including 473,731 cells for California and 1,101,703 for British Columbia. A cell count alone cannot verify geometry. Do not remap to a successor product, change boundaries or use FIRMS points.

For each region, sensor and UTC day require a unique inventory entry, including an explicit flag for an absent file. Verify integer counts, internally consistent indicators and 0 ≤ D ≤ O ≤ P ≤ footprint, where P is processed land cells. D counts land FireMask classes 7–9 and O counts classes 5 and 7–9. Stop on duplicate or unexpected keys, unknown provenance, malformed present records, unexplained missing inventory entries or inconsistent counts. Archive daily quality flags before inspecting outcomes.

A region-month is eligible only if both sensors have a file on every calendar date, each daily P equals the entire regional footprint and each monthly O sum is positive. Cloudy cells remain outside O. Report every exclusion with the sensor, affected dates and all reasons. Never fill a missing observation with zero or infer eligibility from a rounded coverage fraction. Keep excluded rows in the coverage ledger. Do not score them or replace them with matched-date estimates.

**Proposed feasibility floor.** Require at least 14 of 20 eligible region-months, at least six per region, with at least one in January–May and one in June–October in each region. This is a minimum representation rule, not a statistical power calculation. The custodian checks coverage before revealing outcomes. Below the floor, report feasibility and exclusions only and stop without ranking methods. No extension or early success stopping is permitted.

## Locked scoring order

1. Compute each sensor's regional monthly rate as 1,000 × sum(D) / sum(O) on its own support. The custodian withholds target Aqua counts and rates until predictions are locked. Provide VIIRS inputs and eligibility flags to the scorer. Use the calendar-month Aqua baseline pooled over 2016–2018 from the frozen totals.
2. Generate predictions for every eligible month without refitting. Raw uses the VIIRS rate. Single-factor multiplies it by `full_training` for that region. Seasonal uses the frozen region-month ratio. Residual uses [the existing rate predictor](../eval/baselines.py) with calendar phase (month − 0.5) / 12 and usable fraction sum(O for VIIRS) / (footprint × calendar days). Freeze z = 1 and τ = 0.01. No update using earlier months of 2026, threshold sweep or adaptive method selection. Hash and timestamp the complete prediction table before releasing target Aqua. If any eligible prediction is absent or nonfinite, stop and report the failure.
3. Join once on region and month. Compute the primary paired difference Δ as the equal-weight mean of |Residual − Aqua| − |Single-factor − Aqua| across all eligible region-months, including abstentions. Use full precision for decisions. Δ < 0 means lower observed error for Residual, Δ = 0 a tie and Δ > 0 higher error. Report each MAE, Δ, and relative reduction only when the single-factor MAE is positive. Raw and seasonal comparisons are secondary. The primary comparator stays fixed regardless of rank.
4. For directional diagnostics subtract the historical baseline from target Aqua. Reference increase requires an effect above τ and decrease requires an effect below −τ. All other effects lie inside the practical margin. For Residual, issue a direction only when the absolute predicted effect strictly exceeds τ + z × estimated error. Tabulate correct calls, reversals, calls inside the reference margin, withheld clear directions and withheld within-margin months. Report issued / eligible, correct / issued and correct / reference-clear with numerators and denominators. Undefined ratios remain unavailable. Do not infer improved direction reliability from lower rate error.

## Dependence, publication and stop rules

The two regions can share a fire season and adjacent months can be correlated. Show per-region Δ, monthly paired losses and sensitivity after omitting each fixed two-month block across both regions together (Jan–Feb, Mar–Apr, May–Jun, Jul–Aug, Sep–Oct). Mark any sign reversal or tie. These checks are descriptive. One partial year cannot support independent-year confidence intervals or a general superiority claim. Avoid treating 20 cases as independent trials.

Release the complete denominator ledger, locked predictions, eligible references where licensing permits, all prespecified metrics, block sensitivity, provenance hashes, signed execution log and deviations regardless of outcome. Report missingness and any stop reason even if scoring never starts. If a freeze mismatch, leakage or scoring defect emerges after access, preserve the first record and mark the campaign compromised. Any corrected analysis is exploratory and must be labelled separately. Do not reuse the exposed cohort as a fresh test.
