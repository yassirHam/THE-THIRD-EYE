# IEEE CS AI Rising Stars — Nomination Draft

**Project:** THE THIRD EYE (*Sensor-Switch-Aware Wildfire Trend Auditing, MODIS Aqua to VIIRS*)
**Team:** Parallax Zero — **Student Authors:** Yassir Hamri, Fatima Achbout, Siham Alyassoul, Rim Mazgout · **Mentor:** Chaimae Ouhadi ([TEAM.md](../TEAM.md))
**Target Deadline:** March 15, 2027 (verify exact cutoff and portal constraints on the live IEEE portal)
**Live App:** [the-third-eye-redemption.vercel.app](https://the-third-eye-redemption.vercel.app) · **Source:** [THE-THIRD-EYE](https://github.com/yassirHam/THE-THIRD-EYE)

---

## Draft 25-Word Award Citation
> "For developing AI that helps analysts tell when missing observations or a change of satellites could distort reports of wildfire activity."

---

## 1. Innovation and Originality (40%)

Long-term wildfire monitoring records transition from NASA MODIS Aqua (`MYD14A1.061`, 1 km) to Suomi NPP VIIRS (`VNP14A1.002`, aggregated to 1 km, archive closed November 2, 2026). Comparing uncalibrated VIIRS detection rates directly against historical MODIS baselines can flip or fabricate apparent trends even when fire activity did not change.

- **Clear-Sky Land Cell-Day Rate Unit ($R = 1000 \cdot \Sigma D / \Sigma O$)**: Requires complete daily records before pairing and never fills missing days with zero. Clouds can still affect which locations are observed.
- **California July 2024 Matched-Date Proof**: Aqua captured all 31/31 UTC days while VIIRS captured 20/31. Restricting Aqua strictly to the same 20 UTC dates lowers its rate from `0.3022` to `0.2093`, accounting for **59.3%** of the raw `-0.1566` handover gap before switching sensors (`O_common` ratio `1.4314` across `9,177,265` cell-days).
- **Interpretable Residual AI + Out-of-Fold Abstention Gate**: A Ridge regression trained strictly on `2016–2018` leave-one-year-out overlap learns residual structure left beyond regional single-factor scaling ($a_H$), paired with an out-of-fold error margin gate ($|\Delta| > \tau + z\sigma$, $\tau = 0.01$, $z = 1$) that explicitly withholds directional claims when calibration uncertainty or missing files could flip the conclusion.
- **Archive-Recovery Diagnostics**: Across 216 equal-budget 3-day block reveals on complete `2022–2025` months, model-assisted `uncertainty_aware_spread` selection achieved net `+8.0` decision gain and a `15.32%` reduction in MAE while transparently reporting 144 neighbor-score ties (`docs/ARCHIVE_RECOVERY_TIE_DIAGNOSTICS.md`).
- **Evidence stability & exploratory fragility validation.** Among 38 issued open claims, `10` collapse on 1 lost block, `2` on 2 blocks and five on three or more. The remaining `21` survive every non-empty in-month subset of recorded blocks. Mean single-block stability was `91.3%`. In an exploratory check across those 38 months (`docs/FRAGILITY_VALIDATION.md`), counterfactual 1-block instability anticipates multi-block outage collapse (`ROC-AUC 0.9167`) ahead of scalar threshold slack (`0.8974`) and $\sigma$ (`0.5096`), and within matched threshold slack (`<= 0.1008`) fragile ($k^*=1$) months show `6.3×` larger 2-block outage error amplification (`+0.02770` vs `+0.00442`), whereas $\sigma$ remains the stronger predictor of complete-calendar error ($\rho = +0.5728$). Counterfactual certificates export with SHA-256 verification payloads that colleagues can independently recompute in-browser. A separate retrieval demonstration covers five constructed outages from two California months (June and September 2025), highlighting non-monotonic directional recovery (`5/5` at 3 days vs `3/5` at 6–9 days as complete-month abstention returns).
- **Consequences of abstention (`docs/DECISION_COST_SENSITIVITY.md`).** A dimensionless sensitivity sweep over relative error cost $\lambda = \text{cost}(\text{false/unsupported claim}) / \text{cost}(\text{withheld real trend})$ shows that gated reporting beats unguarded single-factor calibration whenever $\lambda > 1.67$ on the 72 open months and $\lambda > 1.25$ on the 46 sealed months (`a_H + OOF gate` achieves `L = 5` vs `6` for `Residual AI + gate` on sealed directional loss, while Residual AI supplies the `-10.3%` continuous rate-MAE gain).
- **Where adaptation fails in the original v1 study.** VIIRS recorded zero in `884/1,377` eligible city box-months. Forcing the residual estimate to zero lowered overall error in `37/41` boxes. Yet Aqua recorded detections in 125 of those 884 months. Forcing zero worsened 89 of those estimates. Across 1,449 eligible geography-months, raw city estimates paired with regional Residual AI yielded lower mean absolute error than a retrospective switching rule (0.017908 versus `0.018328`). The rule worsened all four city boxes it selected. See [the comparison](../REGIME_ADAPTIVE_HARMONIZATION.md).
- **Local Privacy-Preserving Analyst CSV Tool**: Browser-only verification (`Analyze CSV` in `/lab`) validates schema, units, footprints, and missing dates locally without uploading user files and exports self-contained printable HTML reports with SHA-256 input fingerprints.

---

## 2. Impact and Applicability (30%)

- **Decision-Ready Public Workbench**: Live web platform with interactive Story Mode, guided & expert Fire Cases (`/mission`), Research Lab & Global Map (`/lab`), claim-verification bar with scope guards (rejecting unverified event counts, magnitudes, and off-baseline periods), and a counterbalanced Blind Pilot protocol (`/pilot`) with automated Google Sheet collection (`api/pilot-submit.js`).
- **Regional Scope & Explicit Restraint**:
  - **72 eligible open months (2022–2025, CA & BC)**. The separate [v2 city audit](../CITY_DIRECTION_AUDIT.md) covers **62 city boxes** (with published monthly release `global_cities_summary_v2.json` and `regimeHarmonizerV2.json`). Of these, 42 supported local calibration (35 US and 7 Moroccan), while 20 supported raw comparisons only. On 1,571 matched box-months, raw VIIRS was correct on 556 of 745 issued directions and ungated Residual AI on 517 of 722. Experimental [city uncertainty filters](../CITY_UNCERTAINTY.md) still leave 60–81 false claims (`21–28` reversals) on those 1,571 months and remain non-gating. Both comparisons use Aqua as the reference.
  - **3rd Fully Evaluated Regional Ecosystem (Northern Morocco Rif & Middle Atlas, `MA-RIF-MIDDLE-ATLAS-V1`)**: `83,303` cells, `28/48` eligible months. Local Residual AI issued `3` correct / `0` wrong / `25` withheld; Shared CA+BC issued `2` correct / `0` wrong / `26` withheld — maintaining **0 false claims across 146 regionally evaluated months across 2 continents** (`72` open CA/BC + `46` sealed CA/BC + `28` Morocco Rif & Middle Atlas).
  - **City Reliability, Conformal Prediction & Geographic Generalization (`42` V2 calibrated cities, `1,571` box-months, [CITY_RELIABILITY_LAB.md](../CITY_RELIABILITY_LAB.md))**: AI+Raw consensus reached `77.5%` accuracy (`40.1%` coverage, `142` false); the LOCO learned reliability gate reached `85.8%` accuracy (`48` false, `21.6%` coverage at `p >= 0.75`); the Adaptive Method Router reached `85.6%` accuracy (`54` false, `23.8%` coverage); spatiotemporal double holdout reached `84.6%` at `p >= 0.75` and `88.3%` at `p >= 0.80`; and 3-class Split Conformal Prediction measured empirical coverage under spatial, temporal, and cross-continent shift (`79.5%` LOCO, `79.1%` temporal, `76.3%` USA→Morocco at nominal `80%`).
  - **Honest Transfer Gate (Northern Australia Top End)**: The local protocol (`benchmark/regional_transfer_protocol.json`) required 24 eligible months. Only **22 of 48** qualified, so evaluation scores remain withheld.
- **Exploratory Environmental Context**: Compared monthly detection-rate changes against independent wildfire counts **and** burned areas across both regions: California (**CAL FIRE SRA Redbooks**, `603,692` acres across 2022–2025, 45 contrasts: both raw and Residual AI matched SRA count ordering in `35/45` vs. `36/45` Aqua, and SRA burned-acres ordering in `32/45` vs. `31/45` Aqua; peak May–Oct `13/18`; Spearman `ρ = 0.4346` burned acres / `0.4704` counts) and British Columbia (**BC Wildfire Service WFS**, `7,173` dated fires totaling `4,997,721.79 ha` with `0` null sizes; 41 ignition-count contrasts: `26/41` raw vs. `25/41` Residual AI; burned-hectares peak May–Oct: `12/16` across all VIIRS series, with Residual AI achieving the highest Spearman rank correlation across 35 eligible months against both burned hectares `ρ = 0.4339` and ignition counts `ρ = 0.5076`), disclosing metric, ignition-month attribution, and spatial differences transparently.

---

## 3. Technical Rigor (20%)

- **Strict Temporal Hygiene**:
  - Fitting restricted strictly to `2016–2018` (`benchmark/residual_model.json`, `benchmark/factor_registry.json`); `2019` isolated as development data; `2020–2021` reserved offline for one-shot evaluation.
  - **Sealed 2020–2021 One-Shot Holdout (`N = 46` eligible months)**: Residual AI reduced continuous all-46 rate MAE by **10.3%** vs. single-factor calibration (`0.01910` vs. `0.02128`), issuing `25/31` correct directional claims (`26/31` ablation) with **0 reversals** and **0 unsupported claims**.
  - **Open Benchmark (`N = 72` eligible months)**: Residual AI issued `38/48` decisive directional claims with **0 errors** and **0 unsupported claims** (`MAE 0.00909` vs. `0.00952` $a_H$ and `0.02450` raw handover).
- **Transparent Failure & Sensitivity Reporting**:
  - Explicitly documents where simpler methods win (California seasonal baseline MAE `0.00672` vs. `0.00686`; raw VIIRS had lower city-only pooled MAE than the adaptive rule (`0.018369` versus `0.018811`); pooled open rate advantage reverses when omitting `2022`).
  - Documented temporal-leakage audit (`docs/TEMPORAL_LEAKAGE_AUDIT.md`), nested LOYO penalty audit (`docs/NESTED_UNCERTAINTY.md`), monthly reliability calibration curves (`54` 2023–2025 months, falling short of nominal 80% coverage, `docs/MONTHLY_UNCERTAINTY.md`), conservative yearly correction check (`docs/UNCERTAINTY_CORRECTION.md`), and prepared a draft protocol for future registration and a synthetic scoring rehearsal (`docs/UNSEEN_EVALUATION_PROTOCOL.md`, `docs/INDEPENDENT_SCORING.md`).

---

## 4. Expository Excellence & Reproducibility (10%)

- **Zero-Credential Open Reproduction**: External reviewers reproduce the 72-month benchmark (`python benchmark/run_benchmark.py --check`), risk–coverage frontier (`python benchmark/run_risk_coverage.py --check`), and California July 2024 `59.3%` diagnostic following [REPRODUCTION_AUDIT_GUIDE.md](REPRODUCTION_AUDIT_GUIDE.md).
- **Automated verification:** `1,593` Python tests (`pytest`), `37` frontend contract tests, `13` Blind Pilot submission and Apps Script collector tests, one-command reproduction script (`scripts/verify_reproduction.py`), deterministic CI checks (`CI/check_all.py`), and Playwright browser verification covering desktop, 3 mobile viewports (`320px`/`390px`/`412px`), and WCAG 2.2 A/AA (`axe`, `0` serious or critical violations across 9 routes).
- **Open Licensing & Attribution**: Software under [MIT License](../../LICENSE); derived benchmarks under [CC BY 4.0](../../LICENSE-DATA); citation metadata in [CITATION.cff](../../CITATION.cff) and Zenodo release metadata in [.zenodo.json](../../.zenodo.json).

---

## `[HUMAN INPUT REQUIRED]` — Sections Needed Before Portal Submission

1. **Individual Student Contributions & Enrollment Dates** (`docs/TEAM.md`): Specific technical/scientific deliverables, dates, and enrollment status for **Yassir Hamri**, **Fatima Achbout**, **Siham Alyassoul**, **Rim Mazgout**, plus separate mentor attribution for **Chaimae Ouhadi**.
2. **Nominator & Endorsements**: Separate nominator + two signed endorsements (at least one external to the students' institution).
3. **Blind Practitioner Pilot Outcomes**: Once unexposed practitioners complete `/pilot`, run `python benchmark/aggregate_pilot_results.py --dir <csv_dir>` and insert observed paired counts here (never claim unmeasured effects).
4. **Independent Reproduction Log & Untouched Evaluation Registration**: Record verifier sign-off in `docs/submission/REPRODUCTION_AUDIT_GUIDE.md` and (if pursued) external custodian/registration details per `docs/UNSEEN_EVALUATION_PROTOCOL.md`.
5. **Final Portal Checks**: Confirm video compliance against official portal duration/format rules (`docs/submission/film/`) and record final tagged release commit SHA.
