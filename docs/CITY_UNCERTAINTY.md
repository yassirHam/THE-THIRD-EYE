# Can a city box support a directional claim?

The [V2 audit](CITY_DIRECTION_AUDIT.md) supplies signs and per-box rates for a retrospective comparison. None of the following filters affects a map badge, production forecast or publication decision.

## Prior years only

Run `python -m benchmark.city_uncertainty`. For each of the 42 calibrated boxes, separately for each method, count its directional calls in all earlier open evaluation years. Require at least five such calls and at least 75% sign agreement with Aqua to retain that method's signs for the next year. A sign error includes a claim when Aqua was inside the practical margin. The support and agreement thresholds are illustrative choices made after seeing the open data. They carry no guarantee about future accuracy.

Each year's decision stays fixed from January to December. The 2023 fold uses 2022, the 2024 fold uses 2022–23 and the 2025 fold uses 2022–24. There are 1,193 matched box-months. Coverage divides directional calls by all matched months. Accuracy divides correct calls by issued calls. The filter only removes calls. Within-margin estimates and unpaired months are separate from filtered calls.

| Method | Calls before → after | False before → after | Correct lost | Withheld (sparse) | Coverage | Accuracy |
|---|---:|---:|---:|---:|---:|---:|
| Raw VIIRS | 569 → 287 | 138 → 47 | 191 | 282 (98) | 47.7% → 24.1% | 75.7% → 83.6% |
| Single factor | 582 → 251 | 149 → 37 | 219 | 331 (108) | 48.8% → 21.0% | 74.4% → 85.3% |
| Residual AI | 547 → 246 | 149 → 40 | 192 | 301 (112) | 45.9% → 20.6% | 72.8% → 83.7% |

The AI filter retained 61, 74 and 111 calls with 7, 12 and 21 false calls respectively. Its higher accuracy came at the cost of 192 correct calls. The single factor retained more correct calls and made fewer false claims. Sparse boxes are more likely to be excluded. This comparison cannot distinguish improved reliability within boxes from selection of easier boxes.

## Training-only sensitivity analysis

Run `python -m benchmark.city_uncertainty --ckpt-dir OPEN_TILE_DIRECTORY` with the verified V2 inputs (`1,571` matched box-months across all `42` calibrated boxes in `2022–2025`). For each calibrated box take the 29th smallest absolute difference between monthly Aqua and raw VIIRS rates across 36 complete 2016–18 months, the nearest rank for 80% (median allowance `0.020367`, range `0.000000–0.172278`). Use that same sensor discrepancy allowance for all three methods. Retain signs only beyond the practical margin (`0.01`) plus the allowance and half a rounding unit (`0.000005`). This requires no fitted-model in-sample residuals. The target comparison spans 2022–25, including the first open year. Its denominator (`1,571`) differs from the rolling test above (`1,193`).

| Method | Calls before → after | Correct before → after | False before → after | Reversals before → after | Unsupported before → after | Missed before → after | Withheld (correct lost) | Coverage before → after | Accuracy before → after |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Raw VIIRS | 745 → 361 | 556 → 296 | 189 → 65 | 62 → 21 | 127 → 44 | 137 → 438 | 384 (260) | 47.4% → 23.0% | 74.6% → 82.0% |
| Single factor | 765 → 394 | 559 → 313 | 206 → 81 | 69 → 28 | 137 → 53 | 127 → 414 | 371 (246) | 48.7% → 25.1% | 73.1% → 79.4% |
| Residual AI | 722 → 338 | 517 → 278 | 205 → 60 | 64 → 21 | 141 → 39 | 174 → 456 | 384 (239) | 46.0% → 21.5% | 71.6% → 82.2% |

### Breakdown by country (`2022–2025`, training-only allowance)

| Country (`n`) | Method | Calls before → after | Correct before → after | False before → after | Reversals → after | Unsupported → after | Missed → after | Withheld | Coverage → after | Accuracy → after |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Morocco (`252`) | Raw VIIRS | 84 → 40 | 57 → 28 | 27 → 12 | 10 → 4 | 17 → 8 | 21 → 56 | 44 | 33.3% → 15.9% | 67.9% → 70.0% |
| Morocco (`252`) | Single factor | 83 → 39 | 57 → 28 | 26 → 11 | 9 → 3 | 17 → 8 | 22 → 57 | 44 | 32.9% → 15.5% | 68.7% → 71.8% |
| Morocco (`252`) | Residual AI | 73 → 35 | 52 → 25 | 21 → 10 | 7 → 3 | 14 → 7 | 29 → 60 | 38 | 29.0% → 13.9% | 71.2% → 71.4% |
| USA (`1,319`) | Raw VIIRS | 661 → 321 | 499 → 268 | 162 → 53 | 52 → 17 | 110 → 36 | 116 → 382 | 340 | 50.1% → 24.3% | 75.5% → 83.5% |
| USA (`1,319`) | Single factor | 682 → 355 | 502 → 285 | 180 → 70 | 60 → 25 | 120 → 45 | 105 → 357 | 327 | 51.7% → 26.9% | 73.6% → 80.3% |
| USA (`1,319`) | Residual AI | 649 → 303 | 465 → 253 | 184 → 50 | 57 → 18 | 127 → 32 | 145 → 396 | 346 | 49.2% → 23.0% | 71.6% → 83.5% |

