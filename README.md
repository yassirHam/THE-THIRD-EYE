# THE THIRD EYE

**Is that wildfire trend real, or just a satellite switch?**

[**▶ Live demo**](https://the-third-eye-redemption.vercel.app) · [Methods](https://the-third-eye-redemption.vercel.app/methods) · [Judges: 3-minute tour](https://the-third-eye-redemption.vercel.app/methods#judges) · [![CI](https://github.com/yassirHam/THE-THIRD-EYE/actions/workflows/ci.yml/badge.svg?branch=ieee/submission)](https://github.com/yassirHam/THE-THIRD-EYE/actions/workflows/ci.yml)

![The Third Eye home page](frontend/public/og/home.png)

**Team Parallax Zero** · NASA Space Apps Challenge 2026 (MODIS and VIIRS hot spots) · IEEE CS AI Rising Stars submission

When NASA's fire record moves from MODIS Aqua to VIIRS, charts can jump up or down even when the fires did not change.
The Third Eye estimates a comparable fire-detection rate and flags comparisons too uncertain to publish.

**What the AI adds.** Across 46 eligible holdout months, the learned correction reduced mean absolute rate error by 10.3%. It issued 25 correct directional claims. The same decision rule without the correction issued 26. Neither issued an incorrect or unsupported claim in this sample. Zero errors in 25 claims still allows a true error rate of up to 11.3% (one-sided 95% bound, treating months as independent).

[Read the one-page results](docs/submission/ONE_PAGE_RESULTS.md) · [Reproduce the public numbers](docs/submission/REPRODUCTION_AUDIT_GUIDE.md)

[Related work and originality](docs/RELATED_WORK.md) · [Student team and mentor](docs/TEAM.md) · [Recruitment status](docs/submission/PILOT_STUDY_PROTOCOL.md)

The open rate advantage depends on the years included. Leaving 2022 out reverses the sign of the average gain. [Year-by-year sensitivity and limits](docs/SCIENTIFIC_APPENDIX.md#statistical-interpretation).

The Aqua reference has also been moving. Its overpass began drifting later in July 2021, so every open month from 2022 to 2025 falls inside the drift. We measured a delay of 3 minutes in 2022 and 67 minutes in 2025. Its effect on the comparison is unproven. [Drift study](docs/REFERENCE_DRIFT.md).

## Quick start (3 commands)

```bash
pip install -r requirements.txt                 # Python 3.11
python -m pytest -q                             # includes jury summary checks
python benchmark/run_benchmark.py --check       # reproduces every open-benchmark number; changes no file
```

Frontend: `cd frontend && npm ci && npm run build && npx vite preview`.

## What you can do

| | |
|---|---|
| [Check a headline](https://the-third-eye-redemption.vercel.app/passport) | Type a fire headline. Get a verdict, the reasons and a sentence you can defend, in English, French or Arabic. |
| [Solve the Phantom Fire](https://the-third-eye-redemption.vercel.app/play) | A five-minute investigation with Professor Orez, a daily headline, a duel against the AI and a class mode. |
| [Audit your own series](third_eye/README.md) | `python -m third_eye` compares two satellite series from your CSV file and refuses incomplete months. |
| [Submit to the benchmark](docs/LEADERBOARD.md) | Score your method on the 72 open months beside ours. |
| [See every result](docs/DETAILED_RESULTS.md) | Full tables, failures, Morocco, cities and the sealed test. |

## Results in one table

72 open months, 2022–2025, California and British Columbia. Aqua saw 48 clear changes. A withheld month is an answer we refuse to give.

| Method | Correct | Wrong direction | Claims without evidence | Clear changes withheld |
|---|---:|---:|---:|---:|
| New satellite, no correction | 43 | 0 | 3 | 0 |
| Simple correction | 42 | 1 | 2 | 0 |
| Simple correction with the uncertainty check | 36 | 0 | 0 | 12 |
| **Residual AI with the uncertainty check** | **38** | **0** | **0** | **10** |

Aqua is a satellite reference. It is not ground truth. In California, a seasonal factor had a lower rate error than the AI, and across 42 city boxes [the best method changes from place to place](docs/CITY_METHOD_TABLE.md).

## Repository layout

| Folder | What it holds |
|---|---|
| `science/` | Rate definition (R = 1000·ΣD/ΣO), calendars, single-factor calibration a_H |
| `eval/` | Frozen metrics and the evaluation runner; `eval/sealed_2020_2021/` holds the one-shot sealed results |
| `benchmark/` | Public 120-case benchmark inputs, frozen models, reproduction scripts |
| `pipeline/`, `artifact_pipeline/` | NASA extraction and artifact building |
| `notebooks/` | Colab notebooks for NASA Earthdata extraction (`archive/` keeps early prototypes) |
| `third_eye/` | The reusable command-line audit tool |
| `frontend/` | The website (Vite + React); `frontend/api/` is the Blind Pilot collector |
| `tests/` | Python tests |
| `docs/` | Data card, pilot collection setup; `docs/internal/` keeps the team's working plans |

Licenses: code MIT ([LICENSE](LICENSE)) · benchmark and derived data CC BY 4.0 ([LICENSE-DATA](LICENSE-DATA)) · NASA source data follows NASA's open data policy. How to cite: [CITATION.cff](CITATION.cff). History and the pre-registration trail: [CHANGELOG.md](CHANGELOG.md).

The Suomi NPP record is closed. The next step is a [draft protocol for NOAA-20 and NOAA-21](docs/NOAA20_BRIDGE_PROTOCOL.md). All documents: [docs/README.md](docs/README.md).
