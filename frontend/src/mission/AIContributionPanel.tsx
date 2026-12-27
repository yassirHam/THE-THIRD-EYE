import { useMemo, useState } from 'react'
import type { BenchmarkCase } from './benchmarkLoader'
import decisionCost from '../content/decisionCostSensitivity.json'
import fragility from '../content/fragilityValidation.json'

const SHORT_DIR: Record<string, string> = {
  increase: '↑ Rise',
  decrease: '↓ Fall',
  within_margin: 'Within margin',
  insufficient_evidence: '⊘ Withheld',
  unavailable: '⊘ N/A',
}

const LAMBDA_STOPS = [0.5, 1, 1.5, 2, 3, 5, 10, 20] as const

interface Props {
  cases: BenchmarkCase[]
  onInspectCase: (caseId: string) => void
}

export default function AIContributionPanel({ cases, onInspectCase }: Props) {
  const [lambdaIdx, setLambdaIdx] = useState(3) // default λ = 2.0 (balanced review / bulletin crossover)
  const [costSplit, setCostSplit] = useState<'open_72' | 'sealed_46'>('open_72')
  const lam = LAMBDA_STOPS[lambdaIdx]

  const scenarioRows = useMemo(() => {
    const byId = new Map(cases.map((c) => [c.case_id, c]))
    const specs: Array<{ id: string; scenario: string; takeaway: string }> = [
      {
        id: 'GAUL-826:2022-11',
        scenario: 'Residual AI withholds a reversed call',
        takeaway: 'Single-factor calibration indicated an increase while Aqua fell. Residual AI stayed inside ±0.01 and withheld the call.',
      },
      {
        id: 'GAUL-3218:2022-01',
        scenario: 'Simpler calibration answers, AI withholds',
        takeaway: 'Single-factor a_H matched Aqua’s Decrease while Residual AI held back inside its error margin (coverage cost).',
      },
      {
        id: 'GAUL-826:2022-09',
        scenario: 'Both calibrated methods recover a missed change',
        takeaway: 'The raw change fell within ±0.01. Both calibrated methods recovered the increase Aqua recorded.',
      },
      {
        id: 'GAUL-3218:2024-07',
        scenario: 'Missing days break Raw before calibration',
        takeaway: 'Raw VIIRS suggested a decrease across 20 observed days. Aqua rose across 31 days. The incomplete calendar blocked publication.',
      },
    ]
    return specs
      .map((s) => ({ ...s, rec: byId.get(s.id) ?? null }))
      .filter((x): x is typeof x & { rec: BenchmarkCase } => x.rec !== null)
  }, [cases])

  const activeCostSplit = decisionCost[costSplit]
  const activeSweepRow = activeCostSplit.sweep.find((r) => r.lambda_false_to_withheld === lam) ?? activeCostSplit.sweep[3]
  const activeFragOv = fragility.matched_slack_overlap
  const frag1Blk = fragility.predictor_comparison.find((p) => p.predictor === 'fragility_1blk_instability')
  const fragSlack = fragility.predictor_comparison.find((p) => p.predictor === 'narrow_margin_slack')
  const fragSigma = fragility.predictor_comparison.find((p) => p.predictor === 'model_uncertainty_sigma')

  return (
    <div className="res-panel ai-contrib">
      {/* 3-Question Honest Breakdown */}
      <div className="ai-contrib__triad">
        <div>
          <span className="ai-contrib__kicker">1 · Numerical estimation</span>
          <strong>−10.3% sealed MAE (0.01910 vs 0.02128)</strong>
          <p>
            Residual AI lowers all-46 sealed rate error and all-72 open error (0.00909 vs 0.00952 a_H), though omitting 2022 reverses the small open pooled advantage.
          </p>
        </div>
        <div>
          <span className="ai-contrib__kicker">2 · Uncertainty gating</span>
          <strong>0 reversals · 0 unsupported claims</strong>
          <p>
            The out-of-fold error gate plus strict daily completeness produced no unsupported directions in the open (72) and sealed (46) evaluations.
          </p>
        </div>
        <div>
          <span className="ai-contrib__kicker">3 · Where simpler methods win</span>
          <strong>26 vs 25 sealed directions · raw VIIRS led in 24/41 V1 city boxes</strong>
          <p>
            Removing the learned residual kept 1 more sealed direction (26/31 vs 25/31) and slightly lower MAE on the 38 open issued cases (0.01183 vs 0.01225).
          </p>
        </div>
      </div>

      {/* Interactive 4-Scenario Verified Case Matrix */}
      <details className="res-drawer" name="ai-evidence">
        <summary>Compare four individual cases</summary>
      <div className="ai-contrib__block">
        <h3 className="res-subblock__title">Verified paired cases: where learning helps, costs coverage, or ties</h3>
        <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Paired AI versus calibration scenario matrix">
          <table className="ms__table ms__table--wraplast">
            <thead>
              <tr>
                <th>Scenario (verified NASA month)</th>
                <th>Raw VIIRS</th>
                <th>Single-factor a_H</th>
                <th>Residual AI + gate</th>
                <th>Aqua ref</th>
                <th>What happened</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {scenarioRows.map(({ id, scenario, takeaway, rec }) => {
                const rawLbl = rec.predictions.raw_handover.label
                const ahLbl = rec.predictions.stage_a_point.label
                const aiLbl = rec.paired_comparison_eligible ? rec.predictions.residual_ai.label : 'insufficient_evidence'
                const refLbl = rec.reference_aqua_to_aqua.label
                return (
                  <tr key={id}>
                    <td>
                      <strong>{scenario}</strong>
                      <div className="ai-contrib__subid">{rec.region_name} · {rec.period_label}</div>
                    </td>
                    <td className={rec.flags.raw_wrong_direction ? 'is-bad' : ''}>{SHORT_DIR[rawLbl] ?? rawLbl}</td>
                    <td className={rec.flags.stage_a_wrong_direction ? 'is-bad' : ''}>{SHORT_DIR[ahLbl] ?? ahLbl}</td>
                    <td className={aiLbl === refLbl ? 'is-good' : ''}><strong>{SHORT_DIR[aiLbl] ?? aiLbl}</strong></td>
                    <td>{SHORT_DIR[refLbl] ?? refLbl}</td>
                    <td>{takeaway}</td>
                    <td>
                      <button type="button" className="chip chip--quiet" onClick={() => onInspectCase(id)}>
                        Inspect →
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      </details>

      {/* Dimensionless Decision-Cost Sensitivity (P2) */}
      <details className="res-drawer" name="ai-evidence">
        <summary>Explore the cost of withholding a call</summary>
      <div className="ai-contrib__block ai-contrib__block--ruled">
        <div className="ms__headrow">
          <div>
            <h3 className="res-subblock__title">Consequences of abstention: dimensionless decision-cost sensitivity</h3>
            <p className="ms__sub" style={{ margin: '4px 0 0' }}>
              Relative penalty ratio λ = cost(false/unsupported claim) / cost(withheld Aqua change). No monetary or invented societal weights.
            </p>
          </div>
          <div className="ms__toggle" role="group" aria-label="Decision-cost split">
            <button type="button" className={`ms__tbtn ${costSplit === 'open_72' ? 'is-viirs' : ''}`} onClick={() => setCostSplit('open_72')}>
              Open 72 (2022–2025)
            </button>
            <button type="button" className={`ms__tbtn ${costSplit === 'sealed_46' ? 'is-modis' : ''}`} onClick={() => setCostSplit('sealed_46')}>
              Sealed 46 (2020–2021)
            </button>
          </div>
        </div>

        <div className="ai-contrib__sliderrow">
          <label htmlFor="ai-lambda-slider">
            Relative penalty for a false headline (λ): <strong>{lam}×</strong> a withheld Aqua change
            <span className="ai-contrib__regime">
              {lam <= 1 ? ' · Exploratory screening' : lam <= 3 ? ' · Balanced technical review' : ' · Public environmental bulletin'}
            </span>
          </label>
          <input
            id="ai-lambda-slider"
            type="range"
            min={0}
            max={LAMBDA_STOPS.length - 1}
            step={1}
            value={lambdaIdx}
            onChange={(e) => setLambdaIdx(Number(e.target.value))}
          />
          <div className="ai-contrib__stops" aria-hidden="true">
            {LAMBDA_STOPS.map((v) => <span key={v}>{v}×</span>)}
          </div>
        </div>

        <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Decision-cost sensitivity table">
          <table className="ms__table">
            <thead>
              <tr>
                <th>Method ({activeCostSplit.n_eligible_months} eligible months)</th>
                <th>False / unsupported</th>
                <th>Withheld / missed</th>
                <th>Total loss L(λ={lam})</th>
                <th>Loss (2× reversals)</th>
              </tr>
            </thead>
            <tbody>
              {activeCostSplit.methods.map((m) => {
                const entry = activeSweepRow.losses[m.method as keyof typeof activeSweepRow.losses]
                const isWinner = activeSweepRow.winning_methods.includes(m.method)
                return (
                  <tr key={m.method} className={isWinner ? 'is-hi' : ''}>
                    <td><strong>{m.label}</strong></td>
                    <td className={m.false_or_unsupported > 0 ? 'is-bad' : 'is-good'}>{m.false_or_unsupported}</td>
                    <td>{m.withheld_or_missed_real}</td>
                    <td><strong>{entry.loss.toFixed(1)}</strong>{isWinner ? ' (lowest)' : ''}</td>
                    <td>{entry.loss_2x_reversal.toFixed(1)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="ms__note">
          The gated AI has lower loss than ungated single-factor calibration above λ = 5/3 on the open benchmark and above λ = 1.25 on the sealed holdout. At λ = 2 it ties the seasonal method on open data and raw VIIRS on sealed data. Gated single-factor calibration withholds one fewer sealed change than AI.
        </p>
      </div>
      </details>

      {/* Exploratory Counterfactual Fragility Validation (P1) */}
      <details className="res-drawer" name="ai-evidence">
        <summary>How sensitive are calls to missing weeks?</summary>
      <div className="ai-contrib__block ai-contrib__block--ruled">
        <h3 className="res-subblock__title">Exploratory fragility validation: does block fragility add signal beyond σ &amp; slack?</h3>
        <p className="ms__sub" style={{ margin: 0 }}>
          Across all {fragility.n_issued_months} AI-issued open months ({fragility.n_collapsing_under_2blk} collapsing under 2-block outages), counterfactual 1-block instability anticipates multi-block outage collapse (<strong>ROC-AUC {frag1Blk?.auc_predicting_2blk_collapse?.toFixed(4)}</strong>, ρ = {frag1Blk?.spearman_vs_2blk_instability?.toFixed(4)}) ahead of scalar threshold slack (AUC {fragSlack?.auc_predicting_2blk_collapse?.toFixed(4)}) and σ (AUC {fragSigma?.auc_predicting_2blk_collapse?.toFixed(4)}). Using a shared slack ceiling, without matching the groups (≤ {activeFragOv.slack_overlap_ceiling.toFixed(3)}), the {activeFragOv.k1_months_in_overlap} fragile (k* = 1) months show <strong>6.3×</strong> larger 2-block outage error amplification (+{activeFragOv.k1_mean_2blk_error_amplification.toFixed(5)} vs +{activeFragOv.non_k1_overlap_mean_2blk_error_amplification?.toFixed(5)}) and higher peak-block concentration ({(activeFragOv.k1_mean_peak_block_share * 100).toFixed(1)}% vs {((activeFragOv.non_k1_overlap_mean_peak_block_share ?? 0) * 100).toFixed(1)}%). Conversely, on complete-calendar full-month absolute error, σ is the strongest predictor (ρ = +{fragSigma?.spearman_vs_full_month_abs_error?.toFixed(4)}) while fragility has near-zero correlation (ρ = {frag1Blk?.spearman_vs_full_month_abs_error?.toFixed(4)}). Confirmatory testing requires untouched data.
        </p>
      </div>
      </details>
    </div>
  )
}
