"""Inspect the frozen archive-repair neighbor baseline using its public replays."""

import json
import sys
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from science.methods.masked_repair_benchmark import MASK_PATTERNS

SOURCE = ROOT / "benchmark" / "equal_budget_repair_results.json"
SELECTOR = "highest_activity_neighbor"


def guaranteed_tie_groups(blocks):
    """Blocks sharing the same possible visible days on each side always tie."""
    hidden = {day for block in blocks for day in block}
    visible = [day for day in range(1, 32) if day not in hidden]
    groups = {}
    for index, block in enumerate(blocks):
        before = tuple(day for day in visible if day < min(block))
        after = tuple(day for day in visible if day > max(block))
        groups.setdefault((before, after), []).append(index)
    return list(groups.values())


def _replay_diagnostic(replay, expected_blocks, groups):
    blocks = sorted(replay["candidate_blocks"], key=lambda block: block["block_index"])
    replay_id = replay["replay_id"]
    if [block["block_index"] for block in blocks] != list(range(len(expected_blocks))):
        raise ValueError(f"Unexpected block indices in {replay_id}")
    if [tuple(block["days"]) for block in blocks] != list(expected_blocks):
        raise ValueError(f"Block days differ from the frozen mask in {replay_id}")
    picked, = (block["block_index"] for block in blocks if SELECTOR in block["selected_by"])
    exact_group = next(group for group in groups if picked in group)
    displayed_max = max(block["neighbor_activity_score"] for block in blocks)
    if blocks[picked]["neighbor_activity_score"] != displayed_max:
        raise ValueError(f"Selected block scores below the displayed maximum in {replay_id}")
    rounded_maxima = [
        block["block_index"] for block in blocks if block["neighbor_activity_score"] == displayed_max
    ]
    if picked != min(exact_group) or not set(exact_group) <= set(rounded_maxima):
        raise ValueError(f"Replay conflicts with the frozen selector in {replay_id}")

    reference = replay["aqua_reference_direction"]

    def measure(index):
        after = blocks[index]["after_reveal"]
        direction = after["ai_verdict"]
        issued = direction in ("increase", "decrease")
        return {
            "correct": issued and direction == reference,
            "unsupported_or_wrong": issued and direction != reference,
            "abs_rate_error": after["abs_error_vs_aqua"],
        }

    selected = measure(picked)
    # The export rounds scores. An equal display outside the proven group could
    # be a true tie or a lower full-precision score. Leave that case unresolved.
    uniform = None
    if exact_group == rounded_maxima:
        outcomes = [measure(index) for index in exact_group]
        uniform = {key: mean(outcome[key] for outcome in outcomes) for key in selected}

    return {
        "replay_id": replay_id,
        "selected_block": picked,
        "confirmed_tied_maximum_blocks": exact_group,
        "uniform_tie_break_resolved": uniform is not None,
        "earliest_maximum": selected,
        "uniform_over_maxima": uniform,
        "days_still_missing": replay["days_in_month"] - blocks[picked]["after_reveal"]["combined_days_count"],
    }


def diagnose(source):
    blocks_by_mask = {mask["mask_id"]: mask["blocks"] for mask in MASK_PATTERNS}
    groups_by_mask = {mask_id: guaranteed_tie_groups(blocks) for mask_id, blocks in blocks_by_mask.items()}
    if set(groups_by_mask) != {mask["mask_id"] for mask in source["mask_patterns"]}:
        raise ValueError("Published and frozen mask IDs differ")

    cohorts = {}
    for name in ("pooled_2022_2025", "late_split_2024_2025"):
        cohort = source[name]
        months, trials = cohort["n_months"], cohort["n_trials"]
        if trials != months * len(groups_by_mask):
            raise ValueError(f"Expected every mask for every month in {name}")
        cohorts[name] = {
            "trials": trials,
            "guaranteed_all_candidate_ties": months * sum(len(groups) == 1 for groups in groups_by_mask.values()),
        }

    return {
        "structural_tie_groups_by_mask": groups_by_mask,
        "cohorts": cohorts,
        "selected_replays": [
            _replay_diagnostic(replay, blocks_by_mask[replay["mask_id"]], groups_by_mask[replay["mask_id"]])
            for replay in source["replay_examples_2024_2025"]
        ],
    }


if __name__ == "__main__":
    print(json.dumps(diagnose(json.loads(SOURCE.read_text(encoding="utf-8"))), indent=2))
