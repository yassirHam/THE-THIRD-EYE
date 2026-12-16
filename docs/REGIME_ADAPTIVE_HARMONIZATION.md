# Zero-Preserving & Regime-Adaptive Sensor Harmonization (43 Geographies)

**Experimental, strictly training-only diagnostic (`2022–2025` open data).** All frozen production models (`benchmark/residual_model.json`, `benchmark/factor_registry.json`) and published benchmark verdicts remain unchanged.

## Why sparse city boxes degraded under always-on Residual AI

Across the 41 locally calibrated city boxes (`34` US + `7` Morocco, `1,377` eligible box-months), **884 of 1,377 eligible box-months (64.2%) had zero VIIRS detections (`r_viirs == 0.0`)**.

In an unconstrained additive residual model ($\hat{R}_{\text{AI}} = a_H R_{\text{VIIRS}} + \beta_0 + \text{harmonics} + \beta_u (u - \bar{u})$), non-zero intercept and seasonal harmonic terms predict positive fire rates on completely fire-free months (for example, `MA-CASABLANCA` in `2022-02`: `r_aqua = 0.0`, `r_viirs = 0.0`, `r_stage_a = 0.0`, yet `r_ai = 0.00224`).

Enforcing a single physical boundary constraint — **when VIIRS detects zero fires on a complete month (`r_viirs == 0.0`), predict `0.0`** — requires zero retraining and zero test-label access:

- Improves Residual AI MAE in **37 of 41 calibrated cities** (`3` unchanged, only `1` worse).
- Raises the count of calibrated cities where Residual AI beats Raw VIIRS from **8 to 14**.
- Lowers the 41-city mean MAE of Residual AI from **`0.023017`** to **`0.021645`**.

## Training-only `2016–2018` fold-stability regime gate

The earlier [adaptive replay](ADAPTIVE_REPLAY.md) only tested California and British Columbia (2 fire-dense regions where Residual AI already wins). To evaluate regime selection where sparse vs. dense heterogeneity actually exists, we test a pre-specified, zero-leakage selection rule across **all 43 locally calibrated geographies (`2` regions + `41` city boxes; `1,449` eligible geography-months)**:

> Apply **Zero-Preserving Residual AI** only when the `2016–2018` leave-one-year-out single-factor ratio satisfies $a_H \ge 1.0$ (physically aligned Aqua > VIIRS scale) **and** relative fold spread $(\max a_H^{\text{fold}} - \min a_H^{\text{fold}}) / a_H \le 0.10$; otherwise keep **Raw VIIRS**.

No `2022–2025` observations enter the gate.

### Pooled MAE across all 43 calibrated geographies (`1,449` eligible geography-months)

| Method | Equal-geography MAE (n = 43) | Month-weighted MAE (n = 1,449) |
|---|---:|---:|
| Raw VIIRS | 0.018638 | 0.018674 |
| Single-factor `a_H` | 0.020628 | 0.020634 |
| Residual AI (frozen, always on) | 0.022372 | 0.022363 |
| Zero-Preserving Residual AI (always on) | 0.021064 | 0.021065 |
| **Regime-Adaptive (`spread ≤ 0.10`, 6 AI / 37 Raw)** | **0.018335** | **0.018328** |
| **Regime-Adaptive (`spread ≤ 0.05`, 3 AI / 40 Raw)** | **0.018244** | **0.018236** |

## Honest failure cases & limitations

- **Selected geographies at `spread ≤ 0.10` (`6` of `43`):** California (`spread = 0.0048`), British Columbia (`0.0124`), Detroit (`0.0283`), Sacramento (`0.0533`), Fresno (`0.0574`), and Boulder (`0.0929`).
- **Disclosed negative cases:** Even with low `2016–2018` fold spread, small urban boxes can still underperform Raw VIIRS out of sample — notably `US-DETROIT` (`0.05345` Zero-Preserving AI vs `0.03903` Raw VIIRS) and slight margins in `US-SACRAMENTO`, `US-FRESNO`, and `US-BOULDER`. All 7 Moroccan boxes had fold spreads above `0.10` (or $a_H < 1.0$) and were routed to Raw VIIRS, avoiding the calibration degradation observed in `MA-KENITRA` and `MA-LARACHE` while forfeiting the localized gain in `MA-TETOUAN`.
- **Retrospective scope:** The 43 geographies were previously examined during open evaluation. Confirming prospective gains requires a new unseen cohort under independent custody ([UNSEEN_EVALUATION_PROTOCOL.md](UNSEEN_EVALUATION_PROTOCOL.md)).

## Reproduce

```bash
python benchmark/regime_adaptive_harmonizer.py
python -m pytest -q tests/test_regime_adaptive_harmonizer.py
```
