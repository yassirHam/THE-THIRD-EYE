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

## 5. Reproduction Commands

```bash
# Inspect preregistered plan
python -m benchmark.multiscale_spatial_audit --plan --cohort priority
python -m benchmark.multiscale_spatial_audit --plan --cohort all

# Evaluate completed open V2 multi-scale checkpoints from Colab
python -m benchmark.multiscale_spatial_audit --evaluate /path/to/_multiscale_checkpoints_v2 --cohort priority
```
