# Exploratory Validation: Does Counterfactual Fragility Predict Outage Deterioration?

**Scope:** Exploratory analysis across all **38 AI-issued open-benchmark months** (`2022–2025`, California & British Columbia) using published NASA observations and frozen models (`benchmark/fragility_validation.py`, `frontend/src/content/fragilityValidation.json`). Confirmatory validation requires a preregistered protocol on untouched observations.

## Motivation

Scalar model uncertainty ($\sigma$) and distance above the decision gate ($|\Delta| - (\tau + \sigma)$) treat a month as an aggregated total. Counterfactual block fragility ($k^*$, $d^*$, 1-block drop instability) tests whether an issued verdict depends disproportionately on a single peak-fire calendar block.

## Predictor Comparison (`n = 38` Issued Open Months)

| Predictor (oriented: higher = more vulnerable) | ROC-AUC (2-blk collapse) | Spearman $\rho$ (2-blk instability) | Spearman $\rho$ (2-blk error amplification) | Spearman $\rho$ (full-month $\|err\|$) | $\rho$ vs narrow slack |
|---|---:|---:|---:|---:|---:|
| Counterfactual 1-block drop instability (%) | **0.9167** | **0.9146** | +0.2484 | −0.0792 | +0.5687 |
| Narrow threshold slack ($-(\lvert\Delta\rvert - \text{gate})$) | 0.8974 | +0.6440 | −0.3914 | −0.4402 | 1.0000 |
| Estimated model uncertainty ($\sigma$) | 0.5096 | +0.0623 | **+0.5328** | **+0.5728** | −0.3805 |
| Peak-block detection concentration | 0.5353 | +0.0982 | +0.3218 | +0.0441 | −0.0855 |
| Usable observation gap ($1 - \text{usable}$) | 0.4487 | −0.0887 | −0.1758 | +0.0537 | −0.0174 |

The $1/d^*$ score reaches AUC 1.0000 here, but its calculation already searches the two-block subsets used to define the outcome. We exclude it from the comparison. A collapse after removing one block does not guarantee collapse after a second removal. The one-block and two-block experiments reuse the same months and calendar blocks, so even their association measures sensitivity within this benchmark.

## Comparing months below a common slack ceiling

The largest slack among the 10 fragile months was 0.100839. Applying this upper limit to the other 28 months retained 19. Mean slack differed between the groups (0.02160 versus 0.04156). This exploratory comparison does not match individual months or adjust for that difference.

- **$k^* = 1$ fragile months (`n = 10`)**: mean 2-block absolute error amplification vs. Aqua = **`+0.02770`** (mean peak-block detection share **`46.8%`**, mean $\sigma = 0.01807$).
- **Non-$k^* = 1$ overlap months (`n = 19`)**: mean 2-block absolute error amplification vs. Aqua = **`+0.00442`** (mean peak-block detection share **`40.5%`**).

## Honest Complementary Roles

- **Complete-month rate error:** Estimated model uncertainty $\sigma$ predicts full-month absolute error against Aqua ($\rho = +0.5728$), whereas counterfactual block fragility does **not** ($\rho = -0.0792$).
- **Outage deterioration:** Counterfactual 1-block instability tracks two-block verdict instability ($\text{AUC} = 0.9167$, $\rho = +0.9146$) on these 38 months. Under the shared ceiling, mean error amplification was **6.3 times** as large in the fragile group. This comparison alone cannot establish predictive value beyond slack or uncertainty.

## Reproduce

```bash
python benchmark/fragility_validation.py --write-frontend
python -m pytest -q tests/test_fragility_validation.py
```
