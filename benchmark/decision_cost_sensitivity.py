"""Dimensionless decision-cost sensitivity analysis for selective wildfire trend reporting.

Evaluates the exact trade-off between false/unsupported directional claims and withheld/missed
decisive Aqua trends across relative penalty ratios λ = cost(false or unsupported claim) /
cost(withheld or missed real trend) without assigning invented financial or societal values.

Covers both:
  - Open benchmark (72 paired-eligible 2022–2025 California & British Columbia months)
  - Frozen sealed one-shot holdout (46 paired-eligible 2020–2021 months)
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
BENCHMARK_PATH = ROOT / "frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json"
SEALED_PATH = ROOT / "eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json"
FRONTEND_OUT = ROOT / "frontend/src/content/decisionCostSensitivity.json"

RATIOS: tuple[float, ...] = (0.5, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0)


def _extract_counts(confusion: dict[str, Any]) -> dict[str, int]:
    rev = int(confusion["opposite_direction_reversals"])
    unsup = int(confusion["unsupported_directional_claims"])
    missed = int(confusion["missed_changes"])
    abstain_dec = int(confusion["abstentions_on_decisive_ref"])
    return {
        "correct_directional": int(confusion["correct_directional"]),
        "opposite_direction_reversals": rev,
        "unsupported_directional_claims": unsup,
        "false_or_unsupported": rev + unsup,
        "missed_changes": missed,
        "abstentions_on_decisive_ref": abstain_dec,
        "withheld_or_missed_real": missed + abstain_dec,
    }


def _crossover_lambda(ref_counts: dict[str, int], other_counts: dict[str, int]) -> float | None:
    """Exact λ* where ref_counts has lower loss than other_counts for all λ > λ*.

    L(ref) < L(other) <=> (F_other - F_ref) * λ > (M_ref - M_other).
    Returns None if other has <= false errors than ref (so ref never overtakes via high λ).
    """
    df = other_counts["false_or_unsupported"] - ref_counts["false_or_unsupported"]
    dm = ref_counts["withheld_or_missed_real"] - other_counts["withheld_or_missed_real"]
    if df <= 0:
        return None
    if dm <= 0:
        return 0.0
    return round(dm / df, 4)


def _sweep_split(name: str, n_months: int, methods: dict[str, tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    counts_by_method: dict[str, dict[str, Any]] = {}
    for key, (label, conf) in methods.items():
        c = _extract_counts(conf)
        counts_by_method[key] = {"method": key, "label": label, **c}

    sweep = []
    for lam in RATIOS:
        losses = {}
        for key, c in counts_by_method.items():
            loss = round(lam * c["false_or_unsupported"] + c["withheld_or_missed_real"], 4)
            strict_loss = round(
                lam * (2 * c["opposite_direction_reversals"] + c["unsupported_directional_claims"])
                + c["withheld_or_missed_real"],
                4,
            )
            losses[key] = {"loss": loss, "loss_2x_reversal": strict_loss}
        best_val = min(v["loss"] for v in losses.values())
        winners = [k for k, v in losses.items() if abs(v["loss"] - best_val) <= 1e-9]
        sweep.append({
            "lambda_false_to_withheld": lam,
            "losses": losses,
            "lowest_loss": best_val,
            "winning_methods": winners,
        })

    ai_c = counts_by_method["residual_ai_gated"]
    crossovers = {
        key: _crossover_lambda(ai_c, c)
        for key, c in counts_by_method.items()
        if key != "residual_ai_gated"
    }

    return {
        "split": name,
        "n_eligible_months": n_months,
        "methods": list(counts_by_method.values()),
        "crossover_lambda_for_residual_ai_gated": crossovers,
        "sweep": sweep,
    }


def analyze() -> dict[str, Any]:
    bench = json.loads(BENCHMARK_PATH.read_text(encoding="utf-8"))
    sealed = json.loads(SEALED_PATH.read_text(encoding="utf-8"))

    om = bench["scores_eligible_paired_2022_2025"]["methods"]
    open_split = _sweep_split(
        "open_2022_2025_eligible_72",
        72,
        {
            "raw_handover": ("Raw VIIRS (A)", om["baseline_a_raw_handover"]["confusion_breakdown"]),
            "stage_a_point": ("Single-factor a_H (B)", om["baseline_b_point_a_h"]["confusion_breakdown"]),
            "seasonal_ratio": ("Seasonal ratio", om["baseline_seasonal_ratio"]["confusion_breakdown"]),
            "residual_ablation_gated": ("a_H + OOF gate (ablation)", om["baseline_e_residual_ablation"]["confusion_breakdown"]),
            "residual_ai_gated": ("Residual AI + OOF gate (E)", om["baseline_e_residual_ai"]["confusion_breakdown"]),
        },
    )

    sealed_split = _sweep_split(
        "sealed_2020_2021_eligible_46",
        46,
        {
            "raw_handover": ("Raw VIIRS (A)", sealed["baseline_a_raw_handover"]["confusion_breakdown"]),
            "stage_a_point": ("Single-factor a_H (B)", sealed["baseline_b_point_a_h"]["confusion_breakdown"]),
            "stage_a_audit": ("Stage A finite audit (D)", sealed["baseline_d_stage_a_finite_audit"]["confusion_breakdown"]),
            "residual_ablation_gated": ("a_H + OOF gate (ablation)", sealed["baseline_e_residual_ablation"]["confusion_breakdown"]),
            "residual_ai_gated": ("Residual AI + OOF gate (E)", sealed["baseline_e_residual_ai"]["confusion_breakdown"]),
        },
    )

    return {
        "scope": "Dimensionless decision-cost sensitivity across relative error weights λ = cost(false/unsupported directional claim) / cost(withheld or missed real Aqua trend). No invented monetary or societal weights.",
        "formula": "L(m; λ) = λ * (reversals + unsupported_claims) + 1 * (missed_changes + withheld_decisive_trends)",
        "reporting_regimes": [
            {
                "regime": "Exploratory screening (λ ≤ 1)",
                "priority": "Maximize directional recall; tolerate occasional unsupported flags for manual triage.",
                "favored_open": "Single-factor a_H / Raw VIIRS",
                "favored_sealed": "Single-factor a_H / Raw VIIRS",
            },
            {
                "regime": "Balanced technical review (λ ≈ 2–3)",
                "priority": "Penalize false directional claims 2–3× more than withholding an uncertain month.",
                "favored_open": "Residual AI + OOF gate (crossover λ* = 1.67 vs a_H/Raw, 2.00 vs Seasonal)",
                "favored_sealed": "a_H + OOF gate (L = 5) ahead of Residual AI + OOF gate (L = 6); both beat unguarded Stage A for λ > 1.25",
            },
            {
                "regime": "Public environmental bulletin (λ ≥ 5)",
                "priority": "Zero tolerance for publishing an unsupported or reversed satellite trend headline.",
                "favored_open": "Residual AI + OOF gate (0 false claims; L = 10 flat across all λ)",
                "favored_sealed": "Gated reporting (0 false claims: a_H + gate L = 5, Residual AI + gate L = 6; unguarded Stage A reaches L = 21 at λ = 5)",
            },
        ],
        "open_72": open_split,
        "sealed_46": sealed_split,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Compute dimensionless decision-cost sensitivity analysis.")
    parser.add_argument("--write-frontend", action="store_true", help="Write frontend/src/content/decisionCostSensitivity.json")
    args = parser.parse_args()
    out = analyze()
    if args.write_frontend:
        FRONTEND_OUT.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "open_crossovers": out["open_72"]["crossover_lambda_for_residual_ai_gated"],
        "sealed_crossovers": out["sealed_46"]["crossover_lambda_for_residual_ai_gated"],
        "open_sweep_winners": {r["lambda_false_to_withheld"]: r["winning_methods"] for r in out["open_72"]["sweep"]},
        "sealed_sweep_winners": {r["lambda_false_to_withheld"]: r["winning_methods"] for r in out["sealed_46"]["sweep"]},
    }, indent=2))


if __name__ == "__main__":
    main()
