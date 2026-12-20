# Counterfactual Wildfire Evidence Simulator & Minimum-Evidence Tipping-Point Analysis

**Core question:** *When satellites disagree, how much observational evidence is required before a fire-trend conclusion survives?*

This module (`science/methods/counterfactual_evidence.py`, `benchmark/counterfactual_stability.py`) evaluates exact counterfactual interventions strictly on real NASA observation blocks already published in the repository — without fabricating missing archive days, spilling across adjacent calendar months, or modifying any frozen model.

## Strict Three-State Observation Taxonomy & Exact In-Month Partitioning

Every open calendar month (`2022–2025`, all 96 California and British Columbia months) is partitioned strictly inside its calendar boundaries into:
- **Strictly interior ISO weeks** (`start_date >= month_start` and `end_date <= month_end`, 3–4 exact 7-day real NASA weeks), plus
- **One exact in-month boundary remainder block** (`D_rem = D_month - sum(D_interior)`, `O_rem = O_month - sum(O_interior)`, `days_rem = days_in_month - 7 * W_interior`).

At `0` hidden blocks, every single one of the 72 complete open months has `0` unavailable blocks, exact calendar-day totals, and identical 6-decimal Residual AI verdict parity against `sensor_switch_benchmark.json`. Every block is explicitly labeled:

1. **Recorded:** Present in NASA `VNP14A1.002` with complete daily files and $\ge 99\%$ processed footprint coverage.
2. **Partially recorded:** Present for `1` to `days_in_period - 1` UTC days (e.g., three partial weeks in California July 2024 totaling `10` observed days alongside `10` days in complete blocks = `20/31` observed VIIRS days). Observed counts enter the partial readout while missing days remain locked and never fabricated.
3. **Intentionally hidden:** A recorded or partial block removed by an interactive counterfactual outage intervention.
4. **Genuinely unavailable:** `0` daily files or `0` usable land cell-days in the NASA archive. Locked and never fabricated or recovered.

## 1. Exact Minimum-Evidence Tipping Point ($k^*$ Blocks & $d^*$ Days) Across All 38 Issued Open Claims (`2022–2025`)

Evaluating all $2^B - 1$ non-empty subsets of recorded in-month blocks across all 38 AI-issued open months, reporting both the smallest block count ($k^*$) and the exact minimum number of calendar days removed ($d^*$, accounting for heterogeneous interior-week vs. boundary-remainder durations):

| Stability tier across 38 AI-issued open months | Count | Examples |
|---|---:|---|
| Fragile to 1 lost in-month block ($k^* = 1$) | **10 / 38** | `GAUL-826:2022-09` (BC Sep 2022, 1-blk stability `50.0%`, min-days bound `1`); `GAUL-3218:2025-09` (`80.0%`, bound `2`) |
| Collapses at 2 lost blocks ($k^* = 2$) | **2 / 38** | — |
| Collapses at $\ge 3$ lost blocks ($k^* \ge 3$) | **5 / 38** | — |
| Survives every non-empty in-month subset | **21 / 38** | `GAUL-826:2023-09` (BC Sep 2023, min-days bound `25`); `GAUL-3218:2024-08` (CA Aug 2024, min-days bound `21`) |

- **Mean 1-block drop stability:** `91.3%` · **Mean 2-block drop stability:** `87.2%` · **Median analytical min-days bound:** `5` days.

## 2. Leakage-Free Multi-Budget Acquisition (`0 / 3 / 6 / 9` Days)

Across the 5 real NASA 3-day-block outage replays (`GAUL-3218:2025-06` and `GAUL-3218:2025-09`), all pre-retrieval selectors (`random_exact`, `earliest_available`, `highest_neighbor_activity`, `pre_reveal_expected_sigma`, and `uncertainty_aware_spread`) use strictly visible observations and are verified invariant to arbitrary hidden-block perturbations (`tests/test_counterfactual_stability.py`). The post-reveal `oracle_post_reveal_min_sigma` column is explicitly isolated as an unachievable upper bound.

| Budget (recovered days) | Random (exact) MAE | Earliest / Neighbor MAE | Pre-reveal E[$\sigma$] MAE | Uncertainty-spread MAE | Oracle min-$\sigma$ (post-reveal bound) |
|---:|---:|---:|---:|---:|---:|
| 0 days (21 visible) | `0.033564` (`2.0/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) |
| 3 days (1 block) | `0.025956` (`3.67/5`) | `0.025068` (`3/5`) | `0.024772` (`4/5`) | **`0.024407` (`5/5`)** | `0.024407` (`5/5`) |
| 6 days (2 blocks) | `0.020195` (`3.0/5`) | `0.020344` (`3/5`) | `0.019798` (`3/5`) | `0.019730` (`3/5`) | `0.019238` (`3/5`) |
| 9 days (complete month) | `0.015606` (`3.0/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) |

At 3 recovered days, pre-retrieval `uncertainty_aware_spread` (`5/5`, MAE `0.024407`) matches the post-reveal oracle bound without accessing any hidden observation. Restoring all 9 days reduces MAE monotonically (`0.033564` → `0.015606`) while returning `GAUL-3218:2025-06` to its true complete-month abstention (`-0.019635` inside `±0.021951`).

## Reproduce

```bash
python benchmark/counterfactual_stability.py
python -m pytest -q tests/test_counterfactual_stability.py
```
