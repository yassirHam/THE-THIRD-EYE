"""Counterfactual wildfire evidence simulator, minimum-evidence tipping point (k*),
and multi-budget archive acquisition optimizer.

Operates strictly on real NASA observation blocks already published in the repository:
  1. Real 3-day hidden-block outage replays (benchmark/equal_budget_repair_results.json)
  2. Exact in-month partitions built from strictly interior NASA ISO weeks
     (start_date >= month_start and end_date <= month_end) plus the exact in-month
     boundary remainder block so 0 hidden blocks reproduces every published 6-decimal
     monthly total identically across all 72 complete open months.

Strictly distinguishes:
  - recorded: observed in NASA archive with complete daily files & >=99% processed area
  - intentionally_hidden: recorded observation hidden by a counterfactual intervention
  - genuinely_unavailable: missing/partial in NASA archive (never fabricated or recoverable)

Pre-retrieval acquisition selectors never inspect hidden block detections or support;
the hindsight minimum-sigma comparator is explicitly isolated as `oracle_post_reveal_min_sigma`.
Never modifies frozen models or touches sealed 2020–2021 holdout inputs.
"""

from __future__ import annotations

import itertools
from statistics import mean
from typing import Any, Mapping, Sequence

from science.methods.residual_ai import predict_from_spec

FOOTPRINT_CELLS: dict[str, int] = {
    "GAUL-3218": 473_731,
    "GAUL-826": 1_101_703,
}


def _direction_label(effect: float, threshold: float, *, gated: bool) -> str:
    if effect > threshold:
        return "increase"
    if effect < -threshold:
        return "decrease"
    return "insufficient_evidence" if gated else "within_margin"


def evaluate_counterfactual_state(
    *,
    viirs_d: float,
    viirs_o: float,
    days_observed: int,
    days_in_period: int,
    footprint_cells: int,
    month: int,
    baseline_rate: float,
    tau: float,
    region_spec: Mapping[str, Any],
    seasonal_factor: float,
    aqua_full_target_rate: float | None = None,
) -> dict[str, Any]:
    """Compute counterfactual rates, uncertainty margin, and verdicts for all 4 methods."""
    if viirs_o <= 0 or days_observed <= 0:
        return {
            "days_observed": int(days_observed),
            "days_in_period": int(days_in_period),
            "viirs_d": float(viirs_d),
            "viirs_o": float(viirs_o),
            "viirs_rate": None,
            "viirs_usable_fraction": 0.0,
            "production_calendar_complete": False,
            "methods": {
                k: {"rate": None, "effect": None, "sigma": None, "gate": tau, "label": "unavailable"}
                for k in ("raw", "a_h", "seasonal", "residual_ai")
            },
        }

    r_raw = 1000.0 * float(viirs_d) / float(viirs_o)
    capacity = float(days_observed) * float(footprint_cells)
    usable_frac = max(0.0, min(1.0, float(viirs_o) / capacity)) if capacity > 0 else 0.0
    season_phase = (float(month) - 0.5) / 12.0

    a_h = float(region_spec["a_h"])
    z = float(region_spec.get("abstention_z", 1.0))
    r_ah = a_h * r_raw
    r_seas = float(seasonal_factor) * r_raw
    r_ai, learned_res, sigma_hat = predict_from_spec(region_spec, r_raw, usable_frac, season_phase)
    gate = float(tau) + z * sigma_hat

    eff_raw = r_raw - baseline_rate
    eff_ah = r_ah - baseline_rate
    eff_seas = r_seas - baseline_rate
    eff_ai = r_ai - baseline_rate

    out: dict[str, Any] = {
        "days_observed": int(days_observed),
        "days_in_period": int(days_in_period),
        "viirs_d": round(float(viirs_d), 3),
        "viirs_o": round(float(viirs_o), 3),
        "viirs_rate": round(r_raw, 6),
        "viirs_usable_fraction": round(usable_frac, 6),
        "production_calendar_complete": int(days_observed) == int(days_in_period),
        "methods": {
            "raw": {
                "rate": round(r_raw, 6),
                "effect": round(eff_raw, 6),
                "sigma": None,
                "gate": round(float(tau), 6),
                "label": _direction_label(eff_raw, tau, gated=False),
            },
            "a_h": {
                "rate": round(r_ah, 6),
                "effect": round(eff_ah, 6),
                "sigma": None,
                "gate": round(float(tau), 6),
                "label": _direction_label(eff_ah, tau, gated=False),
            },
            "seasonal": {
                "rate": round(r_seas, 6),
                "effect": round(eff_seas, 6),
                "sigma": None,
                "gate": round(float(tau), 6),
                "label": _direction_label(eff_seas, tau, gated=False),
            },
            "residual_ai": {
                "rate": round(r_ai, 6),
                "effect": round(eff_ai, 6),
                "learned_residual": round(learned_res, 6),
                "sigma": sigma_hat,
                "gate": round(gate, 6),
                "margin_slack": round(abs(eff_ai) - gate, 6),
                "label": _direction_label(eff_ai, gate, gated=True),
            },
        },
    }
    if aqua_full_target_rate is not None:
        out["abs_error_ai_vs_aqua"] = round(abs(r_ai - float(aqua_full_target_rate)), 6)
    return out


