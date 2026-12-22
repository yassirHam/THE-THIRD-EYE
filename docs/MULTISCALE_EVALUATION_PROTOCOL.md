# Preregistered Multi-Scale Spatial Evaluation Protocol (`0 km` vs `+25 km` vs `+50 km` vs `Regional`)

> **Scope & Separation Notice:** Expanded `+25 km` and `+50 km` study footprints (enlarged rectangular bounding boxes that include the original `0 km` city footprint) are strictly **separate study footprints**. They **never** alter published `0 km` city badges, never modify frozen California (`GAUL-3218`) or British Columbia (`GAUL-826`) production models, and never touch sealed `2020–2021` observations.

---

## 1. Scientific Hypothesis

Stage 2A (`docs/CITY_RELIABILITY_LAB.md`) established that the tested models and 15 features did not simultaneously achieve `>=85%` directional accuracy, `>=35%` coverage, and `<=90` false directions on small `~1k–8k` cell city footprints. Those experiments do **not** prove the Aqua–VIIRS disagreement is irreducible or preclude improvement at wider spatial scales.

This protocol tests how rate MAE, ungated directional accuracy, `AI + Raw` consensus accuracy/coverage, and training-only 80% discrepancy allowance accuracy/coverage evolve as spatial footprint size increases:

$$\text{City Box (0 km)} \;\longrightarrow\; \text{+25 km Expanded Footprint} \;\longrightarrow\; \text{+50 km Expanded Footprint} \;\longrightarrow\; \text{Regional (83k–1.1M cells)}$$

---

## 2. Deterministic Geometry (`benchmark/multiscale_spatial_audit.py`)

For each calibrated city bounding box $(w, s, e, n)$ on WGS84 and buffer radius $r \in \{0, 25, 50\}\text{ km}$:

$$\Delta\text{lat} = \frac{r}{111.32}, \qquad \Delta\text{lon} = \frac{r}{111.32 \cdot \cos\!\left(\frac{s + n}{2}\right)}$$

$$\text{bbox}_r = \bigl(w - \Delta\text{lon},\; s - \Delta\text{lat},\; e + \Delta\text{lon},\; n + \Delta\text{lat}\bigr)$$

Exact 1 km MODIS/VIIRS sinusoidal tile pixel counts are computed via `artifact_pipeline.build_global_cities_layer.city_sinu_tile_counts`.

---

## 3. Preregistered Cohorts

### A. `PRIORITY_2_TILES` (Fast Cross-Continental Cohort: 15 Cities, Strictly 2 Tiles `h08v05` + `h17v05`)

Every calibrated city whose `0 km`, `+25 km`, AND `+50 km` footprints stay strictly inside `{"h17v05", "h08v05"}` (7 Morocco cities + 8 California/Southwest US cities):

