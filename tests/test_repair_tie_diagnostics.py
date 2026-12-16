import json
from calendar import monthrange

import pytest

from benchmark.repair_tie_diagnostics import SOURCE, diagnose, guaranteed_tie_groups
from science.methods.masked_repair_benchmark import (
    MASK_PATTERNS,
    DailyRow,
    _pick_from_full_precision_scores,
    _score_blocks_pre_reveal,
)


@pytest.mark.parametrize("mask", MASK_PATTERNS, ids=lambda mask: mask["mask_id"])
@pytest.mark.parametrize("month", range(1, 13))
def test_structural_ties_match_frozen_full_precision_scorer(mask, month):
    blocks = mask["blocks"]
    hidden = {day for block in blocks for day in block}
    visible = {
        day: DailyRow(day, day, 10_000 + day, 0, 0)
        for day in range(1, monthrange(2023, month)[1] + 1)
        if day not in hidden
    }
    scores = _score_blocks_pre_reveal(
        "highest_activity_neighbor",
        blocks=blocks,
        visible_by_day=visible,
        n_fp=11_000,
        month=month,
        aqua_base=0.0,
        tau=0.01,
        stage_a_variants={"full_training": 1.0},
        model_spec={},
    )
    groups = guaranteed_tie_groups(blocks)
    expected = [[0, 1], [2]] if mask["mask_id"] == "split_jul2024_9d" else [[0, 1, 2]]
    assert groups == expected
    assert all(len({scores[index] for index in group}) == 1 for group in groups)
    assert _pick_from_full_precision_scores(scores) == (2 if len(groups) == 2 else 0)


def test_public_replay_sensitivity():
    result = diagnose(json.loads(SOURCE.read_text(encoding="utf-8")))
    assert result["cohorts"]["pooled_2022_2025"]["guaranteed_all_candidate_ties"] == 144
    assert result["cohorts"]["late_split_2024_2025"]["guaranteed_all_candidate_ties"] == 64
    replays = {row["replay_id"]: row for row in result["selected_replays"]}
    assert len(replays) == 5
    assert all(row["days_still_missing"] == 6 for row in replays.values())
    june = replays["GAUL-3218:2025-06__mid_month_9d"]
    assert june["earliest_maximum"]["correct"] is False
    assert june["uniform_over_maxima"]["correct"] == pytest.approx(1 / 3)
    assert june["uniform_over_maxima"]["abs_rate_error"] == pytest.approx(0.0009623333333333333)
    june_split = replays["GAUL-3218:2025-06__split_jul2024_9d"]
    assert june_split["uniform_over_maxima"]["correct"] == 0
    assert all(
        row["uniform_over_maxima"]["correct"] == 1
        for replay_id, row in replays.items()
        if "2025-09" in replay_id
    )


def test_rounded_scores_cannot_confirm_ties_across_groups():
    source = json.loads(SOURCE.read_text(encoding="utf-8"))
    replay = next(row for row in source["replay_examples_2024_2025"]
                  if row["replay_id"] == "GAUL-3218:2025-06__split_jul2024_9d")
    replay["candidate_blocks"][2]["neighbor_activity_score"] = replay["candidate_blocks"][0]["neighbor_activity_score"]
    source["replay_examples_2024_2025"] = [replay]
    row, = diagnose(source)["selected_replays"]
    assert row["confirmed_tied_maximum_blocks"] == [0, 1]
    assert row["uniform_over_maxima"] is None


@pytest.mark.parametrize(
    "key,value,message",
    [
        ("block_index", 3, "Unexpected block indices"),
        ("days", [15, 16, 17], "Block days differ from the frozen mask"),
        ("neighbor_activity_score", 100.0, "Selected block scores below the displayed maximum"),
    ],
)
def test_replay_must_align_with_frozen_mask_and_selection(key, value, message):
    source = json.loads(SOURCE.read_text(encoding="utf-8"))
    source["replay_examples_2024_2025"][0]["candidate_blocks"][2][key] = value
    with pytest.raises(ValueError, match=message):
        diagnose(source)