def analyze_three_day_replay(
    replay: Mapping[str, Any],
    region_spec: Mapping[str, Any],
    seasonal_factor: float,
) -> dict[str, Any]:
    """Evaluate all 2^3 = 8 real 3-day-block subsets and leakage-free multi-budget strategies."""
    rid = replay["region_id"]
    fp = FOOTPRINT_CELLS[rid]
    base = replay["before_masked"]
    blocks = replay["candidate_blocks"]
    if len(blocks) != 3:
        raise ValueError(f"Expected 3 candidate blocks in {replay['replay_id']}")

    ref_dir = replay["aqua_reference_direction"]
    baseline = float(replay["aqua_baseline_rate"])
    aqua_target = float(replay["aqua_full_target_rate"])
    tau = float(replay["practical_margin_tau"])
    days_total = int(replay["days_in_month"])
    month = int(replay["month"])
    vis_days = int(base["visible_days_count"])
    vis_d = float(base["viirs_d"])
    vis_o = float(base["viirs_o"])

    subsets: dict[str, dict[str, Any]] = {}
    for mask in range(8):
        included = [i for i in range(3) if (mask >> i) & 1]
        d_sum = vis_d + sum(float(blocks[i]["revealed_viirs_d"]) for i in included)
        o_sum = vis_o + sum(float(blocks[i]["revealed_viirs_o"]) for i in included)
        days_obs = vis_days + sum(len(blocks[i]["days"]) for i in included)
        state = evaluate_counterfactual_state(
            viirs_d=d_sum,
            viirs_o=o_sum,
            days_observed=days_obs,
            days_in_period=days_total,
            footprint_cells=fp,
            month=month,
            baseline_rate=baseline,
            tau=tau,
            region_spec=region_spec,
            seasonal_factor=seasonal_factor,
            aqua_full_target_rate=aqua_target,
        )
        ai_lbl = state["methods"]["residual_ai"]["label"]
        state["included_block_indices"] = included
        state["recovered_days"] = days_obs - vis_days
        state["matches_aqua_direction"] = ai_lbl == ref_dir
        subsets["".join("1" if (mask >> i) & 1 else "0" for i in range(3))] = state

    # Strictly pre-retrieval (visible-only) selectors — zero access to revealed_viirs_d/o
    order_earliest = [0, 1, 2]
    order_neighbor = sorted(range(3), key=lambda i: (-float(blocks[i]["neighbor_activity_score"]), i))
    order_spread = sorted(range(3), key=lambda i: (-float(blocks[i]["spread_score"]), i))

    # Visible-only expected sigma predictor: substitutes neighbor_activity_score and visible
    # daily clear-sky average support (zero access to hidden block counts).
    o_per_day_vis = vis_o / float(vis_days)
    pre_reveal_sigmas = []
    for i, bl in enumerate(blocks):
        exp_o = len(bl["days"]) * o_per_day_vis
        exp_d = (float(bl["neighbor_activity_score"]) / 1000.0) * exp_o
        exp_state = evaluate_counterfactual_state(
            viirs_d=vis_d + exp_d,
            viirs_o=vis_o + exp_o,
            days_observed=vis_days + len(bl["days"]),
            days_in_period=days_total,
            footprint_cells=fp,
            month=month,
            baseline_rate=baseline,
            tau=tau,
            region_spec=region_spec,
            seasonal_factor=seasonal_factor,
        )
        pre_reveal_sigmas.append((round(exp_state["methods"]["residual_ai"]["sigma"], 6), i))
    order_pre_reveal_sigma = [i for _, i in sorted(pre_reveal_sigmas)]

    budgets = []
    for b in (0, 1, 2, 3):
        combos = list(itertools.combinations(range(3), b))
        keys = ["".join("1" if j in c else "0" for j in range(3)) for c in combos]
        rand_correct = mean(1.0 if subsets[k]["matches_aqua_direction"] else 0.0 for k in keys)
        rand_mae = mean(float(subsets[k]["abs_error_ai_vs_aqua"]) for k in keys)

        def _pick(order: list[int]) -> dict[str, Any]:
            chosen = set(order[:b])
            key = "".join("1" if j in chosen else "0" for j in range(3))
            st = subsets[key]
            return {
                "mask_key": key,
                "correct": 1.0 if st["matches_aqua_direction"] else 0.0,
                "abs_error": st["abs_error_ai_vs_aqua"],
                "sigma": st["methods"]["residual_ai"]["sigma"],
                "label": st["methods"]["residual_ai"]["label"],
            }

        # Compare full subsets at this budget, breaking exact ties by mask.
        best = min(keys, key=lambda k: (subsets[k]["methods"]["residual_ai"]["sigma"], k))
        budgets.append({
            "budget_blocks": b,
            "budget_days": b * 3,
            "random_exact": {
                "correct_prob": round(rand_correct, 4),
                "expected_abs_error": round(rand_mae, 6),
            },
            "earliest_available": _pick(order_earliest),
            "highest_neighbor_activity": _pick(order_neighbor),
            "pre_reveal_expected_sigma": _pick(order_pre_reveal_sigma),
            "uncertainty_aware_spread": _pick(order_spread),
            "oracle_post_reveal_min_sigma": _pick(subsets[best]["included_block_indices"]),
        })

    return {
        "replay_id": replay["replay_id"],
        "case_id": replay["case_id"],
        "region_id": rid,
        "region_name": replay["region_name"],
        "period_label": replay["period_label"],
        "mask_label": replay["mask_label"],
        "days_in_month": days_total,
        "visible_days_before": vis_days,
        "aqua_baseline_rate": round(baseline, 6),
        "aqua_full_target_rate": round(aqua_target, 6),
        "aqua_reference_direction": ref_dir,
        "practical_margin_tau": tau,
        "blocks": [
            {
                "index": i,
                "label": bl["label"],
                "days": bl["days"],
                "viirs_d": float(bl["revealed_viirs_d"]),
                "viirs_o": float(bl["revealed_viirs_o"]),
                "viirs_rate": float(bl["revealed_viirs_rate"]),
                "spread_score": float(bl["spread_score"]),
                "neighbor_activity_score": float(bl["neighbor_activity_score"]),
            }
            for i, bl in enumerate(blocks)
        ],
        "subsets": subsets,
        "multi_budget_optimizer": budgets,
    }


