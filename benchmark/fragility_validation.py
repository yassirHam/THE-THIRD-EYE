"""Exploratory validation of counterfactual block fragility (k*, d*, 1-block stability)
against outage deterioration and full-month rate errors across all 38 AI-issued open months.

Compares four candidate predictors derived from published NASA observations without
modifying any frozen model or touching sealed 2020–2021 holdout inputs:
  1. Margin distance above decision gate: |Δ| - (τ + σ)
  2. Estimated out-of-fold uncertainty scale: σ
  3. Usable clear-sky observation completeness: viirs_usable_fraction
  4. Counterfactual block fragility: 1-block drop instability (100 - stability_1_block_drop_pct),
     minimum destabilizing days d*, and intra-month peak-block concentration.

All analyses are explicitly labeled exploratory on previously examined 2022–2025 open months;
confirmatory validation requires a preregistered evaluation on untouched observations.
"""

from __future__ import annotations

import argparse
import itertools
import json
import math
import sys
from pathlib import Path
from statistics import mean
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from science.methods.counterfactual_evidence import FOOTPRINT_CELLS, evaluate_counterfactual_state

BENCHMARK_PATH = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
CF_PATH = ROOT / "frontend/src/content/counterfactualEvidence.json"
MODEL_PATH = ROOT / "benchmark/residual_model.json"
FRONTEND_OUT = ROOT / "frontend/src/content/fragilityValidation.json"


def _ranks(values: list[float]) -> list[float]:
    indexed = sorted(enumerate(values), key=lambda x: x[1])
    out = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            out[indexed[k][0]] = avg_rank
        i = j + 1
    return out


