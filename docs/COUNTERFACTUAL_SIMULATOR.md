# Counterfactual Wildfire Evidence Simulator & Minimum-Evidence Tipping-Point Analysis

**Core question:** *When satellites disagree, how much observational evidence is required before a fire-trend conclusion survives?*

This module (`science/methods/counterfactual_evidence.py`, `benchmark/counterfactual_stability.py`) evaluates exact counterfactual interventions strictly on real NASA observation blocks already published in the repository — without fabricating missing archive days or modifying any frozen model.

## Strict Three-State Observation Taxonomy

Every sub-period observation block is labeled explicitly as one of:

1. **Recorded:** Present in NASA `VNP14A1.002` with complete daily files and $\ge 99\%$ processed footprint coverage.
2. **Intentionally hidden:** A recorded block removed by an interactive counterfactual outage intervention.
3. **Genuinely unavailable:** Missing or partial in the NASA archive (e.g., 3 of 5 overlapping ISO weeks in California July 2024). Genuinely unavailable blocks can never be fabricated or "recovered" by an optimizer.

## 1. Exact Minimum-Evidence Tipping Point ($k^*$) Across All 38 Issued Open Claims (`2022–2025`)

Using the real overlapping NASA ISO weeks (`4`–`5` weeks/month) from the published California and British Columbia calendars (`calendar.*.json`), we evaluate all $2^W - 1$ non-empty subsets of recorded weeks for every one of the 96 open `2022–2025` months:

- **$k^*$ (`k_star_weeks`)**: smallest number of recorded weeks whose removal collapses (`insufficient_evidence`) or reverses the full-month Residual AI verdict.
- **1-week / 2-week drop stability**: percentage of all $\binom{W}{1}$ and $\binom{W}{2}$ week-drop scenarios that preserve the verdict.
- **Analytical minimum-days bound**: smallest number of daily observations (under historical `2016–2018` 95th-percentile weekly rate bounds) needed to erase the margin slack $|\Delta_{\text{AI}}| - (\tau + \sigma)$.

| Stability tier across 38 AI-issued open months | Count | Examples |
|---|---:|---|
| Fragile to 1 lost week ($k^* = 1$) | **8 / 38** | `GAUL-826:2022-09` (BC Sep 2022, 1-wk stability `60.0%`, min-days bound `1`) |
| Collapses at 2 lost weeks ($k^* = 2$) | **8 / 38** | `GAUL-3218:2025-09` (CA Sep 2025, 1-wk stability `100.0%`, min-days bound `2`) |
| Collapses at $\ge 3$ lost weeks ($k^* \ge 3$) | **9 / 38** | `GAUL-826:2023-09` (BC Sep 2023, $k^* = 4$, min-days bound `25`) |
| Survives every non-empty week subset | **13 / 38** | `GAUL-3218:2024-08` (CA Aug 2024, `100.0%` stability, min-days bound `21`) |

- **Mean 1-week drop stability:** `91.1%` · **Mean 2-week drop stability:** `86.4%` · **Median analytical min-days bound:** `5` days.

## 2. Real 3-Day-Block Outage Simulator & Multi-Budget Acquisition (`0 / 3 / 6 / 9` Days)

Across the 5 real NASA 3-day-block outage replays (`GAUL-3218:2025-06` and `GAUL-3218:2025-09` from `benchmark/equal_budget_repair_results.json`), we evaluate all $2^3 = 8$ real subsets and compare five acquisition rules under equal recovery budgets:

| Budget (recovered days) | Random (exact) MAE | Earliest MAE | Highest-neighbor MAE | Max-$\sigma$-reduction MAE | Uncertainty-spread MAE |
|---:|---:|---:|---:|---:|---:|
| 0 days (21 visible) | `0.033564` (`2.0/5` dir) | `0.033564` (`2/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) |
| 3 days (1 block) | `0.025956` (`3.67/5`) | `0.025068` (`3/5`) | `0.025068` (`3/5`) | **`0.024407` (`5/5`)** | **`0.024407` (`5/5`)** |
| 6 days (2 blocks) | `0.020195` (`3.0/5`) | `0.020344` (`3/5`) | `0.020344` (`3/5`) | **`0.019238` (`3/5`)** | `0.019730` (`3/5`) |
| 9 days (complete month) | `0.015606` (`3.0/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) |

Notice why recovering 6–9 days lowers MAE monotonically (`0.033564` → `0.015606`) while directional count returns to `3/5`: on `GAUL-3218:2025-06`, the complete 30-day Residual AI estimate (`-0.019635`) properly withholds inside `±0.021951`, whereas partial 21–24 day calendars temporarily crossed `-0.02188` only because higher-fire days remained hidden. This confirms why the production completeness gate withholds partial calendars.

## Reproduce

```bash
python benchmark/counterfactual_stability.py
python -m pytest -q tests/test_counterfactual_stability.py
```
