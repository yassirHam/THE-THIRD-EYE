# THE THIRD EYE — 4-Minute IEEE AI Rising Stars Video Script

Target duration: **3:45 – 4:00**.
Start with a publication decision, test the evidence by removing a week, and end with a report an analyst can reproduce.

---

## [0:00 – 0:45] Can one week change a verdict?

Open the [simulator](https://the-third-eye-redemption.vercel.app/mission?view=results&mode=expert#counterfactual-sim) in sandbox mode. Choose British Columbia, September 2025, and Residual AI. Pause on the complete record.

> “Would you report an increase in fire detections here? The two satellite records agree. Now imagine that the first week of September is missing. Would you still publish?”

Hide September 1–7 (W36), show the experimental estimate and the publication decision, and export the certificate. Restore the week.

> “The estimate no longer clears the uncertainty threshold. Even if it did, we would hold the report until coverage was complete. Restore those seven days and the increase returns. The certificate lets a colleague repeat the check.”

## [0:45 – 1:35] California, July 2024 (`GAUL-3218:2024-07`)
- **On screen**: Open `/mission?view=case&case=GAUL-3218:2024-07` (note: `/mission?view=case` defaults to `GAUL-826:2022-09`, British Columbia September 2022; use the case switcher or `?case=GAUL-3218:2024-07` to open directly on **California, July 2024** with draft sentence `"California fire activity decreased in July 2024."`).
- **Narration**:
  > "You're preparing California's seasonal fire briefing. The new NASA satellite record suggests fire activity fell in July 2024. Would you publish that sentence?"
- **Action**: Click **`Not enough proof`** (or choose a call), then step through the 3 inline clicks:
  1. **Different days observed**: Aqua had `31/31` days; VIIRS had only `20/31` days.
  2. Keep Aqua fixed and restrict it to the same 20 dates. The rate falls from `0.3022` to `0.2093`, accounting for **59.3% of the difference between the two satellite rates**. This is a date-selection effect. It does not measure a decline in wildfire incidents.
  3. **Defensible briefing sentence + Export**: Copy/export *"The July 2024 California records cover different days, so this comparison does not support reporting a decrease in fire activity"* with dates and sources attached.

## [1:35 – 2:15] British Columbia, September and November 2022
- **On screen**: Click **`Case 2 · Supported`** (`GAUL-826:2022-09`), click **`MODIS Aqua · Same-sensor check`**.
- **Narration**:
  > "Now compare a case where publishing IS justified. In British Columbia in September 2022, both satellites captured all 30 days. The raw rate was slightly lower, inside our no-change margin. Both single-factor calibration and our model recovered the increase recorded by Aqua."
- **Action**: Click **`Case 3 · Honest limit`** (`GAUL-826:2022-11`), show how the learned correction brought the reversed estimate inside the practical margin.
  > “Two months later the model leaned the wrong way. The estimated change was already too small to report, even before the extra uncertainty allowance.”

## [2:15 – 2:55] What does the learned correction add?
- Show the open stability summary, then the sealed results table.
  > “Of 38 directions issued on the open benchmark, ten could change when we hid just one of the observation blocks we tested. These are experiments on the archive. The original records stay intact.”
- **Narration**:
  > “Where does learning help? Across 46 holdout months the learned correction reduced average absolute error by 10.3% compared with a single conversion factor. For direction, the simpler version with the same uncertainty rule actually answered one more case correctly. Neither made an unsupported claim. That is why we separate the estimate from the decision to publish.”

## [2:55 – 4:00] From satellite data to a briefing

- Open the [Research Lab](https://the-third-eye-redemption.vercel.app/lab?mode=expert), choose Analyze CSV and run the synthetic sample. Show one complete month and the next month's missing observations. Download the report and highlight the input fingerprint. Keep the synthetic label visible.
  > “An analyst can check their own daily records without uploading them. In this example the first month passes. In the second, one sensor missed a day and the other covered only part of the region on another day. The report shows exactly what is missing, how the rates were calculated and which file was used. A place name alone cannot establish that a model applies there.”
- Show the two regions in Results, plus the 3rd evaluated regional ecosystem (Northern Morocco Rif & Middle Atlas, `MA-RIF-MIDDLE-ATLAS-V1`, `83,303` cells, `28/48` eligible months: `3` correct / `0` wrong Local Residual AI, `2` correct / `0` wrong Shared CA+BC — `0` false claims across `146` regionally evaluated months across 2 continents) and the City Reliability Lab (`42` V2 cities, `1,571` box-months: `85.8%` LOCO gate accuracy at `p >= 0.75`, `79.5%` LOCO / `76.3%` USA→Morocco conformal coverage at nominal `80%`), then the pilot invitation without revealing its answers. End with the reproduction link.
  > “We also checked independent fire records. In California, both raw VIIRS and our corrected estimates agreed with the change in recorded fires in 35 of 45 comparisons. A satellite can detect one incident many times. The next question is whether these checks help people write more defensible briefings. Our blind study is designed to measure that. We have no blind outcomes yet.”

For questions about retrieval, distinguish the five selected demonstrations from the full 216 outage trials. The three recoveries in the later period all came from one California month. An experimental direction under partial evidence is never a publication approval.
