# Dimensionless Decision-Cost Sensitivity Analysis

**Scope:** Exact analytical sensitivity of reporting loss across dimensionless relative error weights $\lambda = \text{cost}(\text{false or unsupported directional claim}) / \text{cost}(\text{withheld or missed decisive Aqua change})$ (`benchmark/decision_cost_sensitivity.py`, `frontend/src/content/decisionCostSensitivity.json`). No monetary or invented societal weights are assigned.

$$L(m; \lambda) = \lambda \cdot \left(\text{reversals} + \text{unsupported claims}\right) + 1 \cdot \left(\text{missed changes} + \text{withheld decisive trends}\right)$$

## Open Benchmark (`72` Paired-Eligible Months, `2022–2025`)

| Method | False / Unsupported | Withheld / Missed Aqua Changes | $L(\lambda=1)$ | $L(\lambda=2)$ | $L(\lambda=5)$ | $L(\lambda=10)$ | Crossover $\lambda^*$ for Residual AI + gate |
|---|---:|---:|---:|---:|---:|---:|---:|
| Raw VIIRS (A) | 3 | 5 | 8.0 | 11.0 | 20.0 | 35.0 | **1.67** |
| Single-factor $a_H$ (B) | 3 | 5 | 8.0 | 11.0 | 20.0 | 35.0 | **1.67** |
| Seasonal ratio | 2 | 6 | 8.0 | 10.0 | 16.0 | 26.0 | **2.00** |
| $a_H$ + OOF gate (ablation) | 0 | 12 | 12.0 | 12.0 | 12.0 | 12.0 | — (higher loss at all $\lambda$) |
| **Residual AI + OOF gate (E)** | **0** | **10** | 10.0 | **10.0** | **10.0** | **10.0** | — |

## Frozen Sealed Holdout (`46` Paired-Eligible Months, `2020–2021`)

| Method | False / Unsupported | Withheld / Missed Aqua Changes | $L(\lambda=1)$ | $L(\lambda=2)$ | $L(\lambda=5)$ | $L(\lambda=10)$ | Crossover $\lambda^*$ for Residual AI + gate |
|---|---:|---:|---:|---:|---:|---:|---:|
| Raw VIIRS (A) | 1 | 4 | 5.0 | 6.0 | 9.0 | 14.0 | **2.00** |
| Single-factor $a_H$ (B) | 4 | 1 | 5.0 | 9.0 | 21.0 | 41.0 | **1.25** |
| Stage A finite audit (D) | 4 | 1 | 5.0 | 9.0 | 21.0 | 41.0 | **1.25** |
| **$a_H$ + OOF gate (ablation)** | **0** | **5** | **5.0** | **5.0** | **5.0** | **5.0** | — (wins by 1 case at all $\lambda$) |
| Residual AI + OOF gate (E) | 0 | 6 | 6.0 | 6.0 | 6.0 | 6.0 | — |

## Practical Reporting Regimes

At $\lambda = 1$, raw VIIRS and single-factor calibration tie for lowest loss on both splits. The seasonal method shares the open tie. The finite audit and gated calibration share the sealed tie.

At $\lambda = 2$, gated Residual AI ties seasonal calibration on the open benchmark ($L = 10$). On the sealed holdout, gated single-factor calibration wins ($L = 5$), while gated Residual AI ties raw VIIRS ($L = 6$).

For $\lambda > 2$, gated Residual AI has the lowest open loss, and gated single-factor calibration has the lowest sealed loss. The latter withheld one fewer decisive Aqua change. The 10.3% reduction in sealed rate MAE measures a separate outcome against single-factor calibration. Agreement with Aqua alone cannot establish what happened on the ground.

## Reproduce

```bash
python benchmark/decision_cost_sensitivity.py --write-frontend
python -m pytest -q tests/test_decision_cost_sensitivity.py
```
