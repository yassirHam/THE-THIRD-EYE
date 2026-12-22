# Stage 2A: City Reliability, Conformal Prediction & Geographic Generalization Lab

> **Scope & Separation Notice:** This document reports exploratory research on the **42 calibrated city boxes** (`1,571` paired box-months in `2022–2025`, US + Morocco). It is **strictly separated** from the frozen California (`GAUL-3218`) and British Columbia (`GAUL-826`) production models (`benchmark/residual_model.json`, `benchmark/factor_registry.json`) and never touches sealed `2020–2021` observations or V1 artifacts.

All results are deterministically reproducible from checked-in public files alone via:

```bash
python -m benchmark.city_reliability_lab --check
```

---

## 1. Training Baselines (`benchmark/city_training_baselines_v2.json`)

- Extracted strictly from `2016–2018` training-period open V2 checkpoints (`0` months from `2020–2021`, `0` months from `2022–2025`).
- Stores per-city `monthly_aqua_baselines_2016_2018` (`"1".."12"`) and `training_sensor_allowance_80pct` (29th/36th absolute monthly Aqua–VIIRS gap).
- **Sign parity verification:** `1,571 / 1,571` (`100.0%`, `0` mismatches) across `raw_handover`, `stage_a_point`, and `residual_ai` against `city_direction_audit_open_v2.json`.

---

## 2. Module 1 — Consensus Benchmark (`1,571` Box-Months, `42` Cities)

| Strategy | Issued | Coverage | Correct | False | Opposite Reversals | Unsupported Claims | Missed Changes | Accuracy (Issued) | 3-Class Accuracy |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `raw_handover` | 745 | 47.42% | 556 | 189 | 62 | 127 | 137 | 74.63% | 79.25% |
| `stage_a_point` | 765 | 48.70% | 559 | 206 | 69 | 137 | 127 | 73.07% | 78.80% |
| `residual_ai` | 722 | 45.96% | 517 | 205 | 64 | 141 | 174 | 71.61% | 75.88% |
| `ai_raw_consensus` | **630** | **40.10%** | **488** | **142** | 43 | 99 | 224 | **77.46%** | 76.70% |
| `ai_stage_a_consensus` | 653 | 41.57% | 496 | 157 | 51 | 106 | 208 | 75.96% | 76.77% |
| `three_way_consensus` | 623 | 39.66% | 485 | 138 | 42 | 96 | 228 | 77.85% | 76.70% |
| `training_allowance_ai` | 338 | 21.52% | 278 | 60 | 21 | 39 | 456 | 82.25% | 67.15% |
| `ai_raw_consensus_plus_allowance` | 327 | 20.81% | 272 | 55 | 19 | 36 | 464 | **83.18%** | 66.96% |

---

## 3. Module 2 — Learned Reliability Meta-Model & Adaptive Method Router

Classifier: `StandardScaler + LogisticRegression(C=0.5, max_iter=1000, random_state=42)` trained strictly on fold-only issued calls using **15** distinct non-collinear decision-time features (zero `r_aqua` / `reference` leakage, verified by target-perturbation tests). Descriptive full-data standardized weights are fitted on all `722` issued `residual_ai` calls (never used for out-of-sample evaluation).

### Out-of-Sample Summary at `p_min = 0.75` and `p_min = 0.80`

