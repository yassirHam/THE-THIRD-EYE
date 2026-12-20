# Counterfactual Wildfire Evidence Simulator & Minimum-Evidence Tipping-Point Analysis

**Core question:** *When satellites disagree, how much observational evidence is required before a fire-trend conclusion survives?*

This module (`science/methods/counterfactual_evidence.py`, `benchmark/counterfactual_stability.py`) evaluates exact counterfactual interventions strictly on real NASA observation blocks already published in the repository — without fabricating missing archive days, spilling across adjacent calendar months, or modifying any frozen model.

## Observation states & Exact In-Month Partitioning

Every open calendar month (`2022–2025`, all 96 California and British Columbia months) is partitioned strictly inside its calendar boundaries into:
- **Strictly interior ISO weeks** (`start_date >= month_start` and `end_date <= month_end`, 3–4 exact 7-day real NASA weeks), plus
- **One exact in-month boundary remainder block** (`D_rem = D_month - sum(D_interior)`, `O_rem = O_month - sum(O_interior)`, `days_rem = days_in_month - 7 * W_interior`).

At `0` hidden blocks, every single one of the 72 complete open months has `0` unavailable blocks, exact calendar-day totals, and the same Residual AI label against `sensor_switch_benchmark.json`. Every block is explicitly labeled:

1. **Recorded:** Present in NASA `VNP14A1.002` with complete daily files and $\ge 99\%$ processed footprint coverage.
2. **Partially recorded:** Present for `1` to `days_in_period - 1` UTC days (e.g., three partial weeks in California July 2024 totaling `10` observed days alongside `10` days in complete blocks = `20/31` observed VIIRS days). Observed counts enter the partial readout while missing days remain locked and never fabricated.
3. **Intentionally hidden:** A recorded or partial block removed by an interactive counterfactual outage intervention.
4. **Genuinely unavailable:** `0` daily files or `0` usable land cell-days in the NASA archive. Locked and never fabricated or recovered.

## 1. Exact Minimum-Evidence Tipping Point ($k^*$ Blocks & $d^*$ Days) Across All 38 Issued Open Claims (`2022–2025`)

Evaluating all $2^B - 1$ non-empty subsets of recorded in-month blocks across all 38 AI-issued open months, reporting both the smallest block count ($k^*$) and the exact minimum number of calendar days removed ($d^*$, accounting for heterogeneous interior-week vs. boundary-remainder durations):

| Stability tier across 38 AI-issued open months | Count | Examples |
|---|---:|---|
| Changes after one block | 10 / 38 | British Columbia, September 2025, week 36 |
| Requires two blocks | 2 / 38 | California, March 2022 |
| Requires three or more blocks | 5 / 38 | British Columbia, May 2023 |
| Survives every nonempty retained subset | 21 / 38 | British Columbia, September 2023 |

The mean proportion retaining the original label was 91.3% after one block
and 87.2% after two. Among the 17 claims that changed, the median minimum
was seven days. For British Columbia in September 2025, removing
`2025-W36` alone changes the verdict. The earlier 15-day heuristic was
incorrect and has been removed.

We minimize the number of blocks and the number of days separately.
The latter is exact for this partition only. It says nothing about the
smallest arbitrary set of individual dates. The boundary block can group
noncontiguous dates at the two ends of the month. Ties use the
lexicographically first sorted list of dropped block IDs.
`d_star_block_ids` is empty when there is no destabilizing subset or
when the published system issued no directional claim.

## 2. Retrieval examples from two California months

Five constructed outages use recorded observations from California in
June 2025 (two replays) and September 2025 (three). Each replay hides
three three-day blocks. The examples reuse observations, so their scores
cannot estimate general retrieval performance. The visible-data selectors
are checked by perturbing hidden counts. For hindsight comparison only,
we enumerate every subset of the required size at each budget and minimize
the full-precision estimated error scale, breaking ties by mask string.
This method sees recovered observations. Its objective differs from
minimizing absolute error or maximizing directional agreement.
The pre-reveal selector uses neighbor scores rounded to six decimals and ranks
expected error scales rounded to six decimals. Each cell reports mean absolute
rate error against Aqua, followed by the number of matching directions out of
five replays. Random values are exact averages over possible block combinations.

| Budget (recovered days) | Random (exact) MAE | Earliest blocks MAE | Pre-reveal E[$\sigma$] MAE | Uncertainty-spread MAE | Minimum sigma in hindsight |
|---:|---:|---:|---:|---:|---:|
| 0 days (21 visible) | `0.033564` (`2.0/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) | `0.033564` (`2/5`) |
| 3 days (1 block) | `0.025956` (`3.67/5`) | `0.025068` (`3/5`) | `0.024772` (`4/5`) | **`0.024407` (`5/5`)** | `0.024407` (`5/5`) |
| 6 days (2 blocks) | `0.020195` (`3.0/5`) | `0.020344` (`3/5`) | `0.019798` (`3/5`) | `0.019730` (`3/5`) | `0.019238` (`3/5`) |
| 9 days (complete month) | `0.015606` (`3.0/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) | `0.015606` (`3/5`) |

After three days, the spread selector and hindsight comparator agreed
with Aqua in all five replays. Restoring all nine days reduced mean error
but restored the complete-month abstention in June. The exhaustive
comparator replaces the earlier ranking of individual blocks. All pooled
scores in this table remain unchanged for these five examples.

## Reproduce

```bash
python benchmark/counterfactual_stability.py
python -m pytest -q tests/test_counterfactual_stability.py
```