def _ineligible_reason_plain(cov: Mapping[str, Any], paired_eligible: bool) -> str | None:
    if paired_eligible:
        return None
    days = int(cov["days_in_period"])
    v_days = int(cov["viirs_days_with_file"])
    a_days = int(cov["aqua_days_with_file"])
    v_cov = float(cov.get("viirs_processed_coverage", 1.0))
    a_cov = float(cov.get("aqua_processed_coverage", 1.0))
    if v_days < days and a_days < days:
        return f"Both sensors missing daily files (VIIRS {v_days}/{days} days, Aqua {a_days}/{days} days); production rule withholds."
    if v_days < days:
        return f"VIIRS missing daily files ({v_days}/{days} VIIRS days, Aqua {a_days}/{days} days); production rule withholds."
    if a_days < days:
        return f"Aqua missing daily files (Aqua {a_days}/{days} days, VIIRS {v_days}/{days} days); production rule withholds."
    if v_cov < 1.0 or a_cov < 1.0:
        return (
            f"Incomplete processed footprint coverage (VIIRS {100.0 * v_cov:.4f}%, Aqua {100.0 * a_cov:.4f}% "
            f"despite {days}/{days} daily files); production rule requires 100% processed area."
        )
    return "Failed paired completeness check; production rule withholds."