| Protocol (`n`) | Strategy | ROC-AUC | Brier | `p>=0.75` Issued (Cov) | `p>=0.75` Acc (False) | `p>=0.80` Issued (Cov) | `p>=0.80` Acc (False) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `loco_42_cities` (`1,571`) | `residual_ai_learned_gate` | 0.7412 | 0.1759 | 339 (21.58%) | **85.84%** (48) | 210 (13.37%) | **92.86%** (15) |
| `loco_42_cities` (`1,571`) | `raw_viirs_learned_gate` | 0.6998 | 0.1740 | 334 (21.26%) | **86.23%** (46) | 231 (14.70%) | **90.91%** (21) |
| `loco_42_cities` (`1,571`) | `consensus_learned_gate` | 0.6917 | 0.1615 | 346 (22.02%) | 84.97% (52) | 238 (15.15%) | **91.18%** (21) |
| `loco_42_cities` (`1,571`) | `adaptive_method_router` | — | — | 374 (23.81%) | **85.56%** (54) | 248 (15.79%) | **90.73%** (23) |
| `causal_temporal_2023_2025` (`1,193`) | `residual_ai_learned_gate` | 0.7389 | 0.1705 | 258 (21.63%) | **85.66%** (37) | 175 (14.67%) | **89.14%** (19) |
| `spatiotemporal_double_holdout` (`1,193`) | `residual_ai_learned_gate` | 0.7239 | 0.1768 | 253 (21.21%) | 84.58% (39) | 171 (14.33%) | **88.30%** (20) |
| `usa_to_morocco` (`252`) | `consensus_learned_gate` | 0.7025 | 0.1854 | 22 (8.73%) | 81.82% (4) | 8 (3.17%) | **87.50%** (1) |
| `morocco_to_usa` (`1,319`) | `consensus_learned_gate` | 0.7296 | 0.1620 | 310 (23.50%) | **88.39%** (36) | 276 (20.92%) | **90.94%** (25) |

At `p_min = 0.75` under LOCO, `adaptive_method_router` selects `stage_a_point` 150 times, `raw_handover` 125 times, `residual_ai` 99 times, and abstains 1,197 times.

---

## 4. Module 3 — Split Conformal Prediction (`{-1, 0, +1}`)

3-class multinomial `LogisticRegression` with fold-only `StandardScaler` and nonconformity score $s(x, y) = 1 - \hat{P}(y \mid x)$. `loco_conformal` uses a deterministic country-stratified cyclic rotation (`~60%` train / `~40%` calibrate per country); `geographic_usa_to_morocco` aggregates exact means across `25` deterministic random `20/15` US train/calibrate splits (`seeds 0..24`). Zero empty sets occur in `loco_conformal` and `temporal_split`; `1` empty set occurs across `6,300` split-predictions (`25 × 252`) in `geographic_usa_to_morocco` at `0.80` (`0` at `0.85` and `0.90`).

| Protocol (`n_test`) | Nominal $1-\alpha$ | Empirical Coverage | Gap | Avg Set Size | Directional Singletons (Acc / False) | Ambiguous Sets (`size >= 2`) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `loco_conformal` (`1,571`) | 0.80 | 0.7950 | -0.0050 | 1.192 | 372 (80.38% / 73) | 292 |
| `loco_conformal` (`1,571`) | 0.85 | 0.8428 | -0.0072 | 1.377 | 318 (82.08% / 57) | 534 |
| `loco_conformal` (`1,571`) | 0.90 | 0.8867 | -0.0133 | 1.715 | 270 (83.70% / 44) | 874 |
| `geographic_usa_to_morocco` (`252`, 25-split mean) | 0.80 | 0.7632 | -0.0368 | 1.241 | 43.00 (57.82% / 19.88) | 60.64 |
| `geographic_usa_to_morocco` (`252`, 25-split mean) | 0.85 | 0.8175 | -0.0325 | 1.488 | 35.12 (64.81% / 14.48) | 115.72 |
| `geographic_usa_to_morocco` (`252`, 25-split mean) | 0.90 | 0.8790 | -0.0210 | 1.881 | 28.44 (73.06% / 10.12) | 175.68 |
| `temporal_split` (`735`) | 0.80 | 0.7905 | -0.0095 | 1.203 | 121 (90.91% / 11) | 146 |
| `temporal_split` (`735`) | 0.85 | 0.8340 | -0.0160 | 1.324 | 107 (92.52% / 8) | 222 |
| `temporal_split` (`735`) | 0.90 | 0.8776 | -0.0224 | 1.510 | 91 (92.31% / 7) | 329 |

