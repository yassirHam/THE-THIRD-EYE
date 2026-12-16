# Tie-breaking in the archive-recovery benchmark

The highest-activity baseline scores each hidden three-day block using the pooled VIIRS rate of the nearest two visible days on either side. All three candidates in each continuous nine-day gap share the same visible neighbors. They therefore receive exactly the same score and the frozen baseline always picks the earliest block. This applies to **144 of 216 pooled trials** and **64 of 96 trials in 2024–2025**. The first two candidates in the split-gap mask also share neighbors. Whether those two are the highest-scoring candidates depends on the individual month.

| Public replay | Tied candidates at the highest score | Correct directional result with earliest block | Probability of a correct result with uniform choice among ties |
| --- | ---: | --- | ---: |
| California June 2025, mid-month gap | 3 | Withheld | 1/3 |
| California June 2025, split gap | 2 | Withheld | 0 |
| California September 2025, all three gaps | 3, 3, 2 | Correct decrease in each | 1 in each |

In the June mid-month replay, June 16–18 is the only candidate that preserves the original correct decrease. The current baseline selects June 10–12 and withholds it. In September, every candidate recovers the correct decrease under all three masks, even though the absolute rate errors differ. These five replays were selected to illustrate recoveries and losses. They cannot estimate how a different tie-break would affect the full benchmark. The replay scores are rounded, so the diagnostic confirms ties through shared neighbor dates. A matching rounded score in a separate neighbor group leaves the set of maximum-score blocks unresolved.

The uncertainty-spread score combines the frozen learned rate estimate, the range of calibration scenarios, and variation in visible neighbor rates. Given a contiguous gap, the candidate blocks share neighbor data, so any differences in this score arise from evaluating the learned estimate at different calendar positions. The simulation applies the same decision margin and uncertainty allowance to all selectors after revealing one block. Six days remain missing, so the full comparison in the application would still withhold a publication verdict under its complete-daily-coverage rule.

For a follow-up benchmark, freeze the selectors and the tie policy before choosing a separate evaluation cohort. Retain the earliest-block result and add a sensitivity result that averages the outcome over all blocks tied at the full-precision maximum in each trial. This gives the exact expected result of a uniform tie-break without repeated random draws. Report changes in correct and unsupported directional decisions and mean absolute rate error by mask as well as in aggregate.

Run the diagnostic from the repository root. It uses the bundled replay data and does not require the daily archive.

```bash
python benchmark/repair_tie_diagnostics.py
python -m pytest tests/test_repair_tie_diagnostics.py -q
```

## Checking the public examples

Run `python benchmark/repair_sensitivity.py` without arguments to verify each of the five visible-day predictions and all 15 possible three-day recoveries. The visible and hidden VIIRS counts must reconstruct each complete month. The script then checks the estimated rates, absolute errors and directions against the public replay data. One of three choices agrees with Aqua in each June example, and all three agree in each September example. These checks verify the outcomes. Reproducing the original block scores also requires daily observations.

## Full daily replay

The optional command below requires the original daily counts. It reads the 2022 to 2025 date range and only the date, region and VIIRS count columns. Every eligible month must have exactly one row per calendar date and reproduce the public monthly totals. Missing months and duplicate dates stop the analysis.

```bash
python benchmark/repair_sensitivity.py --daily-parquet PATH_TO_DAILY_COUNTS
```

The replay fixes each selector’s choices from visible observations before scoring any recovered data. It evaluates all three possible recoveries, averages over exact tied maxima for each selector and over all three blocks for a uniform random comparison. Fractional totals represent expectations. The archived random baseline used 25 seeds and can differ from this exact average. The script checks the original earliest-choice totals, net gains and mean errors against the frozen pooled results before printing comparisons by mask and overall. It writes no replacement artifacts. This is a sensitivity analysis on previously examined months.