### Breakdown by year (training-only allowance)

| Year (`n`) | Method | Calls before → after | Correct before → after | False before → after | Reversals → after | Unsupported → after | Missed → after | Withheld | Coverage → after | Accuracy → after |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 2022 (`378`) | Raw VIIRS | 176 → 87 | 125 → 72 | 51 → 15 | 18 → 4 | 33 → 11 | 28 → 95 | 89 | 46.6% → 23.0% | 71.0% → 82.8% |
| 2022 (`378`) | Single factor | 183 → 98 | 126 → 74 | 57 → 24 | 19 → 8 | 38 → 16 | 26 → 89 | 85 | 48.4% → 25.9% | 68.9% → 75.5% |
| 2022 (`378`) | Residual AI | 175 → 82 | 119 → 65 | 56 → 17 | 19 → 6 | 37 → 11 | 33 → 100 | 93 | 46.3% → 21.7% | 68.0% → 79.3% |
| 2023 (`458`) | Raw VIIRS | 218 → 100 | 164 → 82 | 54 → 18 | 18 → 5 | 36 → 13 | 38 → 133 | 118 | 47.6% → 21.8% | 75.2% → 82.0% |
| 2023 (`458`) | Single factor | 227 → 111 | 168 → 90 | 59 → 21 | 19 → 8 | 40 → 13 | 33 → 122 | 116 | 49.6% → 24.2% | 74.0% → 81.1% |
| 2023 (`458`) | Residual AI | 205 → 97 | 150 → 82 | 55 → 15 | 14 → 5 | 41 → 10 | 56 → 133 | 108 | 44.8% → 21.2% | 73.2% → 84.5% |
| 2024 (`287`) | Raw VIIRS | 141 → 72 | 106 → 62 | 35 → 10 | 11 → 3 | 24 → 7 | 19 → 71 | 69 | 49.1% → 25.1% | 75.2% → 86.1% |
| 2024 (`287`) | Single factor | 142 → 77 | 106 → 66 | 36 → 11 | 12 → 2 | 24 → 9 | 18 → 68 | 65 | 49.5% → 26.8% | 74.6% → 85.7% |
| 2024 (`287`) | Residual AI | 136 → 68 | 95 → 59 | 41 → 9 | 13 → 2 | 28 → 7 | 28 → 75 | 68 | 47.4% → 23.7% | 69.9% → 86.8% |
| 2025 (`448`) | Raw VIIRS | 210 → 102 | 161 → 80 | 49 → 22 | 15 → 9 | 34 → 13 | 52 → 139 | 108 | 46.9% → 22.8% | 76.7% → 78.4% |
| 2025 (`448`) | Single factor | 213 → 108 | 159 → 83 | 54 → 25 | 19 → 10 | 35 → 15 | 50 → 135 | 105 | 47.5% → 24.1% | 74.6% → 76.9% |
| 2025 (`448`) | Residual AI | 206 → 91 | 153 → 72 | 53 → 19 | 18 → 8 | 35 → 11 | 57 → 148 | 115 | 46.0% → 20.3% | 74.3% → 79.1% |

**Negative verdict:** Even after withholding `371–384` calls (`239–260` correct calls lost) and dropping coverage to `21.5%–25.1%`, every method still produces `60–81` false directional claims (`21–28` opposite reversals and `39–53` unsupported claims) while raising missed changes from `127–174` to `414–456`. In Morocco, filtered accuracy improves by at most 3.1 percentage points (`68.7% → 71.8%` single factor, `71.2% → 71.4%` Residual AI) and still leaves `10–12` false claims on only `35–40` issued calls. Neither the prior-years filter nor the training-only discrepancy allowance eliminates directional reversals on small city boxes, so both filters remain strictly experimental and do not validate a city-level uncertainty gate.

The allowance measures historical differences between sensors. It cannot establish 80% predictive coverage. Neither exercise accounts for spatial dependence, shared weather or repeated testing of the same open data. Both use retrospective observed-month support. Neither validates a city-level uncertainty model.