**Conformal Shift Finding:** Under cluster-dependent city folds and cross-continent transfer, finite-sample exchangeability does **not** strictly hold. Stratified-rotated `loco_conformal` stays close to nominal with mild undercoverage (`-0.50%` to `-1.33%`). Cross-continent `geographic_usa_to_morocco` (25-split mean) exhibits clear undercoverage (`-2.10%` to `-3.68%`), with interquartile ranges `[0.7262, 0.8016]` (`28.0%` of splits meeting nominal) at `0.80`, `[0.7738, 0.8651]` (`36.0%`) at `0.85`, and `[0.8175, 0.9206]` (`52.0%`) at `0.90`. The `temporal_split` (`2022 -> 2023 -> 2024–2025`) exhibits mild non-exchangeability undercoverage (`-0.95%` to `-2.24%`), while its directional singletons remain highly accurate (`90.9%–92.5%`).

---

## 5. Module 4 — Honest Target Assessment & Spatial-Scale Context

### Target Assessment (`>=85%` Accuracy, `>=35%` Coverage, `<=90` False Directions)

- **Not simultaneously met out-of-sample.** No strictly out-of-sample gate achieves all three targets simultaneously on the `1,571` small-box city-months.
- **What IS achieved:** `>=85%` accuracy and `<=90` false directions are reliably met out-of-sample at `p_min >= 0.75` (LOCO: `85.56%–86.23%` accuracy for `residual_ai_learned_gate`, `raw_viirs_learned_gate`, and `adaptive_method_router`, `46–54` false calls, `21.26%–23.81%` coverage) and `>90%` accuracy at `p_min = 0.80` (`15–23` false calls, `13.37%–15.79%` coverage). The coverage gap below `35%` reflects that the tested approaches failed to close the gap at small city-box scale; whether wider 25 km / 50 km footprints reduce it is tested separately in `docs/MULTISCALE_EVALUATION_PROTOCOL.md`.

### Spatial-Scale Context

| Scale Tier | Footprint Cells | Evaluated Months | Status |
| :--- | :--- | ---: | :--- |
| 42 Calibrated Small Cities (US + Morocco) | 898 – 7,985 (median 2,861) | 1,571 | Exploratory city reliability lab |
| +25 km Expanded Study Footprints (42 Calibrated Cities) | median 11,552 (includes 0 km box) | 1,562 | Verified NASA open-years (`13` tiles); 80% allowance AI `88.4%` (`21` rev), Cons+Allow `90.7%` (`14` rev) |
| +50 km Expanded Study Footprints (42 Calibrated Cities) | median 25,823 (includes 0 km box) | 1,562 | Verified NASA open-years (`13` tiles); AI MAE `0.0193` beats Raw `0.0206`; 80% allowance AI `89.5%` (`15` rev), Cons+Allow `91.9%` (`8` rev) |
| `MA-RIF-MIDDLE-ATLAS-V1` (Regional Pilot) | 83,303 | 28 | Preregistered regional transfer pilot (`2/2` correct, `26` withheld) |
| `GAUL-3218` (California) | ~474,000 | 37 | Frozen primary production benchmark |
| `GAUL-826` (British Columbia) | ~1,100,000 | 35 | Frozen primary production benchmark |

> **Expanded Study Footprints (`+25 km` / `+50 km`):** Enlarged bounding boxes (including the original `0 km` city interior) are verified across all `42` calibrated cities (`1,562` matched city-months, `13` tiles, `0 km` parity `0` mismatches, open years `2016–2018` & `2022–2025`, excluding `2019` and sealed `2020–2021`). Under target-free adaptive escalation, Adaptive Consensus + Allowance reaches `86.0%` own-scale accuracy at `37.0%` coverage (`81` false calls), while `227/253` (`89.7%`) of escalated calls match the wider area vs `67/253` (`26.5%`) for the `0 km` interior.