def analyze_month_partition_counterfactuals(
    *,
    case: Mapping[str, Any],
    interior_weeks: Sequence[Mapping[str, Any]],
    region_spec: Mapping[str, Any],
) -> dict[str, Any]:
    """Partition an exact calendar month into strictly interior NASA ISO weeks plus the
    exact in-month boundary remainder block, then solve exact k* (blocks) and d* (days).
    """
    rid = case["region_id"]
    fp = FOOTPRINT_CELLS[rid]
    obs = case["observations"]
    cov = case["coverage_check"]
    baseline = float(obs["aqua_baseline_rate"])
    aqua_target = obs.get("aqua_target_rate")
    tau = float(case["practical_margin_tau"])
    year = int(case["year"])
    month = int(case["month"])
    days_in_month = int(cov["days_in_period"])
    viirs_days_month = int(cov["viirs_days_with_file"])
    viirs_d_month = float(obs["viirs_target_d"])
    viirs_o_month = float(obs["viirs_target_o"])
    seasonal_factor = float(case["predictions"]["seasonal_ratio"]["factor_month"])
    paired_eligible = bool(case["paired_comparison_eligible"])

    blocks: list[dict[str, Any]] = []
    int_days_total = 0
    int_files_total = 0
    int_d_total = 0.0
    int_o_total = 0.0

    for w in interior_weeks:
        days_p = int(w["days_in_period"])
        files_p = int(w["days_with_file"])
        d_val = float(w["detected_fire_cell_days"] or 0.0)
        o_val = float(w["usable_land_cell_days"] or 0.0)
        if w["availability"] == "available" and files_p == days_p and float(w["processed_coverage"]) >= 0.99 and o_val > 0:
            status = "recorded"
        elif files_p > 0 and o_val > 0:
            status = "partially_recorded"
        else:
            status = "genuinely_unavailable"
        int_days_total += days_p
        int_files_total += files_p
        int_d_total += d_val
        int_o_total += o_val
        blocks.append({
            "block_id": f"{w['year']}-W{int(w['week_number']):02d}",
            "kind": "interior_week",
            "start_date": w["start_date"],
            "end_date": w["end_date"],
            "date_segments": [{"start_date": w["start_date"], "end_date": w["end_date"]}],
            "is_contiguous": True,
            "date_label": f"{w['start_date']} to {w['end_date']}",
            "days_in_period": days_p,
            "days_with_file": files_p,
            "status": status,
            "viirs_d": round(d_val, 3),
            "viirs_o": round(o_val, 3),
            "viirs_rate": round(1000.0 * d_val / o_val, 6) if o_val > 0 else None,
        })

    rem_days = days_in_month - int_days_total
    if rem_days < 0:
        raise ValueError(f"Interior weeks exceed month length for {case['case_id']}")

    if rem_days > 0:
        covered_days: set[int] = set()
        for w in interior_weeks:
            d0 = int(str(w["start_date"]).split("-")[2])
            d1 = int(str(w["end_date"]).split("-")[2])
            covered_days.update(range(d0, d1 + 1))
        rem_day_nums = [d for d in range(1, days_in_month + 1) if d not in covered_days]
        if len(rem_day_nums) != rem_days:
            raise ValueError(
                f"Boundary day segmentation mismatch for {case['case_id']}: "
                f"{len(rem_day_nums)} != {rem_days}"
            )
        seg_ranges: list[tuple[int, int]] = []
        for d_num in rem_day_nums:
            if not seg_ranges or d_num != seg_ranges[-1][1] + 1:
                seg_ranges.append((d_num, d_num))
            else:
                seg_ranges[-1] = (seg_ranges[-1][0], d_num)
        date_segments = [
            {
                "start_date": f"{year}-{month:02d}-{s:02d}",
                "end_date": f"{year}-{month:02d}-{e:02d}",
            }
            for s, e in seg_ranges
        ]
        is_contiguous = len(date_segments) == 1
        seg_parts = [
            seg["start_date"] if seg["start_date"] == seg["end_date"]
            else f"{seg['start_date']} to {seg['end_date']}"
            for seg in date_segments
        ]
        date_label = (
            f"{seg_parts[0]} ({rem_days}d)"
            if is_contiguous
            else f"{' & '.join(seg_parts)} ({rem_days} non-contiguous days)"
        )

        rem_files = max(0, min(rem_days, viirs_days_month - int_files_total))
        rem_d = viirs_d_month - int_d_total
        rem_o = viirs_o_month - int_o_total
        if paired_eligible:
            if rem_files != rem_days or rem_d < -1e-6 or rem_o <= 0 or rem_d > rem_o + 1e-6:
                raise ValueError(
                    f"Exact in-month remainder invariant failed for {case['case_id']}: "
                    f"rem_days={rem_days}, rem_files={rem_files}, rem_d={rem_d}, rem_o={rem_o}"
                )
        rem_d = max(0.0, rem_d)
        rem_o = max(0.0, rem_o)
        if rem_files == rem_days and rem_o > 0 and (not paired_eligible or float(cov.get("viirs_processed_coverage", 1.0)) >= 0.99):
            rem_status = "recorded"
        elif rem_files > 0 and rem_o > 0:
            rem_status = "partially_recorded"
        else:
            rem_status = "genuinely_unavailable"
        blocks.append({
            "block_id": f"{year}-{month:02d}-edge",
            "kind": "boundary_remainder",
            "start_date": date_segments[0]["start_date"],
            "end_date": date_segments[-1]["end_date"],
            "date_segments": date_segments,
            "is_contiguous": is_contiguous,
            "date_label": date_label,
            "days_in_period": rem_days,
            "days_with_file": rem_files,
            "status": rem_status,
            "viirs_d": round(rem_d, 3),
            "viirs_o": round(rem_o, 3),
            "viirs_rate": round(1000.0 * rem_d / rem_o, 6) if rem_o > 0 else None,
        })

    active_indices = [i for i, b in enumerate(blocks) if b["status"] in ("recorded", "partially_recorded")]
    recorded_indices = [i for i, b in enumerate(blocks) if b["status"] == "recorded"]
    partial_indices = [i for i, b in enumerate(blocks) if b["status"] == "partially_recorded"]
    unavailable_indices = [i for i, b in enumerate(blocks) if b["status"] == "genuinely_unavailable"]
    n_rec = len(recorded_indices)

    def _eval_subset(idxs: Sequence[int]) -> dict[str, Any]:
        d_sum = sum(blocks[i]["viirs_d"] for i in idxs)
        o_sum = sum(blocks[i]["viirs_o"] for i in idxs)
        days_sum = sum(blocks[i]["days_with_file"] for i in idxs)
        return evaluate_counterfactual_state(
            viirs_d=d_sum,
            viirs_o=o_sum,
            days_observed=days_sum,
            days_in_period=days_in_month,
            footprint_cells=fp,
            month=month,
            baseline_rate=baseline,
            tau=tau,
            region_spec=region_spec,
            seasonal_factor=seasonal_factor,
            aqua_full_target_rate=aqua_target,
        )

    full_state = _eval_subset(active_indices) if active_indices else None
    published_label = case["predictions"]["residual_ai"]["label"]
    published_is_directional = bool(paired_eligible and published_label in ("increase", "decrease"))

    # Enforce exact 0-hidden-block parity for every complete open month
    if paired_eligible:
        if n_rec != len(blocks) or full_state is None:
            raise ValueError(f"Complete month {case['case_id']} unexpectedly has unavailable partition blocks")
        if full_state["methods"]["residual_ai"]["label"] != published_label:
            raise ValueError(
                f"0-hidden parity failed for {case['case_id']}: "
                f"{full_state['methods']['residual_ai']['label']} != {published_label}"
            )

    k_star_blocks: int | None = None
    d_star_days: int | None = None
    d_star_block_ids: list[str] = []
    stability_1b: float | None = None
    stability_2b: float | None = None
    influential_block: dict[str, Any] | None = None

    if len(active_indices) >= 2 and full_state is not None:
        anchor_label = published_label if published_is_directional else full_state["methods"]["residual_ai"]["label"]
        anchor_effect = float(full_state["methods"]["residual_ai"]["effect"])

        best_shift = -1.0
        drop1_preserved = 0
        for drop_i in active_indices:
            kept = [i for i in active_indices if i != drop_i]
            st = _eval_subset(kept)
            lbl = st["methods"]["residual_ai"]["label"]
            eff = float(st["methods"]["residual_ai"]["effect"])
            shift = abs(eff - anchor_effect)
            if lbl == anchor_label:
                drop1_preserved += 1
            if shift > best_shift:
                best_shift = shift
                influential_block = {
                    "block_id": blocks[drop_i]["block_id"],
                    "kind": blocks[drop_i]["kind"],
                    "days": blocks[drop_i]["days_with_file"],
                    "start_date": blocks[drop_i]["start_date"],
                    "end_date": blocks[drop_i]["end_date"],
                    "date_label": blocks[drop_i]["date_label"],
                    "is_contiguous": blocks[drop_i]["is_contiguous"],
                    "effect_shift_on_removal": round(shift, 6),
                    "verdict_without_block": lbl,
                }

        if published_is_directional:
            stability_1b = round(100.0 * drop1_preserved / n_rec, 1)
            for k in range(1, n_rec):
                combos = list(itertools.combinations(recorded_indices, k))
                preserved = 0
                for dropped in combos:
                    kept = [i for i in recorded_indices if i not in dropped]
                    if _eval_subset(kept)["methods"]["residual_ai"]["label"] == anchor_label:
                        preserved += 1
                    else:
                        dropped_days = sum(blocks[i]["days_in_period"] for i in dropped)
                        ids = sorted(blocks[i]["block_id"] for i in dropped)
                        if d_star_days is None or (dropped_days, ids) < (d_star_days, d_star_block_ids):
                            d_star_days, d_star_block_ids = dropped_days, ids
                if k == 2:
                    stability_2b = round(100.0 * preserved / len(combos), 1)
                if preserved < len(combos) and k_star_blocks is None:
                    k_star_blocks = k

    return {
        "case_id": case["case_id"],
        "region_id": rid,
        "region_name": case["region_name"],
        "period_label": case["period_label"],
        "year": year,
        "month": month,
        "days_in_month": days_in_month,
        "viirs_days_with_file": viirs_days_month,
        "aqua_days_with_file": int(cov["aqua_days_with_file"]),
        "paired_comparison_eligible": paired_eligible,
        "ineligible_reason_plain": _ineligible_reason_plain(cov, paired_eligible),
        "aqua_baseline_rate": round(baseline, 6),
        "aqua_target_rate": round(float(aqua_target), 6) if aqua_target is not None else None,
        "aqua_reference_label": case["reference_aqua_to_aqua"]["label"],
        "published_ai_label": published_label,
        "published_ai_effect": round(float(case["predictions"]["residual_ai"]["effect"]), 6)
        if case["predictions"]["residual_ai"]["effect"] is not None else None,
        "published_ai_sigma": round(float(case["predictions"]["residual_ai"]["sigma_hat"]), 6)
        if case["predictions"]["residual_ai"].get("sigma_hat") is not None else None,
        "seasonal_factor": round(seasonal_factor, 6),
        "practical_margin_tau": tau,
        "recorded_blocks_count": n_rec,
        "partial_blocks_count": len(partial_indices),
        "unavailable_blocks_count": len(unavailable_indices),
        "k_star_blocks": k_star_blocks,
        "d_star_days": d_star_days,
        "stability_1_block_drop_pct": stability_1b,
        "stability_2_block_drop_pct": stability_2b,
        "d_star_block_ids": d_star_block_ids,
        "most_influential_block": influential_block,
        "blocks": blocks,
    }
