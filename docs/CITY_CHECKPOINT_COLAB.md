# City Checkpoint Reuse & Unified Colab Workflow

## How to interpret a rerun

The original tile inventory and the repaired output folder describe different files. A run can find 17 legacy tiles in the original folder and still skip repair because all 17 repaired tiles already exist in `_open_tile_checkpoints_v2`. The v1 fold diagnostics explain the original 21 raw-only boxes. The v2 audit has 20 raw-only boxes after New Orleans qualified.

Rerunning a phase invalidates its previous result and all later phases. Execute the remaining cells in order. The export includes only the current in-memory reports. For Northern Morocco, the qualification result `eligible_for_evaluation` authorizes scoring. The successful final action is `qualified_and_scored` for 28 months. A qualification file and a scored report serve different purposes.

For a local website rebuild, retain the 17 open-only tile JSONs separately from the seven-report ZIP. The [validated rebuild procedure](CITY_DIRECTION_AUDIT.md) checks the monthly archive against the audited directions. Never use a raw Drive folder containing sealed dates as the open checkpoint directory.

This workflow audits the existing 62-city Google Drive tile checkpoints **before** downloading any new NASA granules, runs the exploratory city direction audit on sanitized open-only copies, supports minimal January-only `v2` boundary repairs on priority tiles, and provides a preregistration-first template for new international regional pilots.

- **Unified Notebook:** [`notebooks/THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb`](../notebooks/THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb)
- **Coverage Audit:** [`docs/CITY_COVERAGE_REVIEW.md`](CITY_COVERAGE_REVIEW.md)
- **Direction Audit Spec:** [`docs/CITY_DIRECTION_AUDIT.md`](CITY_DIRECTION_AUDIT.md)
- **CLI Utilities:** [`benchmark/city_checkpoint_prep.py`](../benchmark/city_checkpoint_prep.py) and [`benchmark/city_direction_audit.py`](../benchmark/city_direction_audit.py)

## Scientific guardrails

1. **Zero sealed `2020–2021` exposure:** Original Drive checkpoints under `MyDrive/the_third_eye_export/_tile_checkpoints/` may contain `2020–2021` dates from the initial extraction run. Always run `export-open` first so `2020–2021` keys are stripped into a separate `_open_tile_checkpoints/` directory without modifying original Drive files. `city_direction_audit.py` fails closed if any `2020–2021` key is present.
2. **Never count missing files as zero:** Of 905 withheld city box-months in the published summary, 744 occur in 12 months with zero paired coverage across all 62 boxes. Withheld dates remain excluded.
3. **Never force a green Research Lab badge:** Completing an exploratory city direction check or enlarging a study box does not automatically promote a location to `Locally evaluated` in [`frontend/src/lab/locationEvidence.ts`](../frontend/src/lab/locationEvidence.ts). Any public status update requires independent review and a validated direction/uncertainty protocol.

## Three-phase execution order

### Phase 1 — Zero-download audit of existing Drive checkpoints (41 calibrated + 21 raw-only boxes)

Run Cells 1–3 of [`THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb`](../notebooks/THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb) (or locally if you downloaded `_tile_checkpoints/`):

```bash
python -m benchmark.city_checkpoint_prep inspect --ckpt-dir /path/to/_tile_checkpoints
python -m benchmark.city_checkpoint_prep export-open --src /path/to/_tile_checkpoints --dst /path/to/_open_tile_checkpoints
python -m benchmark.city_direction_audit --ckpt-dir /path/to/_open_tile_checkpoints > city_direction_audit_report.json
python -m benchmark.city_checkpoint_prep diagnose-raw-only --ckpt-dir /path/to/_open_tile_checkpoints > raw_only_fold_diagnostics.json
```

This yields, with **zero new NASA Earthdata downloads**:
- Tile inventory (`v1` legacy vs `v2` deduplicated, missing tiles, priority queue starting with `h17v05` for 18 Morocco boxes and `h08v05` for 10 calibrated US boxes).
- Pooled 2016–2018 monthly Aqua baselines and matched-month direction metrics (`Raw VIIRS`, `Stage A`, `Residual AI`) across every city whose contributing tiles exist on Drive.
- Exact `2016–2018` LOYO fold diagnostics explaining why each of the 21 `raw_only` boxes failed local calibration (`no_detections_either_sensor`, `single_sensor_detections_only`, or `loyo_fold_zero_detection` with the exact failing holdout year).

### Phase 2 — Minimal January-only `v2` refresh on priority tiles (auto-resumable)

Legacy `v1` checkpoints withhold ambiguous MYD14A1 8-day year-boundary overlap dates (`Jan 1–2`, and `Jan 3` after non-leap years), making January months ineligible. Rather than re-downloading 10 full years, Cell 2 automatically copies already-`v2` tiles, skips any tile already saved in `_open_tile_checkpoints_v2/`, and fetches **only `YYYY-01-01` to `YYYY-01-10`** granules across open years `[2016, 2017, 2018, 2019, 2022, 2023, 2024, 2025]` for remaining legacy `v1` tiles in priority order (`h17v05`, `h08v05`, `h16v06`, `h17v06`, then remaining `v1`), deduplicates `(tile_tag, date_iso)`, saves atomically per tile, and re-runs `city_direction_audit.py`.

### Phase 3 — New international regional transfer pilot (auto-gated)

For low-detection city boxes where the bounding box itself is too small (e.g., 8 of the 21 `raw_only` boxes with zero or single-sensor detections), or for new international wildfire ecosystems, Cell 3 runs a **new, separately identified study region** with registered bounds and the same `>= 24` eligible evaluation months gate used in [`docs/submission/REGIONAL_TRANSFER_PROTOCOL.md`](submission/REGIONAL_TRANSFER_PROTOCOL.md). Completed year CSVs on Drive are automatically skipped; the notebook runs `qualification_only=True` first and automatically runs full scoring (`qualification_only=False`) **only if `status == "eligible_for_evaluation"`**. Cell 4 packages all JSON reports into `MyDrive/the_third_eye_export/_audit_reports/the_third_eye_colab_audit_bundle.zip`.
