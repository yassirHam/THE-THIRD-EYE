# Is the Aqua reference still a fixed ruler?

Exploratory study. It was designed after the open 2022–2025 results were known. It changes no model, factor, margin or published score, and it does not read the sealed 2020–2021 months.

Reproduce with `python benchmark/reference_drift.py --check`. Overpass times come from `python benchmark/aqua_overpass_time.py`, which needs the internet and about one minute.

## 1. Aqua now arrives more than an hour late

Median local solar time of Aqua daytime overpasses, compared with the 2013–2019 mean:

| Region | 2022 | 2023 | 2024 | 2025 |
|---|---:|---:|---:|---:|
| California | +3 min | +15 min | +35 min | +67 min |
| British Columbia | +3 min | +13 min | +33 min | +67 min |

We read only the acquisition time and longitude of Aqua detections in NASA FIRMS yearly files. No FIRMS point enters a rate, a factor or a verdict. Only overpasses with at least one detection are visible to this method.

## 2. The effect on fire rates is not established

If later overpasses changed what Aqua sees, the Aqua/VIIRS ratio should move away from its earlier values.

| California | Months | Ratio | Same months, 2013–2019 |
|---|---:|---:|---:|
| 2022 | 9 | 1.470 | 1.472 to 1.567 |
| 2023 | 11 | 1.395 | 1.392 to 1.477 |
| 2024 | 7 | 1.223 | 1.397 to 1.543 |
| 2025 | 10 | 1.345 | 1.385 to 1.476 |

California fell below its earlier range in 2022, 2024 and 2025. Resampling months gives 1.413 to 1.495 for 2013–2019 and 1.139 to 1.457 for 2024–2025, so the two ranges overlap. British Columbia went the other way: 1.470, 1.667, 1.630 and 1.621.

The delay is real. Its effect on the comparison is unproven. Open-period agreement remains agreement with a reference that is moving.

## 3. How much do the choices matter?

**Always answering “decrease”** matches 34 of the 48 clear Aqua changes, because most open months were quieter than 2016–2018. It is wrong on the other 38 of 72 months.

**Change margin.** The published margin is 0.01.

| Margin | Clear Aqua changes | Directions given | Correct | Wrong |
|---|---:|---:|---:|---:|
| 0.005 | 53 | 40 | 40 | 0 |
| **0.010** | 48 | 38 | 38 | 0 |
| 0.020 | 41 | 30 | 30 | 0 |
| 0.040 | 29 | 25 | 25 | 0 |

**A margin that follows the month.** The same 0.01 is large in a quiet winter month and tiny in a big fire month. Here the margin is a share of the usual rate of that month in 2016–2018, never below 0.001. The three shares were chosen before looking at the scores, and all three are shown.

| Margin | Clear Aqua changes | Directions given | Correct | Wrong |
|---|---:|---:|---:|---:|
| 10% of the usual rate | 63 | 38 | 38 | 0 |
| 25% of the usual rate | 54 | 32 | 32 | 0 |
| 50% of the usual rate | 40 | 23 | 23 | 0 |

No answer becomes wrong. With the 10% margin, more small changes count as real, and the method stays silent on 25 of 63.

**Aqua baseline.** California only, 37 months. The long calendar exists only there.

| Baseline | Clear Aqua changes | Directions given | Correct | Wrong |
|---|---:|---:|---:|---:|
| **2016–2018** | 25 | 20 | 20 | 0 |
| 2003–2011 | 25 | 12 | 12 | 0 |
| 2012–2019 | 22 | 13 | 13 | 0 |
| 2003–2019 | 25 | 13 | 13 | 0 |

The answers given stay correct under every choice, but a longer baseline makes the method answer less often. Three baseline years are few, so “higher” and “lower” describe an anomaly against those years. They do not describe a long-term trend.

## Still open

- A wider penalty grid for the residual model needs the unpublished daily table.
- Comparing the drift with fire perimeters or 10–30 m images needs data we have not extracted.
- Any new model needs a new independent test. 2020–2021 has already been used once.
