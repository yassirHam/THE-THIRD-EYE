# Changelog

Dates are UTC. Commit IDs refer to this repository.

## Frozen before the sealed test (pre-registration trail)

Everything that decides a verdict was committed before the one-shot sealed 2020–2021 run:

| What | File | Last changed |
|---|---|---|
| Benchmark metrics, practical margin ±0.01, baselines A–D | `eval/`, `benchmark/bootstrap_config.json` | `a5a7621` (2026-11-14), `6b754f4` (2026-12-02) |
| Single-factor calibration a_H per region | `benchmark/factor_registry.json` | `6b754f4` (2026-12-02 22:35) |
| Residual AI weights and out-of-fold error scale | `benchmark/residual_model.json` | `191e79c` (2026-12-03 10:46) |
| Evaluation runner | `eval/run_eval.py` | `411b195` (2026-12-03 08:07) |
| **Sealed 2020–2021 run recorded** | `eval/sealed_2020_2021/sealed_manifest.json` | **`6e08205` (2026-12-04 11:28)** |

Check it yourself: `git log -1 --format=%ad -- benchmark/residual_model.json` and compare with `git log -1 --format=%ad 6e08205`.

The Northern Australia transfer protocol (`benchmark/regional_transfer_protocol.json`, minimum 24 eligible months) was
written on 2026-12-06 as a separate pilot. It is fixed before that pilot's scores, not before the sealed CA/BC test.

## Lab places

- **2026-12-27** · The Lab menu also offers northern Morocco (28 evaluated months of 48) and the 17 cities with a detection
  in at least half of their complete 2022–2025 months. Values come from the published files; no model, factor or verdict changed.
  The menu separates the 5 cities where the AI correction reduced the average gap to Aqua from the 12 where it did not.
  Regions and those 5 cities have a before and after view.
  The other 45 cities stay on the map, with the number of months in which fire was detected.

- **2026-12-27** · Each place in the Lab shows how strictly it was tested: A (open and sealed test), B (open test only), C (observations, no verdict).
  The Trend Passport can copy a text for an article, with the verdict, its limits, the source and the link. No result changed.

## Registered protocols, no result yet

- **2026-12-27** · Portugal and Greece ([protocol](docs/PORTUGAL_GREECE_PROTOCOL.md)). Only NASA's file catalogue was read; no fire count, no result.
  Registered the same day after review by a second team member, before any download.
  The protocol includes a sealed 2020–2021 test, as for California and British Columbia. The scripts keep those years closed until the open report is committed.

## Benchmark versions

- **v1 — 2026-12-02** · `sensor_switch_benchmark.json` (historical hash `9393004e…a27`, superseded by `v1.1` below).
  120 cases (60 California + 60 British Columbia). Its field `split_governance.sealed_holdout_status` still reads
  `pending_external_sealed_dir` because the file was generated before the sealed run; sealed results are in `eval/sealed_2020_2021/` and
  `frontend/public/artifacts/ieee_benchmark/risk_coverage_results.json` (`frozen_sealed_2020_2021_citation`).
- **v1.1 — 2026-12-16** · `frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json`, sha256 `77ee823f6a544d861d6c525297af1c089b1b4eeef95a455114f04ded453e25d1`.
  Updated case-narrative copy with identical model outputs and identical Blind Pilot keys (`frontend/server/pilotSubmission.mjs` retains backward compatibility with both `77ee823f…` and `9393004e…`).
- **Sealed 2020–2021 run — 2026-12-04** · 46 eligible months. Residual AI: 25 of 31 correct directions, 0 reversals,
  0 unsupported claims, MAE 0.01910. a_H with the same gate: 26 of 31, 0 and 0, MAE 0.02128. The AI's gain is the
  −10.3% rate error, not more correct decisions.

## Site

- **2026-12-27** · French and Arabic for the guided Research Lab and the guided Fire Cases, with their tours. City and Australia cards,
  Expert mode, the films and the blind study stay in English and say so. The Lab's side-by-side bars no longer run past their chart.
- **2026-12-27** · French and Arabic for the menus, the home page, the scroll story, Professor Orez, the glossary and the short version of
  Methods. The language menu is in every site bar and the choice is remembered. English stays the default.
- **2026-12-27** · Methods opens on a one-minute version. The full text is unchanged below it, folded by part; links and printing open it.
- **2026-12-27** · Research Lab, Expert calendar: one chart at a time (calendar, bars, or before and after correction). Full regional
  results, periods, data table and downloads are folded below. Nothing was removed and no value changed.
- **2026-12-27** · The Trend Passport reads headlines in Arabic as well as English and French, explains every refusal in the
  reader's language, and asks for the missing month instead of giving up. On 108 headlines kept aside: 61 of 63 read correctly
  (12 before), 0 wrong readings (4 before); [test set and limits](benchmark/headlines/README.md). Reading pages no longer download the
  3D library. The film highlights the right chapter with reduced motion, and the phone menu fits on one row,
  and the home page opens faster when you come back to it.
  No verdict, model, factor or margin changed.
- 2026-12-27 · Readable pictures on the home page cards, a map of where a simple correction helps, a test with a change margin
  that follows the month, folded expert tables, and “change” in place of “trend” where one month is compared with 2016–2018.
  No model, factor, margin or published score changed.
- 2026-12-26 · Trend Passport (`/passport`), the Phantom Fire game (`/play`), a four-group menu, tours only on request,
  a glossary, corrected number formats and withheld labels. Added the `third_eye` audit tool, an open benchmark table,
  the Aqua drift study, a city table and a draft NOAA-20 protocol. No model, factor, margin or published score changed.
- 2026-12-07 · Methods page, honest scorecard, single source of truth for numbers (`frontend/src/content/facts.ts`),
  Blind Pilot consent, randomisation and automatic collection, clearer Fire Cases and Research Lab.
- 2026-12-16 · Regional evidence profiles & Morocco 7-calibrated / 14-raw-only map separation (`447571f`, `94ed9b3`, `a58584c`),
  browser-local Analyze CSV + printable HTML evidence report, exploratory California & British Columbia independent fire-record comparisons,
  claim-checker scope guards, `prior_exposure` screening, isolated uncertainty diagnostics, and unseen-evaluation rehearsal.
- 2026-12-16 / 2026-12-20 · Counterfactual Wildfire Evidence Simulator (`4b18e58`, `8f2cbe0`: exact in-month partitions across all 96 open months,
  $k^*$ block and $d^*$ day tipping points, `partially_recorded` block fidelity, leakage-free multi-budget acquisition, and `.md`/`.html` Stability Certificates),
  43-geography Zero-Preserving & Training-Only Regime-Adaptive Harmonizer (surfaced in `/methods#simpler` and `/lab` city cards),
  symmetric California (`603,692` SRA burned acres) and British Columbia (`4,997,721.79 ha`) official burned-area corroboration,
  canonical `THE-THIRD-EYE` repository URLs, `docs/README.md`, `SECURITY.md`, `.zenodo.json`, HTTP security headers, and lazy-loaded simulator chunk.
