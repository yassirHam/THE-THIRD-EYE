# IEEE CS AI Rising Stars — Verified Nomination Draft

**Project:** THE THIRD EYE (*Sensor-Switch-Aware Wildfire Trend Auditing, MODIS Aqua to VIIRS*)
**Team:** Parallax Zero — **Student Authors:** Yassir Hamri, Fatima Achbout, Siham Alyassoul, Rim Mazgout · **Mentor:** Chaimae Ouhadi ([TEAM.md](../TEAM.md))
**Target Deadline:** March 15, 2027 (verify exact cutoff and portal constraints on the live IEEE portal)
**Live App:** [the-third-eye-redemption.vercel.app](https://the-third-eye-redemption.vercel.app) · **Source:** [THE-THIRD-EYE](https://github.com/yassirHam/THE-THIRD-EYE)

---

## Draft 25-Word Award Citation
> "For developing interpretable AI that helps analysts assess historical fire trends across satellite changes and identify comparisons with insufficient observational evidence."

---

## 1. Innovation and Originality (40%)

Long-term wildfire monitoring records transition from NASA MODIS Aqua (`MYD14A1.061`, 1 km) to Suomi NPP VIIRS (`VNP14A1.002`, aggregated to 1 km, archive closed November 2, 2026). Comparing uncalibrated VIIRS detection rates directly against historical MODIS baselines can flip or fabricate apparent trends even when fire activity did not change.

- **Clear-Sky Land Cell-Day Rate Unit ($R = 1000 \cdot \Sigma D / \Sigma O$)**: Eliminates cloud-induced zero inflation and enforces strict daily completeness before pairing; never zero-fills missing satellite days.
- **California July 2024 Matched-Date Proof**: Aqua captured all 31/31 UTC days while VIIRS captured 20/31. Restricting Aqua strictly to the same 20 UTC dates lowers its rate from `0.3022` to `0.2093`, accounting for **59.3%** of the raw `-0.1566` handover gap before switching sensors (`O_common` ratio `1.4314` across `9,177,265` cell-days).
- **Interpretable Residual AI + Out-of-Fold Abstention Gate**: A Ridge regression trained strictly on `2016–2018` leave-one-year-out overlap learns residual structure left beyond regional single-factor scaling ($a_H$), paired with an out-of-fold error margin gate ($|\Delta| > \tau + z\sigma$, $\tau = 0.01$, $z = 1$) that explicitly withholds directional claims when calibration uncertainty or missing files could flip the conclusion.
- **Archive-Recovery Diagnostics**: Across 216 equal-budget 3-day block reveals on complete `2022–2025` months, model-assisted `uncertainty_aware_spread` selection achieved net `+8.0` decision gain and `-15.32%` MAE reduction while transparently reporting 144 neighbor-score ties (`docs/ARCHIVE_RECOVERY_TIE_DIAGNOSTICS.md`).
- **Counterfactual Wildfire Evidence Simulator & Minimum-Evidence Tipping Point ($k^*$)**: Interactive simulator in `/mission?view=results#counterfactual-sim` (`science/methods/counterfactual_evidence.py`, `docs/COUNTERFACTUAL_SIMULATOR.md`) partitions all 96 open months into exact in-month interior ISO weeks plus boundary days (zero adjacent-month spill; exact 6-decimal parity at 0 hidden blocks on all 72 complete months) alongside $2^3$ real 3-day-block recovery subsets across 0/3/6/9-day budgets with leakage-free pre-retrieval selectors and 1-click `.md` / printable HTML Stability Certificates. Across the 38 AI-issued open claims, `10` collapse on 1 lost block ($k^* = 1$), `2` on 2 blocks, `5` on $\ge 3$ blocks, and `21` survive every non-empty in-month subset (mean 1-block drop stability `91.3%`; median analytical min-days bound `5` days).
- **Zero-Preserving & Training-Only Regime-Adaptive Diagnostic (43 Geographies)**: Enforcing physical zero-detection preservation ($R_{\text{VIIRS}} = 0 \implies \hat{R} = 0$) across `884/1,377` fire-free city box-months improves Residual AI in `37/41` calibrated cities (`14` vs `8` beating raw). Gating Residual AI strictly by `2016–2018` LOYO fold stability ($a_H \ge 1.0$, relative spread $\le 0.10$; zero `2022–2025` leakage) achieves the lowest month-weighted MAE across all 43 calibrated geographies (`0.018328` vs `0.018674` raw and `0.022363` always-on Residual AI; `docs/REGIME_ADAPTIVE_HARMONIZATION.md`) while keeping frozen production models unchanged.
- **Local Privacy-Preserving Analyst CSV Tool**: Browser-only verification (`Analyze CSV` in `/lab`) validates schema, units, footprints, and missing dates locally without uploading user files and exports self-contained printable HTML reports with SHA-256 input fingerprints.

---

## 2. Impact and Applicability (30%)

- **Decision-Ready Public Workbench**: Live web platform with interactive Story Mode, guided & expert Fire Cases (`/mission`), Research Lab & Global Map (`/lab`), claim-verification bar with scope guards (rejecting unverified event counts, magnitudes, and off-baseline periods), and a counterbalanced Blind Pilot protocol (`/pilot`) with automated Google Sheet collection (`api/pilot-submit.js`).
- **Regional Scope & Explicit Restraint**:
  - **72 eligible open months (2022–2025, CA & BC)**: Evaluated transparently alongside calibrated vs. raw-only indicators across **62 city boxes** (**41 locally calibrated**: 34 US + 7 Morocco; **21 raw-only**: 7 US + 14 Morocco). Never transfers regional calibration factors across geographies.
  - **Honest Transfer Gate (Northern Australia Top End)**: Preregistered protocol (`benchmark/regional_transfer_protocol.json`) required 24 eligible months; only **22 of 48** qualified, so evaluation scores remain withheld.
- **Exploratory Environmental Context**: Compared monthly detection-rate changes against independent wildfire counts **and** burned areas across both regions: California (**CAL FIRE SRA Redbooks**, `603,692` acres across 2022–2025, 45 contrasts: both raw and Residual AI matched SRA count ordering in `35/45` vs. `36/45` Aqua, and SRA burned-acres ordering in `32/45` vs. `31/45` Aqua; peak May–Oct `13/18`; Spearman `ρ = 0.4346` burned acres / `0.4704` counts) and British Columbia (**BC Wildfire Service WFS**, `7,173` dated fires totaling `4,997,721.79 ha` with `0` null sizes; 41 ignition-count contrasts: `26/41` raw vs. `25/41` Residual AI; burned-hectares peak May–Oct: `12/16` across all VIIRS series, with Residual AI achieving the highest Spearman rank correlation across 35 eligible months against both burned hectares `ρ = 0.4339` and ignition counts `ρ = 0.5076`), disclosing metric, ignition-month attribution, and spatial differences transparently.

---

## 3. Technical Rigor (20%)

- **Strict Temporal Hygiene**:
  - Fitting restricted strictly to `2016–2018` (`benchmark/residual_model.json`, `benchmark/factor_registry.json`); `2019` isolated as development data; `2020–2021` reserved offline for one-shot evaluation.
  - **Sealed 2020–2021 One-Shot Holdout (`N = 46` eligible months)**: Residual AI reduced continuous all-46 rate MAE by **10.3%** vs. single-factor calibration (`0.01910` vs. `0.02128`), issuing `25/31` correct directional claims (`26/31` ablation) with **0 reversals** and **0 unsupported claims**.
  - **Open Benchmark (`N = 72` eligible months)**: Residual AI issued `38/48` decisive directional claims with **0 errors** and **0 unsupported claims** (`MAE 0.00909` vs. `0.00952` $a_H$ and `0.02450` raw handover).
- **Transparent Failure & Sensitivity Reporting**:
  - Explicitly documents where simpler methods win (California seasonal baseline MAE `0.00672` vs. `0.00686`; raw VIIRS lowest MAE on sparse city boxes in `24/41` locations; pooled open rate advantage reverses when omitting `2022`).
  - Documented temporal-leakage audit (`docs/TEMPORAL_LEAKAGE_AUDIT.md`), nested LOYO penalty audit (`docs/NESTED_UNCERTAINTY.md`), monthly reliability calibration curves (`54` 2023–2025 months, falling short of nominal 80% coverage, `docs/MONTHLY_UNCERTAINTY.md`), conservative yearly correction check (`docs/UNCERTAINTY_CORRECTION.md`), and drafted a preregistered untouched evaluation protocol + scoring rehearsal (`docs/UNSEEN_EVALUATION_PROTOCOL.md`, `docs/INDEPENDENT_SCORING.md`).

---

## 4. Expository Excellence & Reproducibility (10%)

- **Zero-Credential Open Reproduction**: External reviewers reproduce the 72-month benchmark (`python benchmark/run_benchmark.py --check`), risk–coverage frontier (`python benchmark/run_risk_coverage.py --check`), and California July 2024 `59.3%` diagnostic in under 10 minutes following [REPRODUCTION_AUDIT_GUIDE.md](REPRODUCTION_AUDIT_GUIDE.md).
- **Automated Verification Suite**: Every claim checked against frozen artifacts (`1,576` Python tests, `37` frontend contract tests, CI pipeline `CI/check_all.py`, automated Playwright regression across desktop & 3 mobile viewports + WCAG 2.2 A/AA `axe` accessibility checks).
- **Open Licensing & Attribution**: Software under [MIT License](../../LICENSE); derived benchmarks under [CC BY 4.0](../../LICENSE-DATA); citation metadata in [CITATION.cff](../../CITATION.cff) and Zenodo release metadata in [.zenodo.json](../../.zenodo.json).

---

## `[HUMAN INPUT REQUIRED]` — Sections Needed Before Portal Submission

1. **Individual Student Contributions & Enrollment Dates** (`docs/TEAM.md`): Specific technical/scientific deliverables, dates, and enrollment status for **Yassir Hamri**, **Fatima Achbout**, **Siham Alyassoul**, **Rim Mazgout**, plus separate mentor attribution for **Chaimae Ouhadi**.
2. **Nominator & Endorsements**: Separate nominator + two signed endorsements (at least one external to the students' institution).
3. **Blind Practitioner Pilot Outcomes**: Once unexposed practitioners complete `/pilot`, run `python benchmark/aggregate_pilot_results.py --dir <csv_dir>` and insert observed paired counts here (never claim unmeasured effects).
4. **Independent Reproduction Log & Untouched Evaluation Registration**: Record verifier sign-off in `docs/submission/REPRODUCTION_AUDIT_GUIDE.md` and (if pursued) external custodian/registration details per `docs/UNSEEN_EVALUATION_PROTOCOL.md`.
5. **Final Portal Checks**: Confirm video compliance against official portal duration/format rules (`docs/submission/film/`) and record final tagged release commit SHA.
