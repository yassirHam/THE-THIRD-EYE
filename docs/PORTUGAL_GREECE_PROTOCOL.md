# Draft protocol: Portugal and Greece

**Status: draft. No fire observation from these regions has been read for this study and no result exists.** Only NASA's file catalogue was consulted. It becomes a registered protocol when a reviewer runs the registration step below.

## Question

Outside North America and Morocco, does a correction between VIIRS and Aqua, learned on past months, still give the right direction of change on later months?

## Regions

| | Portugal | Greece |
|---|---|---|
| ID | `PT-CENTRE-NORTH-V1` | `GR-CENTRAL-SOUTH-V1` |
| Longitude | 8.8°W to 6.8°W | 21.0°E to 24.2°E |
| Latitude | 40.0°N to 41.9°N | 37.0°N to 39.9°N |
| NASA tile | `h17v04` | `h19v05` |
| Protocol file | [portugal.json](../benchmark/transfer_protocols/portugal.json) | [greece.json](../benchmark/transfer_protocols/greece.json) |

Both regions are known for summer wildfires, which is why they were chosen. Each rectangle fits in one NASA tile, so one incomplete neighbouring tile cannot remove a month. The rectangles include sea, and the Portuguese one a strip of Spain. Results describe the rectangle, not the country.

## What the file catalogue already shows

A month is scored only if both satellites have every daily file. We counted the files in NASA's public catalogue on 2026-12-27 ([record](../benchmark/transfer_protocols/archive_availability.json)). It holds no fire count.

| | Portugal | Greece |
|---|---:|---:|
| Largest possible number of complete months, of 48 | 36 | 39 |
| July months that can be complete | 2025 only | 2023 only |
| August months that can be complete | 2023, 2024, 2025 | 2023, 2024, 2025 |
| Download, seven years | about 0.7 GB | about 0.6 GB |
| Sealed test: largest possible number of complete months, of 24 | 23 | 23 |
| Sealed test: download, two more years | about 0.2 GB | about 0.2 GB |

The same check on the Moroccan tile finds the 12 months that the Morocco study excluded for a missing file. That study lost 8 more months to incomplete coverage inside the files, which the catalogue cannot show. Expect fewer months than the table.

**Most July months are missing.** The study can judge the method. It cannot describe the full fire season of 2022–2025.

In 2020–2021 only August 2021 has a missing file, one VIIRS day. It is left out like any other incomplete month, although Greece had very large fires then.

## Rules

They are those of the [first transfer study](submission/REGIONAL_TRANSFER_PROTOCOL.md), plus a sealed test:

1. Fit on 2016–2018. Evaluate on 2022–2025. Keep 2020 and 2021 closed until the sealed test.
2. Rate: detected fire cell-days per 1,000 usable land cell-days, from `MYD14A1.061` and `VNP14A1.002`. FIRMS points are not used.
3. A missing file is never a zero.
4. At least 24 complete months, in at least 3 of the 4 years. Otherwise no score is computed and "not enough complete months" is the published result.
5. Four methods are compared: VIIRS alone, the fixed factor from California and British Columbia, the shared AI, and the AI fitted on the region itself. The change margin stays at 0.01.
6. Portugal and Greece are reported separately. No average, no shared factor, no transfer to the rest of the country.
7. All results are published, including wrong verdicts and the case where VIIRS alone does best.

## Sealed test, 2020–2021

California and British Columbia passed through a second test on years nobody had looked at. Portugal and Greece get the same one.

1. 2020 and 2021 are downloaded only after the report on 2022–2025 is committed to this repository. The download script and the scoring script both check this.
2. If the open years do not qualify, the sealed years are never downloaded.
3. The model is fitted again on the same 2016–2018 tables and must be identical to the published one. If it differs, nothing is scored.
4. At least 12 of the 24 months must be complete, with some in both years. This keeps the same proportion as the open test. It was set before the 2020–2021 catalogue was read.
5. The main result is the number of correct, wrong and withheld months of the AI fitted on the region. If that AI cannot be fitted, it is the shared AI. The other methods are reported beside it.
6. The test runs once and its report is published whatever it says. The script refuses to run again once the report is committed. Someone could still run it privately, so the date of each commit is the public record.

With two years, no confidence interval by year is given: only counts.

## Limits known in advance

- Aqua is the reference, not the truth on the ground, and its overpass time has moved since 2022 ([drift study](REFERENCE_DRIFT.md)).
- Four years, with missing summers, give wide uncertainty intervals.
- A detection can be a wildfire, a farm burn or industrial heat.

## Steps

1. **Review.** A team member who did not write this file checks the regions and rules.
2. **Register,** once per region, from the project folder:

   ```powershell
   python -m benchmark.register_transfer benchmark/transfer_protocols/portugal.json --reviewer "Name of the reviewer"
   ```

   This records the reviewer, the date and the hashes of the code. Commit and push the file before any download. A later edit makes its exports unusable.
3. **Download and score** with the [Colab notebook](../notebooks/THE_THIRD_EYE_Portugal_Greece_Colab.ipynb). It needs a free NASA Earthdata account. Never write the password in the notebook.
4. **Commit the open report** as `benchmark/regional_transfer_portugal.json` or `benchmark/regional_transfer_greece.json`, unchanged, and push it.
5. **Run the sealed test** with step 7 of the notebook, then commit its report.
6. **Publish.** Add both reports to the site, then add the region to the Lab menu with its number of complete months.

## Open items before registration

- [ ] Approve the two rectangles.
- [ ] Approve the rules, including the sealed test.
- [ ] Name the reviewer and the person who runs the download.
- [ ] Run steps 1 to 3 of the notebook once, to test the NASA login.