def spearman_rho(xs: list[float], ys: list[float]) -> float | None:
    if len(xs) != len(ys) or len(xs) < 3:
        return None
    rx = _ranks(xs)
    ry = _ranks(ys)
    mx = mean(rx)
    my = mean(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den_x = math.sqrt(sum((a - mx) ** 2 for a in rx))
    den_y = math.sqrt(sum((b - my) ** 2 for b in ry))
    if den_x <= 1e-12 or den_y <= 1e-12:
        return None
    return round(num / (den_x * den_y), 4)


def roc_auc(scores: list[float], labels: list[bool]) -> float | None:
    pos = [s for s, y in zip(scores, labels) if y]
    neg = [s for s, y in zip(scores, labels) if not y]
    if not pos or not neg:
        return None
    wins = 0.0
    for p in pos:
        for n in neg:
            if p > n:
                wins += 1.0
            elif p == n:
                wins += 0.5
    return round(wins / (len(pos) * len(neg)), 4)


def analyze() -> dict[str, Any]:
    bench = json.loads(BENCHMARK_PATH.read_text(encoding="utf-8"))
    cf = json.loads(CF_PATH.read_text(encoding="utf-8"))
    models = json.loads(MODEL_PATH.read_text(encoding="utf-8"))["by_region"]

    case_by_id = {c["case_id"]: c for c in bench["cases"] if c["split"] == "open_applicability_2022_2025"}
    rows: list[dict[str, Any]] = []

    for m in cf["months"]:
        if not m["paired_comparison_eligible"] or m["published_ai_label"] not in ("increase", "decrease"):
            continue
        cid = m["case_id"]
        c = case_by_id[cid]
        obs = c["observations"]
        ai = c["predictions"]["residual_ai"]
        rid = m["region_id"]
        fp = FOOTPRINT_CELLS[rid]
        blocks = m["blocks"]
        n_blk = len(blocks)

        full_rate = float(ai["target_rate"])
        aqua_rate = float(obs["aqua_target_rate"])
        full_abs_err = abs(full_rate - aqua_rate)
        eff = float(ai["effect"])
        sigma = float(ai["sigma_hat"])
        gate = float(m["practical_margin_tau"]) + sigma
        margin_slack = abs(eff) - gate
        usable_frac = float(obs["viirs_target_o"]) / (float(m["days_in_month"]) * float(fp))
        total_d = sum(float(b["viirs_d"]) for b in blocks)
        max_block_d_share = (max(float(b["viirs_d"]) for b in blocks) / total_d) if total_d > 0 else 0.0

        # Evaluate 1-block and 2-block realistic outage deterioration vs full-month Aqua rate
        drop1_abs_errs: list[float] = []
        drop2_abs_errs: list[float] = []
        drop2_collapsed = 0
        drop2_total = 0

        for k in (1, 2):
            for dropped in itertools.combinations(range(n_blk), k):
                kept = [blocks[i] for i in range(n_blk) if i not in dropped]
                if not kept:
                    continue
                st = evaluate_counterfactual_state(
                    viirs_d=sum(b["viirs_d"] for b in kept),
                    viirs_o=sum(b["viirs_o"] for b in kept),
                    days_observed=sum(b["days_with_file"] for b in kept),
                    days_in_period=m["days_in_month"],
                    footprint_cells=fp,
                    month=m["month"],
                    baseline_rate=m["aqua_baseline_rate"],
                    tau=m["practical_margin_tau"],
                    region_spec=models[rid],
                    seasonal_factor=m["seasonal_factor"],
                    aqua_full_target_rate=aqua_rate,
                )
                ai_sub = st["methods"]["residual_ai"]
                err_sub = abs(float(ai_sub["rate"]) - aqua_rate)
                if k == 1:
                    drop1_abs_errs.append(err_sub)
                else:
                    drop2_abs_errs.append(err_sub)
                    drop2_total += 1
                    if ai_sub["label"] != m["published_ai_label"]:
                        drop2_collapsed += 1

        mean_drop1_err = mean(drop1_abs_errs)
        max_drop1_err = max(drop1_abs_errs)
        mean_drop2_err = mean(drop2_abs_errs)
        err_amplification_2blk = mean_drop2_err - full_abs_err
        drop1_instability = 100.0 - float(m["stability_1_block_drop_pct"])
        drop2_instability = 100.0 * drop2_collapsed / drop2_total if drop2_total else 0.0
        d_star = m["d_star_days"]
        fragility_score = (1.0 / float(d_star)) if d_star is not None else 0.0

        rows.append({
            "case_id": cid,
            "region_name": m["region_name"],
            "period_label": m["period_label"],
            "published_ai_label": m["published_ai_label"],
            "k_star_blocks": m["k_star_blocks"],
            "d_star_days": d_star,
            "margin_slack": round(margin_slack, 6),
            "sigma": round(sigma, 6),
            "usable_fraction": round(usable_frac, 6),
            "max_block_d_share": round(max_block_d_share, 4),
            "drop1_instability_pct": round(drop1_instability, 1),
            "drop2_instability_pct": round(drop2_instability, 1),
            "collapses_under_2blk": drop2_collapsed > 0,
            "fragility_inv_d_star": round(fragility_score, 6),
            "full_abs_error_vs_aqua": round(full_abs_err, 6),
            "mean_drop1_abs_error": round(mean_drop1_err, 6),
            "max_drop1_abs_error": round(max_drop1_err, 6),
            "mean_drop2_abs_error": round(mean_drop2_err, 6),
            "error_amplification_2blk": round(err_amplification_2blk, 6),
        })

    # Predictors oriented so HIGHER value = HIGHER predicted vulnerability/error
    predictors = {
        "narrow_margin_slack": ("Narrow threshold slack (−(|Δ| − gate))", [-r["margin_slack"] for r in rows]),
        "model_uncertainty_sigma": ("Estimated model uncertainty (σ)", [r["sigma"] for r in rows]),
        "coverage_gap": ("Usable observation gap (1 − usable_fraction)", [1.0 - r["usable_fraction"] for r in rows]),
        "fragility_1blk_instability": ("Counterfactual 1-block drop instability (%)", [r["drop1_instability_pct"] for r in rows]),
        "fragility_inv_d_star": ("Counterfactual fragility (1 / d* days)", [r["fragility_inv_d_star"] for r in rows]),
        "intra_month_concentration": ("Peak-block detection concentration", [r["max_block_d_share"] for r in rows]),
    }

    y_drop2_rate = [r["drop2_instability_pct"] for r in rows]
    y_drop2_bin = [r["collapses_under_2blk"] for r in rows]
    y_full_err = [r["full_abs_error_vs_aqua"] for r in rows]
    y_err_amp = [r["error_amplification_2blk"] for r in rows]

    predictor_metrics: list[dict[str, Any]] = []
    for key, (label, vals) in predictors.items():
        predictor_metrics.append({
            "predictor": key,
            "label": label,
            "auc_predicting_2blk_collapse": roc_auc(vals, y_drop2_bin),
            "spearman_vs_2blk_instability": spearman_rho(vals, y_drop2_rate),
            "spearman_vs_2blk_error_amplification": spearman_rho(vals, y_err_amp),
            "spearman_vs_full_month_abs_error": spearman_rho(vals, y_full_err),
            "spearman_with_narrow_margin_slack": spearman_rho(vals, [-r["margin_slack"] for r in rows]),
        })

    # Group comparison: k* = 1 fragile (n=10) vs k* >= 2 (n=7) vs all-subsets-hold (n=21)
    def _group_summary(subset: list[dict[str, Any]], label: str) -> dict[str, Any]:
        return {
            "group": label,
            "n_months": len(subset),
            "mean_margin_slack": round(mean(r["margin_slack"] for r in subset), 5),
            "mean_sigma": round(mean(r["sigma"] for r in subset), 5),
            "mean_peak_block_share": round(mean(r["max_block_d_share"] for r in subset), 4),
            "mean_full_abs_error": round(mean(r["full_abs_error_vs_aqua"] for r in subset), 5),
            "mean_2blk_abs_error": round(mean(r["mean_drop2_abs_error"] for r in subset), 5),
            "mean_2blk_error_amplification": round(mean(r["error_amplification_2blk"] for r in subset), 5),
            "pct_collapsing_under_2blk": round(100.0 * sum(r["collapses_under_2blk"] for r in subset) / len(subset), 1),
        }

    k1_rows = [r for r in rows if r["k_star_blocks"] == 1]
    k2p_rows = [r for r in rows if r["k_star_blocks"] is not None and r["k_star_blocks"] >= 2]
    hold_rows = [r for r in rows if r["k_star_blocks"] is None]

    # The legacy matched_slack_overlap key denotes a shared upper cutoff only. No pair matching.
    k1_max_slack = max(r["margin_slack"] for r in k1_rows)
    non_k1_overlap = [r for r in (k2p_rows + hold_rows) if r["margin_slack"] <= k1_max_slack]
    matched_slack_examples = {
        "slack_overlap_ceiling": round(k1_max_slack, 5),
        "k1_months_in_overlap": len(k1_rows),
        "non_k1_months_in_overlap": len(non_k1_overlap),
        "k1_mean_peak_block_share": round(mean(r["max_block_d_share"] for r in k1_rows), 4),
        "non_k1_overlap_mean_peak_block_share": round(mean(r["max_block_d_share"] for r in non_k1_overlap), 4) if non_k1_overlap else None,
        "k1_mean_2blk_error_amplification": round(mean(r["error_amplification_2blk"] for r in k1_rows), 5),
        "non_k1_overlap_mean_2blk_error_amplification": round(mean(r["error_amplification_2blk"] for r in non_k1_overlap), 5) if non_k1_overlap else None,
        "example_k1_high_slack": max(k1_rows, key=lambda r: r["margin_slack"]),
        "example_resilient_low_slack": min(non_k1_overlap, key=lambda r: r["margin_slack"]) if non_k1_overlap else None,
    }

    return {
        "scope": "Exploratory validation across all 38 AI-issued open-benchmark months (2022–2025, California & British Columbia). Confirmatory validation requires a preregistered protocol on untouched observations.",
        "n_issued_months": len(rows),
        "n_collapsing_under_2blk": sum(r["collapses_under_2blk"] for r in rows),
        "predictor_comparison": predictor_metrics,
        "tier_breakdown": [
            _group_summary(k1_rows, "Fragile at 1 lost block (k* = 1)"),
            _group_summary(k2p_rows, "Collapses at 2+ lost blocks (k* >= 2)"),
            _group_summary(hold_rows, "Survives every non-empty block subset"),
        ],
        "matched_slack_overlap": matched_slack_examples,
        "months": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate counterfactual fragility predictors on 38 issued open months.")
    parser.add_argument("--write-frontend", action="store_true", help="Write frontend/src/content/fragilityValidation.json")
    args = parser.parse_args()
    out = analyze()
    if args.write_frontend:
        FRONTEND_OUT.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "n_issued_months": out["n_issued_months"],
        "n_collapsing_under_2blk": out["n_collapsing_under_2blk"],
        "predictor_comparison": out["predictor_comparison"],
        "tier_breakdown": out["tier_breakdown"],
        "matched_slack_overlap": {
            k: v for k, v in out["matched_slack_overlap"].items()
            if not k.startswith("example_")
        },
    }, indent=2))


if __name__ == "__main__":
    main()