| City ID | Name | Tile | `0 km` Cells | `+25 km` Cells | `+50 km` Cells | `25 km` Expansion | `50 km` Expansion |
| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: |
| `MA-CASABLANCA` | Casablanca, Morocco | `h17v05` | 1,530 | 8,703 | 21,542 | 5.688x | 14.080x |
| `MA-FES` | Fes, Morocco | `h17v05` | 1,110 | 7,622 | 19,959 | 6.867x | 17.981x |
| `MA-KENITRA` | Kenitra / Maamora Forest, Morocco | `h17v05` | 1,483 | 8,584 | 21,350 | 5.788x | 14.396x |
| `MA-LARACHE` | Larache / Ksar El Kebir, Morocco | `h17v05` | 2,357 | 10,505 | 24,472 | 4.457x | 10.383x |
| `MA-MEKNES` | Meknes / Ifrane Middle Atlas, Morocco | `h17v05` | 4,546 | 14,735 | 30,393 | 3.241x | 6.686x |
| `MA-TANGIER` | Tangier, Morocco | `h17v05` | 898 | 7,057 | 18,891 | 7.859x | 21.037x |
| `MA-TETOUAN` | Tetouan / Chefchaouen Rif, Morocco | `h17v05` | 3,421 | 12,858 | 27,965 | 3.759x | 8.175x |
| `US-FRESNO` | Fresno / Sierra Foothills, CA, USA | `h08v05` | 5,189 | 15,866 | 32,362 | 3.058x | 6.237x |
| `US-LASVEGAS` | Las Vegas, NV, USA | `h08v05` | 2,821 | 11,474 | 25,625 | 4.067x | 9.084x |
| `US-LOSANGELES` | Los Angeles, CA, USA | `h08v05` | 6,442 | 18,013 | 35,403 | 2.796x | 5.496x |
| `US-PHOENIX` | Phoenix, AZ, USA | `h08v05` | 5,765 | 16,878 | 33,813 | 2.928x | 5.865x |
| `US-SACRAMENTO` | Sacramento, CA, USA | `h08v05` | 2,674 | 11,165 | 25,477 | 4.175x | 9.528x |
| `US-SANDIEGO` | San Diego, CA, USA | `h08v05` | 4,353 | 14,411 | 30,292 | 3.311x | 6.959x |
| `US-SANFRANCISCO` | San Francisco Bay Area, CA, USA | `h08v05` | 6,838 | 18,705 | 36,384 | 2.735x | 5.321x |
| `US-TUCSON` | Tucson, AZ, USA | `h08v05` | 2,902 | 11,631 | 26,021 | 4.008x | 8.967x |

- **Median footprint:** `2,902` cells (`0 km`) $\to$ `11,631` cells (`+25 km`) $\to$ `26,021` cells (`+50 km`).
- **Mean expansion:** `4.316x` (`+25 km`), `10.013x` (`+50 km`).

### B. `ALL_42_CALIBRATED` (Full Cohort: 42 Cities, 13 Sinusoidal Tiles)

All 42 V2 calibrated cities across `['h03v06', 'h08v04', 'h08v05', 'h09v04', 'h09v05', 'h09v06', 'h10v04', 'h10v05', 'h10v06', 'h11v04', 'h11v05', 'h12v04', 'h17v05']`.

---

## 4. Guardrails & Parity Gates

1. **Open-years-only extraction:** `[2016, 2017, 2018, 2022, 2023, 2024, 2025]`. Any checkpoint containing a `2020` or `2021` date or legacy `v1` schema is hard-rejected.
2. **`0 km` parity gate:** Before reporting `+25 km` or `+50 km` results, `evaluate_multiscale()` verifies exact month-by-month directional parity of the `0 km` scale keys (`{city_id}__0km`) against `frontend/public/artifacts/global_cities/city_direction_audit_open_v2.json`.
3. **No fabrication:** Satellite observations for `+25 km` and `+50 km` are extracted exclusively from NASA LP DAAC (`MYD14A1.061` + `VNP14A1.002`) via `notebooks/THE_THIRD_EYE_MultiScale_25km_50km_Colab.ipynb`.

---

## 5. Verified Results — Full `ALL_42_CALIBRATED` Cohort (`42` Cities, `13` Tiles, `1,562` Matched City-Months)

Extracted from NASA LP DAAC (`MYD14A1.061` + `VNP14A1.002`) across all `13` sinusoidal tiles for open years `[2016, 2017, 2018, 2022, 2023, 2024, 2025]` (`2019` and sealed `2020–2021` excluded). Checked into `frontend/src/content/multiscaleSpatialAudit.json`, with separate cohort archives preserved in `multiscaleSpatialAudit_priority15.json` (`15` priority cities) and `multiscaleSpatialAudit_expansion27.json` (`27` US extension cities).

- **`0 km` parity gate:** `42/42` cities, `1,571/1,571` scored months, **`0` mismatches** against `city_direction_audit_open_v2.json`.
- **Matched city-month panel:** All three scales (`0 km`, `+25 km`, `+50 km`) are evaluated on the exact identical set of `1,562` calibrated `(city_id, ym)` pairs across all `42` cities (`9` unmatched months dropped at `0 km`, `5` at `+25 km`, `0` at `+50 km`; equal `N = 1,562` across all 6 methods).

