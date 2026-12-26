# THE THIRD EYE

**Is that wildfire trend real, or just a satellite switch?**

[**▶ Live demo**](https://the-third-eye-redemption.vercel.app) · [Methods](https://the-third-eye-redemption.vercel.app/methods) · [Judges: 3-minute tour](https://the-third-eye-redemption.vercel.app/methods#judges) · [![CI](https://github.com/yassirHam/THE-THIRD-EYE/actions/workflows/ci.yml/badge.svg?branch=ieee/submission)](https://github.com/yassirHam/THE-THIRD-EYE/actions/workflows/ci.yml)

![The Third Eye home page](frontend/public/og/home.png)

**Team Parallax Zero** · NASA Space Apps Challenge 2026 (MODIS and VIIRS hot spots) · IEEE CS AI Rising Stars submission

When NASA's fire record moves from MODIS Aqua to VIIRS, charts can jump up or down even when the fires did not change.
The Third Eye estimates a comparable fire-detection rate and flags comparisons too uncertain to publish.

**What the AI adds.** Across 46 eligible holdout months, the learned correction reduced mean absolute rate error by 10.3%. It issued 25 correct directional claims. The same decision rule without the correction issued 26. Neither issued an incorrect or unsupported claim in this sample. Zero errors in 25 claims still allows a true error rate of up to 11.3% (one-sided 95% bound, treating months as independent).

[Read the one-page results](docs/submission/ONE_PAGE_RESULTS.md) · [Reproduce the public numbers](docs/submission/REPRODUCTION_AUDIT_GUIDE.md)

[Related work and originality](docs/RELATED_WORK.md) · [Student team and mentor](docs/TEAM.md) · [Recruitment status](docs/submission/PILOT_STUDY_PROTOCOL.md)

The open rate advantage depends on the years included. Leaving 2022 out reverses the sign of the average gain. [Year-by-year sensitivity and limits](docs/SCIENTIFIC_APPENDIX.md#statistical-interpretation).

The Aqua reference has also been moving. Its overpass began drifting later in July 2021, so every open month from 2022 to 2025 falls inside the drift. We measured a delay of 3 minutes in 2022 and 67 minutes in 2025. Its effect on the comparison is unproven. [Drift study](docs/REFERENCE_DRIFT.md).

## Quick start (3 commands)

```bash
pip install -r requirements.txt                 # Python 3.11
python -m pytest -q                             # includes jury summary checks
python benchmark/run_benchmark.py --check       # reproduces every open-benchmark number; changes no file
```

Frontend: `cd frontend && npm ci && npm run build && npx vite preview`.

## Repository layout

| Folder | What it holds |
|---|---|
| `science/` | Rate definition (R = 1000·ΣD/ΣO), calendars, single-factor calibration a_H |
| `eval/` | Frozen metrics and the evaluation runner; `eval/sealed_2020_2021/` holds the one-shot sealed results |
| `benchmark/` | Public 120-case benchmark inputs, frozen models, reproduction scripts |
| `pipeline/`, `artifact_pipeline/` | NASA extraction and artifact building |
| `notebooks/` | Colab notebooks for NASA Earthdata extraction (`archive/` keeps early prototypes) |
| `frontend/` | The website (Vite + React); `frontend/api/` is the Blind Pilot collector |
| `tests/` | Python tests |
| `docs/` | Data card, pilot collection setup; `docs/internal/` keeps the team's working plans |

Licenses: code MIT ([LICENSE](LICENSE)) · benchmark and derived data CC BY 4.0 ([LICENSE-DATA](LICENSE-DATA)) · NASA source data follows NASA's open data policy. How to cite: [CITATION.cff](CITATION.cff). History and the pre-registration trail: [CHANGELOG.md](CHANGELOG.md).
---

## Start Here (IEEE Judges)

| Action | Route (local app) | What you will see |
|---|---|---|
| **Try a case** | [/mission?view=case](https://the-third-eye-redemption.vercel.app/mission?view=case) | Three curated real cases: (1) supported trend (`BC · Sep 2022`), (2) 3-view matched-date missing-day proof (`CA · Jul 2024`, 20/31 VIIRS days — **59.3%** of the gap is missing dates alone!), (3) real model failure (`BC · Nov 2022`). Switch satellites in one click. |
| **Inspect a failure** | [/mission?view=failures](https://the-third-eye-redemption.vercel.app/mission?view=failures) | Paired-eligible Stage A reversal (`BC · Nov 2022`) where Residual AI's point estimate also leaned the wrong way, plus the 10 supported trends Residual AI conservatively withheld. |
| **See all results** | [/mission?view=results](https://the-third-eye-redemption.vercel.app/mission?view=results) | Continuous all-predictions MAE (including peer-inspired per-month seasonal competitor by CA vs BC), frozen missing-day stress test across all 72 complete months, and full confusion breakdown. |
| **Run the blind pilot** | [/pilot](https://the-third-eye-redemption.vercel.app/pilot) | Counterbalanced 8-case practitioner trial comparing a **Conventional Calibrated Calendar (`a_H`)** vs **THE THIRD EYE**, with within-set recorded-seed shuffling, both sensors' target-month file counts in both conditions, target Aqua rates strictly locked until submission, and automatic `pilot_results.csv` export. |
| **Explore global map & Lab** | [/lab](https://the-third-eye-redemption.vercel.app/lab) | Leaflet global-to-city map (`Dark Atlas`, `Satellite`, `Streets`) + 3-tab fire calendar, Stage A replay, and Colab expansion workflow. |
| **Reproduce the benchmark** | [/mission?view=reproduce](https://the-third-eye-redemption.vercel.app/mission?view=reproduce) | SHA-256 checksums, `stage_a_real_CA_BC` replay status (`reproduced`), and one-command CLI reproduction. |

---

## Verified Open-Data Results (`2022–2025`, California & British Columbia)

**Headline finding (accuracy vs. coverage — knowing when to withhold a fire-trend claim)**:
- Across the `72` paired-eligible `2022–2025` region-months (`48` decisive Aqua-to-Aqua trends + `24` within-margin months), **Residual AI answered `38` decisive cases with `0` wrong directions and `0` unsupported claims** (withholding `34` cases: `10` decisive + `24` within-margin). By contrast, Stage A finite-factor audit without residual AI answered `43` of 48 decisive cases, with **42 correct directions** and `1` opposite reversal (`GAUL-826:2022-11`, British Columbia · Nov 2022, where the residual estimate stayed inside the practical margin) and issued `2` unsupported claims among the separate 24 within-margin cases.
- The [repaired city audit](docs/CITY_DIRECTION_AUDIT.md) covers 62 boxes across Morocco and the US. Local calibration was possible in 42. In the other 20, only raw VIIRS could be compared with Aqua. Across the calibrated boxes, raw VIIRS had lower mean absolute error than ungated Residual AI (0.018316 vs 0.022497, weighting boxes equally). The [coverage review](docs/CITY_COVERAGE_REVIEW.md) separates the original v1 study from v2.

**Unified eligibility rule** (identical across Lab calendars, benchmark, pilot, and video): a month is paired-comparison-eligible only when both Aqua and VIIRS have complete daily files and 100% processed footprint coverage (**72 of 96** months in 2022–2025; **46 of 48** months in the sealed `2020–2021` holdout, where `2021-09` had missing Aqua days in both CA and BC). Residual AI weights and error scale $\hat{\sigma}$ were frozen strictly on `2016–2018` LOYO out-of-fold residuals with `a_H` recomputed inside every fold (`2019` is previously inspected development data excluded from current fitting).

### Sealed `2020–2021` One-Shot Holdout Results (`N = 46` Paired-Eligible Months: 31 Decisive + 15 Within-Margin)
Executed one-shot with frozen `2016–2018` models via `eval/run_eval.py` (official summaries in `eval/sealed_2020_2021/`; raw `2020–2021` daily parquet remains offline; boundaries extracted from geoBoundaries ADM1 polygons for CA/BC because the original P5 file was not retained; `cases_sha256`: `775d4f32682ece33...`):

| Method (Frozen `2016–2018` Models) | Correct dir. | Reversals | Missed changes | Unsupported claims | Withheld (decisive / margin) | All-46 Rate MAE |
|---|---:|---:|---:|---:|---:|---:|
| Raw handover (A) | 27 / 31 | 0 | 4 | 1 | 0 / 0 | `0.04177` |
| Single-factor `a_H` (B) | 30 / 31 | 0 | 1 | **4** | 0 / 0 | `0.02128` |
| Stage A finite audit (D) | 30 / 31 | 0 | 0 | **4** | 1 / 11 | `0.02128` |
| **Residual AI (E, frozen 2016–2018)** | **25 / 31** | **0** | **0** | **0** | **6 / 15** | **`0.01910`** (`-10.3%` vs `a_H`) |
| Residual AI ablation (residual removed) | 26 / 31 | 0 | 0 | 0 | 5 / 15 | `0.02128` |

*Sensitivity (`All 48` sealed months incl. incomplete `2021-09`)*: Residual AI answered `27/33` decisive cases with `0` reversals, `0` missed, `0` unsupported claims, and all-48 MAE **`0.01985`** vs `0.02209` (`a_H` / Stage A audit, `4` unsupported claims) and `0.04357` (raw handover).

### Table 1 · Issued Decisions & Confusion Breakdown (`72` Paired-Eligible Months — Lead Result)
| Method | Correct dir. | Opposite reversals | Missed changes | Unsupported claims | Withheld (decisive / margin) |
|---|---:|---:|---:|---:|---:|
| Raw handover (A) | 43 / 48 | 0 | 5 | 3 | 0 / 0 |
| Single-factor `a_H` (B) | 42 / 48 | 1 | 5 | 2 | 0 / 0 |
| Seasonal-factor competitor | 42 / 48 | 0 | 6 | 2 | 0 / 0 |
| Stage A finite audit (D) | 42 / 48 | 1 | 0 | 2 | 5 / 22 |
| **Residual AI (E, 2016–2018 OOF-calibrated)** | **38 / 48** | **0** | **0** | **0** | **10 / 24** |
| Residual AI ablation (residual removed) | 36 / 48 | 0 | 0 | 0 | 12 / 24 |

*Block-bootstrap baseline (C) is unavailable at whole-region monthly granularity (1 block/region-month < minimum 2 blocks) and runs automatically whenever multi-block sub-regions are supplied.*

### Table 2 · Flagship Matched-Date Missing-Day Stress Test (`n = 72` Complete Months)
In California July 2024 (`Aqua 31/31d`, `VIIRS 20/31d`), restricting Aqua strictly to VIIRS's 20 dates shifts Aqua from `0.3022` to `0.2093` (`-0.0929`, **59.3%** of the total `-0.1566` gap) before switching sensors; sensor shift accounts for the remaining **40.7%** (`O_common` ratio `1.4314` across `9,177,265` cell-days). Applying three frozen missing-day gaps to all 72 complete months:

| Frozen missing-day mask (`n = 72`) | Aqua flips (dates alone) | Stage A flips | Stage A MAE (complete → masked) | Unguarded AI flips | THE THIRD EYE |
|---|---:|---:|---:|---:|---:|
| CA Jul 2024 real pattern (11 days missing) | 10 / 72 | 15 / 72 | `0.00952` → `0.01572` | 10 / 72 | 72 / 72 withheld |
| 7-day mid-month outage (days 12–18) | 4 / 72 | 5 / 72 | `0.00952` → `0.01208` | 3 / 72 | 72 / 72 withheld |
| 10-day late-month gap (days 20–29) | 8 / 72 | 9 / 72 | `0.00952` → `0.02168` | 10 / 72 | 72 / 72 withheld |

The Third Eye withholds every incomplete month by rule, so it issues no direction under these masks. The last column shows the rule working. It is not an accuracy score.

### Table 3 · Continuous Rate MAE (All Numeric Predictions, Including Peer Seasonal Competitor)
| Open-data scope (2022–2025) | Raw handover | Single-factor `a_H` | Seasonal competitor (LMA-style) | Residual AI (seasonal + coverage) |
|---|---:|---:|---:|---:|
| **72 paired-eligible months (Primary pooled)** | 0.02450 | 0.00952 | 0.01359 | **0.00909** (bias `-0.00036`) |
| ↳ California only (37 eligible months) | 0.01285 | 0.00727 | **0.00672** | 0.00686 |
| ↳ British Columbia only (35 eligible months) | 0.03682 | 0.01189 | 0.02084 | **0.01145** |
| All 96 months including 24 partial (Sensitivity) | 0.02670 | 0.01177 | 0.01520 | **0.01092** (bias `-0.00041`) |

Seasonal calibration had the lowest MAE in California. Residual AI had the lowest pooled MAE, yet single-factor calibration beat it in British Columbia in 2023 and 2024. Across all 72 months, adding the uncertainty check to the residual model withheld three unsupported directions and four that agreed with Aqua. See the [regional results](docs/SCIENTIFIC_APPENDIX.md#open-monthly-diagnostics) and [month-by-month sensitivity checks](docs/OPEN_BENCHMARK_ROBUSTNESS.md).

---

### Does the same correction help in Morocco?

Seven of 21 Moroccan boxes supported local calibration. Across 252 paired box-months in the [v2 city audit](docs/MOROCCO_CITY_DIAGNOSTICS.md), raw VIIRS had the lowest average error. In the 3rd fully evaluated regional ecosystem — the [Northern Morocco Rif & Middle Atlas study](docs/submission/REGIONAL_TRANSFER_PROTOCOL.md) (`MA-RIF-MIDDLE-ATLAS-V1`, `83,303` cells, `28/48` eligible months) — local Residual AI issued `3` correct / `0` wrong / `25` withheld and Shared CA+BC issued `2` correct / `0` wrong / `26` withheld (recording `0` false claims in each separate regional evaluation alongside high explicit abstention: `38/72` open CA/BC, `25/46` sealed CA/BC, `3/28` Local / `2/28` Shared Morocco). Fixed conversion had the lowest rate error. These findings apply to the tested areas.

### City Reliability, Conformal Prediction & Geographic Generalization (`42` V2 Cities, `1,571` Box-Months)

In the exploratory [City Reliability Lab](docs/CITY_RELIABILITY_LAB.md), AI+Raw consensus reached `77.5%` accuracy (`40.1%` coverage, `142` false); the LOCO learned reliability gate reached `85.8%` accuracy (`48` false, `21.6%` coverage at `p >= 0.75`); the Adaptive Method Router reached `85.6%` accuracy (`54` false, `23.8%` coverage); spatiotemporal double holdout reached `84.6%` at `p >= 0.75` and `88.3%` at `p >= 0.80`; and 3-class Split Conformal Prediction measured empirical coverage under spatial, temporal, and cross-continent shift (`79.5%` LOCO, `79.1%` temporal, `76.3%` USA→Morocco at nominal `80%`). In the full `42`-city (`13`-tile, `1,562` matched city-months) [multi-scale spatial audit](docs/MULTISCALE_EVALUATION_PROTOCOL.md), expanding footprints to `+50 km` raises `Consensus + 80% Allowance` accuracy from `83.1%` to `91.9%` (`+8.82 pp`, `28`-cluster 95% CI `[+3.40, +15.94 pp]`, reversals `19 → 8`), while target-free adaptive escalation reaches `86.0%` own-scale accuracy (`37.0%` coverage, `81` false) vs `58.3%` against the original `0 km` city (`227/253` = `89.7%` wider-area vs `67/253` = `26.5%` original-city on escalated calls), demonstrating why expanded footprints must always disclose their geographic scope.

### What can three recovered days tell us?

In [144 of 216 simulated outages](docs/ARCHIVE_RECOVERY_TIE_DIAGNOSTICS.md), all three candidate blocks have the same visible neighbors. The highest-activity rule picks the earliest block in a tie. The five published replays show how that choice can matter. Six days remain missing after retrieval, so the public calendar would still withhold a directional conclusion.

## Run Locally, Reproduce & Expand Globally

```bash
# 1. Reproduce the primary 72 paired-eligible open benchmark
python benchmark/run_benchmark.py --split eligible_paired_2022_2025
python benchmark/open_diagnostics.py
python benchmark/open_robustness.py
python benchmark/repair_tie_diagnostics.py
python benchmark/repair_sensitivity.py
python benchmark/morocco_city_diagnostics.py

# 2. Run all evaluation, residual AI, matched-date, and Evidence Repair tests
pytest eval/test_eval_harness.py tests/science/test_residual_ai.py tests/science/test_matched_date_experiment.py tests/science/test_evidence_repair.py -v

# 3. Recreate and run the sealed 2020–2021 evaluation (using NASA LP DAAC Colab notebook or local parquet)
python -m artifact_pipeline.build_sealed_2020_2021_package \
    --daily-parquet "$SEALED_PARQUET" \
    --sealed-dir "$SEALED_EVAL_DIR" \
    --out-summary eval/eval_summary_sealed_2020_2021.json

# 4. Start the interactive frontend
cd frontend && npm install && npm run dev
```

- **Sealed `2020–2021` Holdout Notebook (~15 min in Colab)**: Open [THE_THIRD_EYE_Sealed_2020_2021_Holdout_Colab.ipynb](notebooks/THE_THIRD_EYE_Sealed_2020_2021_Holdout_Colab.ipynb) to extract NASA `MYD14A1.061` + `VNP14A1.002` strictly for `2020–2021` across the 7 CA/BC tiles, save `sealed_daily_CA_BC_2020_2021.parquet` to Google Drive, and execute `eval/run_eval.py` one-shot.
- **Global Expansion (Google Colab)**: Open [THE_THIRD_EYE_Global_NASA_Colab.ipynb](notebooks/THE_THIRD_EYE_Global_NASA_Colab.ipynb) in Colab to extract NASA `MYD14A1.061` + `VNP14A1.002` for any city or country, enforce `D <= O` and `2020–2021` sealed quarantine, calibrate local Stage A / Seasonal / Residual AI models, and export a SHA-256 verified bundle for the Global Map.
- **Registered Top End savanna transfer pilot**: Only 22 of 48 months qualified against a minimum of 24. We withheld scores for this Australian region. [Qualification record](docs/submission/REGIONAL_TRANSFER_PROTOCOL.md).
- Full documentation: [docs/README.md](docs/README.md) · [ONE_PAGE_RESULTS.md](docs/submission/ONE_PAGE_RESULTS.md) · [PILOT_STUDY_PROTOCOL.md](docs/submission/PILOT_STUDY_PROTOCOL.md) · [IEEE_NOMINATION_DRAFT.md](docs/submission/IEEE_NOMINATION_DRAFT.md) · [SECURITY.md](SECURITY.md).
