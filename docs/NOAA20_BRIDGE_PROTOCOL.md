# Draft protocol: from Suomi NPP to NOAA-20 and NOAA-21

**Status: draft. No data has been read for this study and no result exists.** It becomes a registered protocol only when the team fills in the open items, commits the final file and tags it before extracting any comparison data.

## Why

The Suomi NPP fire record is closed ([data card](DATA_CARD.md)). Monitoring continues with other VIIRS satellites: NOAA-20 (`VJ114A1`) and NOAA-21 (`VJ214A1`). A chart that joins them to Suomi NPP is a new satellite switch. The factors on this site were fitted for Suomi NPP against Aqua. They say nothing about the new pair.

## Question

For the same place and the same dates, do NOAA-20 and Suomi NPP give the same fire-detection rate? If not, does a correction fitted on past overlap months hold on later overlap months? NOAA-21 is a separate study with the same rules.

## Rules fixed now

1. Each satellite pair gets its own factor, error scale, evaluation and status. Nothing is inherited from Aqua, Suomi NPP or another region.
2. Suomi NPP is the reference of this study. Aqua is not used, because its overpass time is moving ([drift study](REFERENCE_DRIFT.md)).
3. The unit stays the same: detected fire cell-days per 1,000 usable cell-days, from daily 1 km gridded products. FIRMS points are not used.
4. A month counts only if both satellites have every daily file and full footprint coverage. A missing day is never a zero.
5. Three methods are compared: no correction, one factor per region, one factor per region and calendar month. A learned model is added only if it was frozen before the test months.
6. The change margin, the metrics and the withholding rule are those of the published benchmark.
7. All results are published, including the case where no correction wins.

## Time split

| Part | Use |
|---|---|
| First two complete calendar years of the overlap | Fit the factors |
| Third year | Development checks |
| Later overlap months | Test, read once |

The months of 2020 and 2021 stay out of every split until the team decides how they relate to the existing sealed test. If this leaves fewer than 24 eligible test months in a region, scores are withheld for that region.

## Success and failure

- **Bridge supported in a region:** the 95% interval of the error reduction, resampling whole years, is above zero.
- **No correction needed:** the uncorrected rate has no wrong direction, no unsupported claim and an error no larger than the corrected one.
- **Not settled:** anything else. The site then shows both satellites on separate charts and gives no joined verdict.

## Open items before registration

- [ ] Confirm the start date, version and known gaps of `VJ114A1` and `VJ214A1` in the NASA archive.
- [ ] Confirm the last complete Suomi NPP month.
- [ ] Write the exact months of each split.
- [ ] Decide how to treat 2020 and 2021.
- [ ] Freeze the code and the margin, record their hashes.
- [ ] Name the person who holds the test months.
- [ ] Have a team member who did not write this file review it.
