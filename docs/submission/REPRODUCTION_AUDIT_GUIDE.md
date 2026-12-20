# Independent Reproduction Audit Guide (THE THIRD EYE)

Start with a clean checkout of the release commit supplied by the team. The public files support recomputing the open scores and risk–coverage curves, checking the July 2024 arithmetic and inspecting the published holdout summaries. They do not support independent extraction of the daily satellite observations or verification of the offline holdout inputs.

---

## Step 1 — Clean Checkout & Environment (2 min)
```bash
git clone https://github.com/yassirHam/THE-THIRD-EYE.git
cd THE-THIRD-EYE
git checkout ieee/submission
git rev-parse HEAD
python --version  # use Python 3.11 in a fresh environment
python -m pip install -r requirements.txt
python -m pip check
```
Compare the full commit ID with the one supplied for review. If the branch has moved, check out the supplied commit in this clean clone with `git switch --detach <commit-id>` and confirm the ID before recording results.

## Step 2 — Reproduce the 72-Month Public Open Benchmark (2 min)
```bash
python benchmark/run_benchmark.py --check
```
Expected verified metrics on `benchmark/reproduced_eval_summary.json`:
- `baseline_a_raw_handover`: MAE `0.02450`, `5` missed changes, `3` unsupported claims
- `baseline_b_point_a_h`: MAE `0.00952`, `1` opposite reversal, `5` missed, `2` unsupported
- `baseline_e_residual_ai`: MAE `0.00909`, `0` reversals, `0` missed, `0` unsupported (`38/48` decisive answered, `10` decisive withheld)

## Step 3 — Reproduce the Risk–Coverage Frontier (1 min)
```bash
python benchmark/run_risk_coverage.py --check
```
Expected verified metrics on `benchmark/risk_coverage_results.json`:
- Zero-error maximum directional claims (72 open paired-eligible months): Seasonal competitor `42`, Margin-gated raw handover `42`, Residual AI `41`, `a_H` ablation `40` (under the identical OOF error gate)
- AURC (10–44 claims): Seasonal competitor `0.001352`, Raw handover `0.001018`, Residual AI `0.002737`, `a_H` ablation `0.003454` (Residual AI earns its complexity via `-10.3%` lower continuous rate MAE on the sealed `2020–2021` holdout, `0.01910` vs `0.02128`)

## Step 4 — Locate the California July 2024 `59.3%` Matched-Date Calculation (2 min)
```bash
python -c "import json; d=json.load(open('frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json', encoding='utf-8')); c=next(x for x in d['cases'] if x['case_id']=='GAUL-3218:2024-07'); print(json.dumps(c['matched_date_diagnostic'], indent=2))"
```
Confirm:
- `aqua_days_present`: `31`, `viirs_days_present`: `20`, `shared_dates_count`: `20`
- `view_1_available_days.aqua_rate`: `0.3022`, `view_2_matched_dates_fixed_aqua.aqua_matched_rate`: `0.2093`
- `view_2_matched_dates_fixed_aqua.share_of_total_gap_percent`: `59.3`

Recalculate the signed share from the published rates with `100 * (0.209272 - 0.302183) / (0.145546 - 0.302183)`. Rounding to one decimal gives 59.3%. This checks the arithmetic for this choice of reference and dates. It cannot establish the causes of the missing days.

## Step 5 — Run Unit Tests and Inspect the Holdout Citation (3 min)
```bash
python -m pytest tests/test_ieee_summary.py eval/test_eval_harness.py tests/test_risk_coverage_and_equal_budget.py tests/test_aggregate_pilot_results.py -v
```
Step 3 recomputes the improvement from published summary MAEs and compares all three copies of the report. Inspect the source records below.
- `eval/sealed_2020_2021/sealed_manifest.json` (`n_cases_scored: 46`, `cases_sha256: 775d4f32682ece33...`, `daily_parquet_sha256: e1847dedac7af3ef...`)
- `eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json` (`baseline_e_residual_ai` all-46 MAE `0.01910` vs. `0.02128` for `a_H` and ablation = `-10.3%`; `25/31` vs `26/31` decisive correct, `0` unsupported for both)

Optional one-command verification package (checks open benchmark, risk–coverage, counterfactual stability, fragility validation, decision-cost sensitivity, regime comparison, core unit tests, and SHA-256 fingerprints, and writes `reproduction_report.json` + `.md`):

```bash
python scripts/verify_reproduction.py --out-dir ./repro-report --reviewer "<your-name>"
```

Check the September 2025 British Columbia case with Residual AI. Removing September 1–7 makes the experimental increase inconclusive. Restoring it recovers the increase. The minimum is seven days among the available whole blocks. It says nothing about smaller arbitrary sets of dates. The recovery command checks the selected public examples. The optional `--daily-parquet <PATH>` mode checks all 216 trials using the open daily archive without replacing any published results.

---

## Independent Verifier Log (Complete only after independent review)

| Field | Recorded Value |
|---|---|
| External verifier name & affiliation |  |
| Date & OS / Python version |  |
| Git commit checked out |  |
| Step 2 (`run_benchmark.py`) matched? | _[Yes / No + notes]_ |
| Step 3 (`run_risk_coverage.py`) matched? | _[Yes / No + notes]_ |
| Step 4 (CA Jul 2024 `59.3%`) located? | _[Yes / No + notes]_ |
| Step 5 (Tests + summary inspection) passed? | _[Yes / No + notes]_ |
| Anything that could not be reproduced | _[State honestly]_ |
