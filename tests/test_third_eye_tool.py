"""The reusable audit tool, checked on made-up series and on the published California counts."""

from calendar import monthrange
from pathlib import Path

import pytest

from benchmark import leaderboard
from third_eye import Month, audit, read_csv
from third_eye.__main__ import main

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "third_eye/example.csv"


def full(year, m, old_rate, new_rate, **changes):
    n = monthrange(year, m)[1]
    values = dict(old_d=round(old_rate * 1000), old_o=1_000_000, old_days=n,
                  new_d=round(new_rate * 1000), new_o=1_000_000, new_days=n) | changes
    return Month(year, m, **values)


def series(target_new_rate, **target):
    past = [full(y, m, 0.30, 0.20) for y in (2016, 2017, 2018) for m in range(1, 13)]
    return [*past, full(2024, 7, 0.30, target_new_rate, **target)]


def test_satellite_change_alone_gives_no_direction():
    report = audit(series(0.20), "2024-07")
    assert report["verdict"] == "cannot_say"
    assert report["numbers"]["factor"] == pytest.approx(1.5)
    assert report["numbers"]["uncorrected_change"] == pytest.approx(-0.10)
    assert "would show a fall" in report["reasons"][1]


@pytest.mark.parametrize("rate,verdict", [(0.30, "rose"), (0.10, "fell")])
def test_real_change_is_reported(rate, verdict):
    assert audit(series(rate), "2024-07")["verdict"] == verdict


def test_missing_days_block_the_answer():
    report = audit(series(0.05, new_days=20), "2024-07")
    assert report["verdict"] == "cannot_say"
    assert "20 of 31 days" in report["reasons"][0]


def test_old_satellite_is_not_needed_in_the_target_month():
    rows = series(0.10, old_d=None, old_o=None, old_days=0)
    assert audit(rows, "2024-07")["verdict"] == "fell"


def test_short_overlap_and_incomplete_baseline_block_the_answer():
    rows = series(0.10)
    assert "overlap months" in audit(rows[12:], "2024-07", baseline_years=[2017, 2018])["reasons"][0]
    assert "baseline is incomplete" in audit([r for r in rows if (r.year, r.month) != (2017, 7)], "2024-07")["reasons"][0]


def test_bad_input_is_refused(tmp_path):
    with pytest.raises(ValueError):
        full(2024, 7, 0.3, 0.2, new_d=5, new_o=2)
    with pytest.raises(ValueError, match="Leave missing counts empty"):
        full(2024, 7, 0.3, 0.2, new_d=0, new_days=0)
    with pytest.raises(ValueError, match="only once"):
        audit([*series(0.2), full(2024, 7, 0.3, 0.2)], "2024-07")
    with pytest.raises(ValueError, match="baseline years"):
        audit(series(0.2), "2017-07")
    bad = tmp_path / "bad.csv"
    bad.write_text("year,month\n2024,7\n", encoding="utf-8")
    with pytest.raises(ValueError, match="Missing columns"):
        read_csv(bad)


def test_published_california_months_against_aqua():
    rows = read_csv(EXAMPLE)
    assert not {2020, 2021} & {r.year for r in rows}
    by = {(r.year, r.month): r for r in rows}
    seen = dict.fromkeys(("correct", "wrong", "unsupported", "quiet"), 0)
    for r in rows:
        if r.year < 2022 or r.rate("old") is None or r.rate("new") is None:
            continue
        base = [by[(y, r.month)] for y in (2016, 2017, 2018)]
        change = r.rate("old") - 1000 * sum(b.old_d for b in base) / sum(b.old_o for b in base)
        aqua = "rose" if change > 0.01 else "fell" if change < -0.01 else "flat"
        said = audit(rows, f"{r.year}-{r.month:02d}")["verdict"]
        seen["quiet" if said == "cannot_say" else "correct" if said == aqua else "unsupported" if aqua == "flat" else "wrong"] += 1
    assert seen == {"correct": 21, "wrong": 0, "unsupported": 0, "quiet": 16}


def test_command_line(capsys):
    assert main([str(EXAMPLE), "2024-07", "--region", "California"]) == 0
    assert "CANNOT SAY" in capsys.readouterr().out
    assert main(["absent.csv", "2024-07"]) == 2


def test_leaderboard_matches_published_counts():
    table = leaderboard.published()
    ai = table["Residual AI + uncertainty check (The Third Eye)"]
    assert ai == {"correct": 38, "opposite": 0, "unsupported": 0, "clear_changes_not_called": 10, "flat_months_not_called": 24}
    assert leaderboard.DOC.read_text(encoding="utf-8") == leaderboard.document()
    with pytest.raises(ValueError, match="one label for each"):
        leaderboard.score({})
