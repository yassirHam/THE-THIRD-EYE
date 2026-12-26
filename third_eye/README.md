# third_eye

Check one month of fire data after a change of satellite. Standard library only.

```bash
pip install .            # or run it from the repository root without installing
python -m third_eye third_eye/example.csv 2024-08 --region California
```

```python
from third_eye import audit, read_csv
report = audit(read_csv("third_eye/example.csv"), "2024-08", region="California")
report["verdict"]    # 'rose', 'fell' or 'cannot_say'
report["sentence"]   # a sentence you can defend
```

## Your file

One row per month and one area. `old` is the satellite you are leaving, `new` is the one you are moving to.

| Column | Meaning |
|---|---|
| `year`, `month` | calendar month |
| `old_d`, `new_d` | grid-cell days with a detected fire |
| `old_o`, `new_o` | grid-cell days the satellite could see (no cloud, not missing) |
| `old_days`, `new_days` | days with a satellite file |

Leave a missing count empty. Do not write 0: a cloud or a lost day is not a day without fire. FIRMS point counts are not cell-days and cannot be used here.

## What it does

It learns one correction factor and its error from your own overlap months, then compares the month with the same calendar month in the baseline. It answers only when the corrected change is larger than the margin plus the error. It needs 24 complete overlap months across three years.

This is the simple correction, not the Residual AI model shown on the site. That model was fitted for California and British Columbia only.

`example.csv` holds the published California counts for 2016–2019 and 2022–2025. The sealed years 2020–2021 are absent. On the 37 complete California months of 2022–2025, `python -m pytest tests/test_third_eye_tool.py` compares the tool with Aqua. Those months were already known when the tool was written, so this is a check of the code, not new evidence.
