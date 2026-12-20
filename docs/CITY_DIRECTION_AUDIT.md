# Exploratory City-Box Direction Audit

[`benchmark/city_direction_audit.py`](../benchmark/city_direction_audit.py) evaluates retrospective rate and trend-direction agreement across the 62 NASA LP DAAC city boxes (`21` Morocco, `41` USA) without mutating any published website artifacts.

## Current published summary baseline (no checkpoints required)

Running without `--ckpt-dir` audits the published [`global_cities_summary.json`](../frontend/public/artifacts/global_cities/global_cities_summary.json) directly:

```bash
python -m benchmark.city_direction_audit
```

Verified summary facts:
- **Inventory:** `62` city boxes (`41` `calibrated_local`, `21` `raw_only`).
- **2022–2025 coverage:** `2,071` paired eligible box-months (`1,377` across calibrated boxes, `694` across raw-only boxes) and `905` withheld box-months.
- **Equal-box 2022–2025 rate MAE across the 41 calibrated boxes:** `raw_handover = 0.018335`, `residual_ai = 0.023017`.
- **Direction status from summary alone:** `n_direction_scored = 0` (`published_summary_lacks_local_monthly_aqua_baselines`), because the published summary omits daily `2016–2018` Aqua counts needed to reconstruct exact pooled monthly baselines.

## Checkpoint-backed exploratory direction audit

Once Drive tile checkpoints have been stripped of sealed `2020–2021` keys via [`benchmark/city_checkpoint_prep.py`](../benchmark/city_checkpoint_prep.py) (`export-open`), run:

```bash
python -m benchmark.city_direction_audit --ckpt-dir /path/to/_open_tile_checkpoints
```

### Exact scoring rules

1. **Strict tile completeness & schema checks:** A city is scored only if 100% of its overlapping 1 km sinusoidal tiles are present in `--ckpt-dir`, all date keys are canonical open dates (`2016–2019, 2022–2025`), and every daily record obeys `0 <= D <= O <= tile_nfp`. Legacy `v1` checkpoints automatically withhold ambiguous early-January MYD14A1 overlap dates (`Jan 1–2`, plus `Jan 3` after non-leap years).
2. **Pooled 2016–2018 monthly Aqua baseline:** For each calendar month `m` in `1..12`, a city has a valid baseline only when all three training years (`2016, 2017, 2018`) have complete daily Aqua coverage across all contributing tiles and positive usable-land observations (`O > 0`). Baseline rate is pooled as `1000 * sum(D) / sum(O)`.
3. **Practical margin & rounding-ambiguity guard:** Using `tau = 0.01` detections per 1,000 usable land cell-days, any month where `| |rate - baseline| - tau | <= 0.000005` (half a unit at the builder's 5-decimal export precision) is excluded as `rounding_ambiguous` across **all** methods simultaneously so comparisons stay strictly matched.
4. **Separated error accounting:** For every scored month, metrics report:
   - `issued`, `correct_issued`, `accuracy_issued`
   - `false_issued` split explicitly into `opposite_reversals` (`pred == -ref`) and `unsupported_directional_claims` (`pred != 0, ref == 0`)
   - `within_margin` (`pred == 0`) and `missed_changes` (`pred == 0, ref != 0`)
   - `reference_changes` (`ref != 0`) and `three_class_accuracy`
5. **No invented uncertainty gate:** `summary.uncertainty_gate` is explicitly set to `"unavailable_no_validated_city_direction_gate"` and `uncertainty_withheld` is `null`. City boxes do not have a validated city-level out-of-fold directional uncertainty gate; exploratory direction metrics are never equated to the California and British Columbia uncertainty-gated regional benchmark.

## Interpretation limits

- All 62 city boxes are retrospective (`2022–2025`), vary widely in footprint area and fire activity, and share temporal/spatial correlation.
- Low-activity boxes (e.g., boxes with zero Aqua detections across all eligible evaluation months) can exhibit low rate MAE without demonstrating skill at detecting real wildfire increases; always read `reference_changes` and `excluded_months` alongside `accuracy_issued`.
- Research Lab status badges (`Locally evaluated` vs `Limited evaluation evidence` vs `Calibration unavailable`) remain governed by [`frontend/src/lab/locationEvidence.ts`](../frontend/src/lab/locationEvidence.ts) and are not changed automatically by this audit.

## Recorded `v2` 62-city audit results (20 December 2026)

Executing [`notebooks/THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb`](../notebooks/THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb) across all `17/17` Google Drive sinusoidal tiles (`0` missing tiles; sealed `2020–2021` keys stripped prior to scoring) produced:

- **Coverage & calibration recovery (`v1` → `v2` January deduplication):** Paired eligible box-months rose from `2,071` to **`2,298`** (`+227`), withheld box-months fell from `905` to `678`, and `US-NEWORLEANS` became newly calibrated (`41 → 42` calibrated boxes, `21 → 20` raw-only).
- **Exact failure causes of the original `21` `raw_only` boxes:** `2` had zero detections in both sensors, `6` had single-sensor detections only, and `13` failed `loyo_fold_zero_detection` (`US-NEWORLEANS` recovered on `v2`).
- **Matched exploratory `v2` direction audit (`1,571` box-months across `42` calibrated boxes, ungated):**
  - `raw_handover`: `556/745` correct (`74.6%` issued, `79.2%` 3-class, `62` opposite reversals, `127` unsupported, `137` missed; equal-box MAE `0.018316`).
  - `stage_a_point`: `559/765` correct (`73.1%` issued, `78.8%` 3-class, `69` opposite reversals, `137` unsupported, `127` missed; equal-box MAE `0.020763`).
  - `residual_ai` (ungated): `517/722` correct (`71.6%` issued, `75.9%` 3-class, `64` opposite reversals, `141` unsupported, `174` missed; equal-box MAE `0.022497`).
- **Conclusion:** Without a validated city-level uncertainty gate, every ungated method produces `189–206` false directional claims (`62–69` opposite reversals) on small urban footprints. Small city boxes therefore remain `Limited evaluation evidence`, while the regional-scale [`MA-RIF-MIDDLE-ATLAS-V1`](submission/REGIONAL_TRANSFER_PROTOCOL.md) study (`83,303` cells, `28/48` eligible months, `0` false claims) qualifies as a `Locally evaluated` region.