| Scale (includes `0 km` box) | Median Cells | Raw MAE | Stage A MAE | Residual AI MAE | Ungated AI Acc (Cov) | AI+Raw Consensus Acc (Cov) | 80% Allowance AI Acc (Cov / Rev) | Consensus + Allowance Acc (Cov / Rev) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `0 km` (City) | 2,861 | 0.018373 | 0.020775 | 0.022565 | 71.59% (`45.97%`) | 77.39% (`40.20%`) | 82.14% (`21.51%` / `21`) | 83.08% (`20.81%` / `19`) |
| `+25 km` Expanded | 11,552 | 0.021578 | 0.020950 | 0.022502 | 74.33% (`52.62%`) | 80.26% (`44.43%`) | **88.38%** (`23.69%` / `21`) | **90.72%** (`22.09%` / `14`) |
| `+50 km` Expanded | 25,823 | 0.020569 | **0.019057** | **0.019314** | 74.22% (`53.39%`) | **81.87%** (`42.38%`) | **89.49%** (`22.54%` / `15`) | **91.90%** (`20.55%` / **`8`**) |

- **Statistically significant directional gains (`+50 km − 0 km`, `2,000`-resample bootstrap):**
  - `AI + Raw Consensus`: `+4.48 pp` (city-cluster 95% CI `[+0.01, +9.58 pp]`, excludes zero).
  - `80% Allowance AI`: `+7.35 pp` (city-cluster 95% CI `[+1.77, +14.23 pp]`; `28`-cluster geometric-overlap 95% CI `[+1.40, +14.44 pp]`, excludes zero).
  - `Consensus + 80% Allowance`: `+8.82 pp` (city-cluster 95% CI `[+3.49, +15.86 pp]`; `28`-cluster geometric-overlap 95% CI `[+3.40, +15.94 pp]`, excludes zero).
  - Residual AI MAE delta (`-0.003251`, city-cluster 95% CI `[-0.008755, +0.002402]`) still straddles zero.
- **Cohort replication & overlap sensitivity:**
  - `Priority 15` (`556` mo): 80% Allow AI `83.64% → 91.38%`; Consensus + Allow `83.81% → 92.92%`.
  - `27-City US Extension` (`1,006` mo, all USA): 80% Allow AI `81.42% → 88.56%`; Consensus + Allow `82.73% → 91.35%` (`15 → 7` rev).
  - `US Extension excl. cross-cohort overlap` (`26` cities, excluding `US-PARADISE`, `968` mo): 80% Allow AI `80.20% → 88.07%`; Consensus + Allow `81.63% → 91.05%` (`15 → 6` rev).
  - `Greedy mutually non-overlapping subset` (`31` cities with zero `+50 km` overlap): Residual AI MAE `0.02243 → 0.01907` (beating Raw `0.02052`); 80% Allow AI `81.33% → 89.49% → 89.88%` (`17 → 10` rev).
- **Adaptive Spatial Resolution (`0 km → +25 km → +50 km → Abstain`, target-free):**
  - `Adaptive Consensus + Allowance` reaches **`85.99%` own-scale accuracy**, **`37.00%` coverage** (`578/1,562`), and **`81` false calls** (`30` reversals)—simultaneously satisfying `>=85%` accuracy, `>=35%` coverage, and `<=90` false calls **for own-scale broader-area conclusions**.
  - **Attribution boundary:** Across the `253` additional wider-area calls (`167` at `+25 km`, `86` at `+50 km`), **`227/253` (`89.7%`)** matched the wider geographical area whereas only **`67/253` (`26.5%`)** agreed with the original `0 km` city interior (`58.3%` overall local-`0 km` accuracy), empirically proving mandatory geographic scope disclosure.

---

## 6. Reproduction Commands

```bash
# Inspect preregistered plan
python -m benchmark.multiscale_spatial_audit --plan --cohort priority
python -m benchmark.multiscale_spatial_audit --plan --cohort all

# Evaluate completed open V2 multi-scale checkpoints from Colab and update frontend artifact
python -m benchmark.multiscale_spatial_audit --evaluate /path/to/_multiscale_checkpoints_v2 --cohort priority --write-frontend
```
