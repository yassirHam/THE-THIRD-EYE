# Reserve cases for a future practitioner study

The public California and British Columbia benchmark contains 96 region-months from 2022 to 2025. The reserve builder excludes 24 of those months because they appear in the registered study, the separate briefing exercise, featured demonstrations, archive-recovery replays or the results page's named failure lists. It finds two four-case sets in the remaining pool, with two months from each region per set.

Each set has one month with missing VIIRS days and complete Aqua coverage, one eligible month within the Aqua practical margin, one smaller decisive change and one clear change. The two change cases have matching raw VIIRS, single-factor and Aqua directions. The smaller change is inside three times the practical margin, and the clear change meets or exceeds that cutoff. The first set includes a clear increase and the second a clear decrease. Aqua agreement measures consistency with the reference instrument.

The exclusions and slot definitions use published cases. Some exposure lists include residual model failures. After applying those exclusions, the slot rules and ordering do not use residual predictions. The builder uses the same recorded seed for a separate shuffle of each completed set. Keep the default seed or record a chosen seed before reviewing the resulting cases. Recheck the exclusion list when demonstrations or briefing materials change.

Run from the repository root with the standard Python library.

```text
python benchmark/build_pilot_reserve.py
python -m pytest -q tests/test_pilot_reserve.py
```

Keep the generated IDs with the study materials. These months remain searchable in the public benchmark. Before enrollment, screen participants for prior exposure and ask them to avoid looking up the cases during the exercise. All decisive disagreement cases available under the original design appear in the public results or other excluded materials. This reserve substitutes a smaller decisive change for the original disagreement slot. The three-times-margin boundary was chosen after checking the distribution of the remaining public cases. Results from this reserve would address tool use on missing days and changes of different sizes. They would provide limited evidence about decisions during sensor disagreements.

The same two sets can be assigned in opposite tool orders. Record the assignment, compare results by order and treat differences as evidence about the complete interfaces on these selected cases. Any replacement of the registered study cases requires updating the pilot protocol and its scoring key together.
