"""
benchmark/aggregate_pilot_results.py — Aggregate exported /pilot CSV files
(`pilot_results_*.csv`) into exact IEEE submission counts and summary JSON.

Guarantees:
  - Requires a recorded no prior exposure answer on every included trial.
  - Deduplicates identical re-exported copies of the same `(participant_id, case_id)`
    trial so each participant's decision is counted strictly once.
  - Fails closed (`ValueError`) on any conflicting duplicate `(participant_id, case_id)`
    across files or rows.
  - Verifies that every included participant contributed the exact 8 registered
    cases in `benchmark/pilot_sets.json` (`set_1` and `set_2`), with valid
    counterbalanced tool assignments (4 in `calibrated_calendar`, 4 in
    `the_third_eye`, consistent with `set_1`/`set_2` and `order_group`).

Usage:
    python benchmark/aggregate_pilot_results.py --dir PATH_TO_PILOT_CSVS [--out benchmark/pilot_summary.json]
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import statistics
from collections import defaultdict
from pathlib import Path
from typing import Any

REQUIRED_CONDITIONS = ("calibrated_calendar", "the_third_eye")
EXPECTED_PER_CONDITION = 4
DEFAULT_PILOT_SETS_PATH = Path(__file__).resolve().parent / "pilot_sets.json"
ORDER_GROUP_SET_CONDITIONS = {
    "group_a": {"set_1": "calibrated_calendar", "set_2": "the_third_eye"},
    "group_b": {"set_1": "the_third_eye", "set_2": "calibrated_calendar"},
}
CONFLICT_CHECK_FIELDS = (
    "order_group",
    "trial_index", "benchmark_sha256", "session_shuffle_seed", "protocol_shuffle_seed",
    "assignment_method", "role", "years_exp",
    "condition",
    "chosen_direction",
    "approved_publish",
    "confidence_1_5",
    "seconds_elapsed",
    "aqua_reference_direction",
    "is_unsupported_claim",
    "is_supported_withheld",
)


def _to_bool(val: str) -> bool:
    normalized = str(val).strip().lower()
    if normalized not in ("true", "false", "1", "0", "yes", "no"):
        raise ValueError(f"Invalid boolean: {val!r}")
    return normalized in ("true", "1", "yes")


def _validate_trial(row: dict[str, str], entry: dict[str, Any]) -> None:
    """Reconstruct the decision from the registered reference, never trust CSV totals."""
    cid = entry["case_id"]
    if row.get("prior_exposure") != "no":
        raise ValueError(f"Missing or ineligible prior_exposure for {cid}; set aside this session")
    choice = row.get("chosen_direction")
    if choice not in ("increase", "decrease", "insufficient_evidence"):
        raise ValueError(f"Invalid choice for {cid}")
    if not row.get("consent_given") or not _to_bool(row["consent_given"]):
        raise ValueError(f"Missing consent for {cid}")
    if row.get("confidence_1_5") not in {"1", "2", "3", "4", "5"}:
        raise ValueError(f"Invalid confidence for {cid}")
    if not 0 <= float(row.get("seconds_elapsed") or "nan") <= 86400:
        raise ValueError(f"Invalid time for {cid}")
    ref = entry["ground_truth_aqua_label"]
    eligible = entry["paired_comparison_eligible"]
    if row.get("aqua_reference_direction") != ref or _to_bool(row.get("paired_comparison_eligible")) != eligible:
        raise ValueError(f"Reference mismatch for {cid}")
    publish = _to_bool(row.get("approved_publish")) and choice != "insufficient_evidence"
    decisive = eligible and ref in ("increase", "decrease")
    flags = {
        "is_unsupported_claim": publish and (not decisive or choice != ref),
        "is_supported_withheld": decisive and not publish,
    }
    if "is_reversal" in row:
        flags["is_reversal"] = publish and decisive and choice != ref
    for field, expected in flags.items():
        if _to_bool(row.get(field)) != expected:
            raise ValueError(f"Score mismatch for {cid}: {field}")



def _normalized_signature(row: dict[str, str]) -> tuple[str, ...]:
    bool_fields = {"approved_publish", "is_unsupported_claim", "is_supported_withheld"}
    return tuple(str(_to_bool(row.get(k, ""))) if k in bool_fields
                 else str(row.get(k, "")).strip() for k in CONFLICT_CHECK_FIELDS)


def _load_registered_sets(pilot_sets_path: Path | None = None) -> tuple[set[str], set[str], dict[str, Any]]:
    path = pilot_sets_path or DEFAULT_PILOT_SETS_PATH
    data = json.loads(path.read_text(encoding="utf-8"))
    s1 = {str(item["case_id"]).strip() for item in data["set_1"]}
    s2 = {str(item["case_id"]).strip() for item in data["set_2"]}
    if len(s1) != EXPECTED_PER_CONDITION or len(s2) != EXPECTED_PER_CONDITION or (s1 & s2):
        raise ValueError(f"Invalid registered pilot_sets.json at {path}")
    return s1, s2, {e["case_id"]: e for e in data["set_1"] + data["set_2"]}


def aggregate_pilot_csvs(csv_dir: Path, *, pilot_sets_path: Path | None = None) -> dict[str, Any]:
    set_1_ids, set_2_ids, registry = _load_registered_sets(pilot_sets_path)
    registered_ids = set_1_ids | set_2_ids

    files = sorted(csv_dir.glob("pilot_results_*.csv"))
    if not files:
        raise FileNotFoundError(f"No pilot_results_*.csv files found in {csv_dir}")

    bundle = DEFAULT_PILOT_SETS_PATH.parent.parent / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
    accepted_hashes = {hashlib.sha256(bundle.read_bytes()).hexdigest(),
                       "9393004e3e4b3dc478d1fce2b42891b70311f6c9913a2a01a88801a442d95a27"}
    protocol_seed = str(json.loads((pilot_sets_path or DEFAULT_PILOT_SETS_PATH).read_text(encoding="utf8"))["shuffle_seed"])
    unique_trials: dict[tuple[str, str], tuple[dict[str, str], str]] = {}
    duplicate_rows_deduplicated = 0
    conflicts: list[str] = []
    participant_submissions: dict[str, str] = {}
    submission_participants: dict[str, str] = {}

    for f in files:
        with f.open("r", encoding="utf-8", newline="") as fh:
            for row in csv.DictReader(fh):
                pid = (row.get("participant_id") or "").strip()
                cid = str(row.get("case_id", "")).strip()
                if not pid or not cid:
                    raise ValueError(f"Missing participant_id or case_id in {f.name}")
                submission = (row.get("submission_id") or "").strip()
                if submission:
                    if pid in participant_submissions and participant_submissions[pid] != submission:
                        raise ValueError(f"Multiple submission IDs for participant {pid}")
                    if submission in submission_participants and submission_participants[submission] != pid:
                        raise ValueError(f"Submission ID shared by multiple participants")
                    participant_submissions[pid] = submission
                    submission_participants[submission] = pid
                if cid not in registered_ids:
                    raise ValueError(
                        f"Unregistered case_id {cid!r} for participant {pid} in {f.name}; "
                        f"must be one of registered pilot_sets.json cases {sorted(registered_ids)}"
                    )
                if row.get("benchmark_sha256") not in accepted_hashes:
                    raise ValueError(f"Unsupported benchmark version for {pid}")
                if row.get("protocol_shuffle_seed") != protocol_seed:
                    raise ValueError(f"Invalid protocol seed for {pid}")
                try:
                    index = int(row.get("trial_index", ""))
                    seed = int(row.get("session_shuffle_seed", ""))
                except (TypeError, ValueError):
                    raise ValueError(f"Invalid trial index or session seed for {pid}") from None
                if not 1 <= index <= 8 or not 0 <= seed <= 2**32:
                    raise ValueError(f"Invalid trial index or session seed for {pid}")
                if row.get("assignment_method") not in ("random", "researcher_assigned"):
                    raise ValueError(f"Invalid assignment method for {pid}")
                _validate_trial(row, registry[cid])
                expected_set = "set_1" if cid in set_1_ids else "set_2"
                row_set = str(row.get("set_id", "")).strip()
                if row_set != expected_set or (index <= 4) != (expected_set == "set_1"):
                    raise ValueError(
                        f"Mismatched set_id {row_set!r} for ({pid}, {cid}) in {f.name}; "
                        f"registered under {expected_set!r}"
                    )
                cond = str(row.get("condition", "")).strip()
                if cond not in REQUIRED_CONDITIONS:
                    raise ValueError(
                        f"Unexpected condition {cond!r} for ({pid}, {cid}) in {f.name}; "
                        f"expected one of {REQUIRED_CONDITIONS}"
                    )
                key = (pid, cid)
                if key in unique_trials:
                    prev_row, prev_file = unique_trials[key]
                    if _normalized_signature(prev_row) == _normalized_signature(row):
                        duplicate_rows_deduplicated += 1
                    else:
                        conflicts.append(
                            f"({pid}, {cid}): {prev_file} vs {f.name}"
                        )
                else:
                    unique_trials[key] = (row, f.name)

    if not unique_trials:
        raise ValueError("No trial records found")
    if conflicts:
        raise ValueError(
            f"Conflicting duplicate pilot records detected ({len(conflicts)}): "
            + "; ".join(conflicts)
        )

    rows = [pair[0] for pair in unique_trials.values()]

    # Verify every participant contributed exactly 4 decisions per condition (8 unique cases)
    per_participant: dict[str, dict[str, int]] = defaultdict(
        lambda: {c: 0 for c in REQUIRED_CONDITIONS}
    )
    for r in rows:
        per_participant[r["participant_id"].strip()][r["condition"].strip()] += 1

    incomplete = [
        f"{pid} (calibrated_calendar={counts['calibrated_calendar']}, the_third_eye={counts['the_third_eye']})"
        for pid, counts in sorted(per_participant.items())
        if any(counts[c] != EXPECTED_PER_CONDITION for c in REQUIRED_CONDITIONS)
    ]
    if incomplete:
        raise ValueError(
            f"Incomplete or unbalanced participant trial(s) — expected {EXPECTED_PER_CONDITION} "
            f"decisions per condition: " + "; ".join(incomplete)
        )

    # Validate each participant's registered case set, counterbalanced set-to-condition mapping, and order_group
    for pid in sorted(per_participant.keys()):
        p_rows = [r for r in rows if r["participant_id"].strip() == pid]
        p_cids = {r["case_id"].strip() for r in p_rows}
        if p_cids != registered_ids:
            missing = sorted(registered_ids - p_cids)
            extra = sorted(p_cids - registered_ids)
            raise ValueError(
                f"Participant {pid} case_id mismatch vs registered pilot_sets.json "
                f"(missing={missing}, extra={extra})"
            )
        s1_conds = {r["condition"].strip() for r in p_rows if r["case_id"].strip() in set_1_ids}
        s2_conds = {r["condition"].strip() for r in p_rows if r["case_id"].strip() in set_2_ids}
        if len(s1_conds) != 1 or len(s2_conds) != 1 or s1_conds == s2_conds:
            raise ValueError(
                f"Invalid set-to-condition assignment for participant {pid}: "
                f"set_1={sorted(s1_conds)}, set_2={sorted(s2_conds)}; "
                f"each registered set must use a single opposite condition."
            )
        if sorted(int(r["trial_index"]) for r in p_rows) != list(range(1, 9)):
            raise ValueError(f"Duplicate or missing trial index for participant {pid}")
        for field in ("benchmark_sha256", "session_shuffle_seed", "protocol_shuffle_seed",
                      "assignment_method", "role", "years_exp"):
            if len({(r.get(field) or "").strip() for r in p_rows}) != 1:
                raise ValueError(f"Inconsistent {field} for participant {pid}")
        submission_ids = {(r.get("submission_id") or "").strip() for r in p_rows}
        if len(submission_ids - {""}) > 1:
            raise ValueError(f"Multiple submission IDs for participant {pid}")
        groups = {(r.get("order_group") or "").strip() for r in p_rows}
        if len(groups) != 1:
            raise ValueError(f"Inconsistent order_group values for participant {pid}: {sorted(groups)}")
        og = groups.pop()
        if og not in ORDER_GROUP_SET_CONDITIONS:
            raise ValueError(f"Unknown order_group {og!r} for participant {pid}")
        exp = ORDER_GROUP_SET_CONDITIONS[og]
        if s1_conds != {exp["set_1"]} or s2_conds != {exp["set_2"]}:
            raise ValueError(f"Participant {pid} assignments conflict with order_group={og!r}")

    participants = sorted(per_participant.keys())
    roles = sorted({str(r.get("role", "unspecified")).strip() or "unspecified" for r in rows})

    by_cond: dict[str, list[dict[str, str]]] = {c: [] for c in REQUIRED_CONDITIONS}
    for r in rows:
        by_cond[r["condition"].strip()].append(r)

    def _summarize(subset: list[dict[str, str]]) -> dict[str, Any]:
        times = [float(r["seconds_elapsed"]) for r in subset if r.get("seconds_elapsed")]
        confs = [float(r["confidence_1_5"]) for r in subset if r.get("confidence_1_5")]
        correct = sum(not _to_bool(r["is_unsupported_claim"]) and not _to_bool(r["is_supported_withheld"])
                      for r in subset)
        return {
            "n_decisions": len(subset),
            "correct_publication_actions": correct,
            "action_accuracy": round(correct / len(subset), 4),
            "directions_withheld": sum(r["chosen_direction"] == "insufficient_evidence"
                                       or not _to_bool(r["approved_publish"]) for r in subset),
            "unsupported_claims_approved": sum(1 for r in subset if _to_bool(r["is_unsupported_claim"])),
            "supported_trends_withheld": sum(1 for r in subset if _to_bool(r["is_supported_withheld"])),
            "median_seconds": round(statistics.median(times), 1) if times else None,
            "mean_confidence": round(statistics.mean(confs), 2) if confs else None,
        }

    cal = _summarize(by_cond["calibrated_calendar"])
    tte = _summarize(by_cond["the_third_eye"])

    per_participant_paired: list[dict[str, Any]] = []
    for pid in participants:
        p_rows = [r for r in rows if r["participant_id"].strip() == pid]
        p_cal = _summarize([r for r in p_rows if r["condition"].strip() == "calibrated_calendar"])
        p_tte = _summarize([r for r in p_rows if r["condition"].strip() == "the_third_eye"])
        per_participant_paired.append({
            "participant_id": pid,
            "role": str(p_rows[0].get("role", "unspecified")).strip() or "unspecified",
            "order_group": str(p_rows[0].get("order_group", "")).strip(),
            "calibrated_calendar": p_cal,
            "the_third_eye": p_tte,
        })

    # Count each participant once. The four trials per condition share an analyst.
    def paired_accuracy(pairs):
        changes = [
            p["the_third_eye"]["correct_publication_actions"]
            - p["calibrated_calendar"]["correct_publication_actions"]
            for p in pairs
        ]
        return {
            "participants": len(changes),
            "more_correct": sum(x > 0 for x in changes),
            "same_correct": changes.count(0),
            "fewer_correct": sum(x < 0 for x in changes),
            "mean_difference_pp": (
                round(100 * statistics.mean(changes) / EXPECTED_PER_CONDITION, 2) if changes else None
            ),
        }

    by_order = {
        group: paired_accuracy([p for p in per_participant_paired if p["order_group"] == group])
        for group in ORDER_GROUP_SET_CONDITIONS
    }
    order_balanced = by_order["group_a"]["participants"] == by_order["group_b"]["participants"]

    markdown_table = "\n".join([
        "| What happened? | Conventional calendar | THE THIRD EYE |",
        "|---|---:|---:|",
        f"| Correct publication actions | {cal['correct_publication_actions']} | {tte['correct_publication_actions']} |",
        f"| Directions withheld | {cal['directions_withheld']} | {tte['directions_withheld']} |",
        f"| Mean confidence (1-5) | {cal['mean_confidence']} | {tte['mean_confidence']} |",
        f"| Unsupported directional claims approved | {cal['unsupported_claims_approved']} | {tte['unsupported_claims_approved']} |",
        f"| Supported trends withheld | {cal['supported_trends_withheld']} | {tte['supported_trends_withheld']} |",
        f"| Median time to make a decision | {cal['median_seconds']}s | {tte['median_seconds']}s |",
    ])

    statement = (
        f"Across {len(rows)} seasonal briefing decisions by {len(participants)} participants "
        f"({by_order['group_a']['participants']} calendar first, "
        f"{by_order['group_b']['participants']} THE THIRD EYE first), participants approved {cal['unsupported_claims_approved']} unsupported "
        f"directional claims with a conventional calibrated calendar (a_H) compared to "
        f"{tte['unsupported_claims_approved']} with THE THIRD EYE, while withholding "
        f"{cal['supported_trends_withheld']} vs {tte['supported_trends_withheld']} reference-"
        f"supported trends (median decision time {cal['median_seconds']}s vs {tte['median_seconds']}s)."
    )

    if not order_balanced:
        statement += " Tool order was unbalanced, so case difficulty and learning may affect the comparison."

    return {
        "n_csv_files": len(files),
        "n_duplicate_rows_deduplicated": duplicate_rows_deduplicated,
        "n_participants": len(participants),
        "participant_ids": participants,
        "roles": roles,
        "n_total_decisions": len(rows),
        "per_participant_counts": {pid: dict(counts) for pid, counts in sorted(per_participant.items())},
        "per_participant_paired": per_participant_paired,
        "paired_action_accuracy": paired_accuracy(per_participant_paired),
        "paired_action_accuracy_by_order": by_order,
        "order_groups_balanced": order_balanced,
        "calibrated_calendar": cal,
        "the_third_eye": tte,
        "markdown_table": markdown_table,
        "ieee_reporting_statement": statement,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dir", type=Path, required=True, help="Directory containing pilot_results_*.csv files")
    ap.add_argument("--pilot-sets", type=Path, default=None, help="Optional path to pilot_sets.json")
    ap.add_argument("--out", type=Path, default=None, help="Optional JSON output path")
    args = ap.parse_args(argv)

    summary = aggregate_pilot_csvs(args.dir, pilot_sets_path=args.pilot_sets)
    if args.out:
        args.out.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
