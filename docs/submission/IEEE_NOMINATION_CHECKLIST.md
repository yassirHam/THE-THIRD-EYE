# IEEE AI Rising Stars Nomination Package Checklist

Check the [live IEEE award page](https://www.computer.org/volunteering/awards/ai-rising-stars) for the deadline, weights, video limit and endorsement rules before filing.

**Deadline** — March 15, 2027. The [nomination portal](https://ieee.secure-platform.com/a/page/society_awards/computersocietyawards) lists 11:59 p.m. EDT. The [award page](https://www.computer.org/volunteering/awards/ai-rising-stars) lists 11:59 p.m. EST. Use the earlier EDT cutoff and confirm the portal clock before filing.
**Working rubric weights**: **40% Originality · 30% Impact · 20% Technical Rigor · 10% Presentation**.
**Eligibility**: Undergraduates or equivalent and graduates within 6 months; up to **4 student nominees** and **2 mentors**.

> **Before filing** arrange a separate nominator and at least two letters from recognized authorities. At least one endorser must be unaffiliated with the students’ current institution. A third letter is optional. The award page describes a video of approximately three to five minutes. Check the actual upload fields for file limits.

## Draft 25-Word Award Citation
> "For developing AI that helps analysts tell when missing observations or a change of satellites could distort reports of wildfire activity."

Run `python docs/submission/check_submission_readiness.py` for IEEE document checks. The [historical NASA validator](check_nasa_readiness.py) checks the original 30-second format separately.

- [x] [Student authors and mentor](../TEAM.md) listed separately. Verify each student’s role and learning outcome before filing.
- [x] [Recruitment status](PILOT_STUDY_PROTOCOL.md) recorded. One qualitative expert review received by 15 December 2026. No blind participant results reported.
- [ ] Open the public demo routes in a fresh browser, confirm the uploaded film meets the portal limits and record the final commit after both CI jobs pass.

## Evidence to collect privately

- [ ] For each student, confirm enrollment or graduation date, project dates, individual contribution and a supporting commit or deliverable. Record mentor contributions separately.
- [ ] Check that the submitted commit passes both GitHub Actions jobs. Give the same commit to the independent reviewer.
- [ ] Record pilot participant count, recruitment method, paired outcomes and exclusions before claiming any effect on practitioners. Keep contact lists and participant exports private.

## Priority 1 — Human & External Deliverables (Protect First)
- [ ] **Nominator secured** and able to submit through the IEEE CS portal.
- [ ] **External endorsement letter** (outside students' current institution — remote-sensing scientist, wildfire analyst, or land-management practitioner).
- [ ] **Second endorsement letter** (faculty / supervisor attesting original student contributions and evaluation rigor).
- [ ] **Practitioner briefing pilot run** (aim for **8 practitioners**, 4 minimum floor, using `/pilot` + `docs/submission/PILOT_STUDY_PROTOCOL.md` + post-pilot 2-sentence blind-reviewable briefing exercise; aggregate with `python benchmark/aggregate_pilot_results.py`).
- [ ] **External 10-minute independent reproduction check** (follow `docs/submission/REPRODUCTION_AUDIT_GUIDE.md` and record verifier log).
- [ ] **Verify the existing 4:58 video against portal requirements**. The [four-minute script](DEMO_SCRIPT.md) is an alternate cut.
- [ ] **Confirm final nominee roster & role attribution** (max 4 student nominees + 2 mentors).

## Priority 2 — Technical & Product Deliverables (Completed)
- [x] **1-Minute California July 2024 Sentence Challenge opening** in `/mission?view=case` (proposed sentence vs. defensible report sentence, 3-click matched-date replay proving `59.3%` date shift, 1-click Evidence Brief `.md` export, plus BC Sep 2022 supported counterexample and BC Nov 2022 honest failure).
- [x] **Risk–Coverage Frontier (`science/methods/risk_coverage.py`, `benchmark/run_risk_coverage.py`)**: plots claims issued vs. incorrect/unsupported claims across thresholds and explicitly shows the strongest simple competitors alongside Residual AI (`42` seasonal competitor, `42` margin-gated raw handover, `41` Residual AI, `40` `a_H` ablation at zero errors; AURC `0.00274` vs `0.00345` against `a_H` ablation), rendered live in `/mission?view=results` alongside the frozen sealed `2020–2021` one-shot citation (`-10.3%` MAE `0.01910` vs `0.02128`, `25/31` vs `26/31` ablation, `0` unsupported).
- [x] **Equal-Budget "One Extra Look" Experiment (`science/methods/masked_repair_benchmark.py`, `benchmark/run_equal_budget_repair.py`)**: 216 equal-budget 1-block reveal trials across 72 complete months × 3 outage masks on previously examined `2022–2025` open years (96 trials in `2024–2025`; NOT an independent holdout), explicitly counting both recovered and lost correct claims before vs. after using one shared full-precision scorer; `uncertainty_aware_spread` is the best method in our archive benchmark (`2024–2025`: `47->50` correct, `+3/-0`, net `+3.0`, `-21.21%` MAE; pooled `2022–2025`: `105->111` correct, `+8/-2`, errors `3->1`, net `+8.0`, `-15.32%` MAE). Precisely separates September 2025 (all 3 recovered trials; any block recovers `decrease`) from **California, June 2025** (lead interactive replay in `/mission?view=results#replay-3day-gap`: June 16–18 preserves `decrease`, whereas June 10–12 withdraws it), clearly distinguished from the separate 2019 calibration-week drawer.
- [x] **Extended Blind Pilot (`/pilot`)**: preserves the 8-case counterbalanced trial (`aggregate_pilot_results.py` strictly validates every participant's `case_id`s, `set_id`, `order_group`, and counterbalanced condition assignments against `benchmark/pilot_sets.json`, deduplicates identical exports, and outputs Markdown table + per-participant paired breakdown) and adds a separate unfamiliar 2-sentence briefing exercise exporting a clean send-ready `briefing_blind_packet_<id>.md` (zero participant ID/tool/answer) separately from `briefing_researcher_key_<id>.json`.
- [x] **Long 2002–2025 California Historical Calendar (`/lab`)**: interactive 282-month California record (`July 2002 – December 2025`) separating `2002–2011 MODIS-only` (`114` months), `2012–2019 Overlap/Calibration`, `2020–2021 Sealed` (`24` months, values withheld), and `2022–2025 Calibrated Live`, with 1-click per-month Evidence Export (`.md` / `.json`) (British Columbia is covered in the dual-sensor `2016–2025` benchmark and workbench).
- [x] **Sealed 2020–2021 one-shot holdout** (`eval/sealed_2020_2021/`): frozen and never re-tuned (`0` reversals, `0` unsupported, MAE `0.01910`).
- [x] **10-minute independent reproduction guide** (`docs/submission/REPRODUCTION_AUDIT_GUIDE.md`).
- [x] **2026-12-16 Regional Evidence, CSV Workspace, Fire-Record Comparisons & Diagnostic Rigor Updates**: regional evidence profiles & Morocco 7-calibrated / 14-raw-only map separation (`/lab`), browser-local **Analyze CSV** + printable HTML evidence report, exploratory California (CAL FIRE SRA) & British Columbia independent fire-record comparisons (`/mission?view=results`), claim-checker scope guards & `prior_exposure` pilot screening, temporal-leakage/nested/monthly uncertainty diagnostics, and unseen-evaluation protocol + scoring rehearsal (`docs/UNSEEN_EVALUATION_PROTOCOL.md`).
