# Can the site read a press headline?

The Trend Passport takes a sentence, finds the place, the month and the direction, and looks up the frozen verdict.
Reading the sentence and judging it are separate: nothing here changes a verdict, a factor or a margin.

**216 labelled headlines**, 72 each in English, French and Arabic: 126 that should be read, 90 that should be refused
(sealed years, other places, no month, quantities, burned area, forecasts, negations…).

- `dev.tsv`: 108 headlines used while improving the reader.
- `test.tsv`: 108 headlines kept aside and scored once, after the changes.

| Test headlines | Before | After, first run |
|---|---:|---:|
| Read correctly, of 63 | 12 | **61** |
| Wrong readings, of 108 | 4 | **0** |
| Arabic read correctly, of 21 | 0 | **21** |

After that run, "accélérer" was added to the French list, so the current score is 62 and `test.tsv` is no longer unseen.
The last miss, "gagnent en intensité", is refused on purpose: fire intensity is not what the satellites' detection rate measures.

A small learned classifier was tried as an alternative (`learned_baseline.py`). Trained on the 108 development headlines, it
read 16 to 24 of 63 directions and made 27 to 50 wrong readings. The word lists stay.

## Limits

- The headlines were written for this test, not taken from newspapers, by the author of the reader, who knew the old rules.
  61 of 63 is therefore optimistic for real press.
- On 44 real news titles found by a web search on 2026-12-27 (not redistributed here), the reader gave no verdict at all.
  Real titles rarely contain a month: many speak of a season, one named fire, smoke or costs. When only the
  date is missing, the passport now keeps the place and direction it understood and asks for the year and month.
- Words outside the lists are not understood. The page shows the headline as it was understood, so check it.

## Reproduce

From `frontend/`: `node --experimental-strip-types scripts/headline-score.mjs test --list`

Label format: `CA|BC YYYY-MM increase|decrease|no_change`, or `refuse:reason`.
