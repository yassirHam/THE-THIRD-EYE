import { useMemo, useState } from 'react'
import evidence from '../content/counterfactualEvidence.json'
import './counterfactualSimulator.css'

type SimTab = 'weeks' | 'blocks'
type MethodKey = 'residual_ai' | 'a_h' | 'seasonal' | 'raw'
type RegionId = keyof typeof evidence.region_specs

const METHOD_LABELS: Record<MethodKey, string> = {
  residual_ai: 'Residual AI + gate',
  a_h: 'Single-factor (a_H)',
  seasonal: 'Seasonal ratio',
  raw: 'Raw VIIRS',
}

const VERDICT_LABELS: Record<string, string> = {
  increase: 'Increase',
  decrease: 'Decrease',
  within_margin: 'Within margin',
  insufficient_evidence: 'Insufficient evidence',
  unavailable: 'Unavailable',
}

function predictLive(
  rid: RegionId,
  viirsD: number,
  viirsO: number,
  daysObs: number,
  month: number,
  baseline: number,
  tau: number,
  seasonalFactor: number,
) {
  if (viirsO <= 0 || daysObs <= 0) {
    return {
      viirsRate: null as number | null,
      usableFrac: 0,
      methods: {
        raw: { rate: null, effect: null, sigma: null, gate: tau, label: 'unavailable' },
        a_h: { rate: null, effect: null, sigma: null, gate: tau, label: 'unavailable' },
        seasonal: { rate: null, effect: null, sigma: null, gate: tau, label: 'unavailable' },
        residual_ai: { rate: null, effect: null, sigma: null, gate: tau, label: 'unavailable' },
      },
    }
  }
  const spec = evidence.region_specs[rid]
  const rRaw = (1000 * viirsD) / viirsO
  const usable = Math.max(0, Math.min(1, viirsO / (daysObs * spec.footprint_cells)))
  const phase = (month - 0.5) / 12
  const a1 = 2 * Math.PI * phase
  const a2 = 4 * Math.PI * phase
  const s1 = Math.sin(a1)
  const c1 = Math.cos(a1)
  const s2 = Math.sin(a2)
  const c2 = Math.cos(a2)
  const uC = usable - spec.usable_mean

  const rawFeats: Record<string, number> = {
    viirs_r: rRaw,
    viirs_r_sin1: rRaw * s1,
    viirs_r_cos1: rRaw * c1,
    viirs_r_sin2: rRaw * s2,
    viirs_r_cos2: rRaw * c2,
    viirs_r_usable_centered: rRaw * uC,
    sin1: s1,
    cos1: c1,
    usable_centered: uC,
  }
  let residual = spec.intercept
  for (const name of Object.keys(rawFeats)) {
    const key = name as keyof typeof spec.weights
    const scale = spec.feature_scales[key] > 1e-12 ? spec.feature_scales[key] : 1
    residual += ((rawFeats[name] - spec.feature_means[key]) / scale) * spec.weights[key]
  }
  const rAh = spec.a_h * rRaw
  const rSeas = seasonalFactor * rRaw
  const rAi = Math.max(0, rAh + residual)
  const err = spec.error_model
  const covGap = Math.max(0, 1 - usable)
  const sigma = Math.max(err.min_sigma, err.base_sigma + err.rate_slope * rAi + err.coverage_gap_slope * covGap)
  const gate = tau + spec.abstention_z * sigma

  const classify = (eff: number, thresh: number, gated: boolean) =>
    eff > thresh ? 'increase' : eff < -thresh ? 'decrease' : gated ? 'insufficient_evidence' : 'within_margin'

  return {
    viirsRate: rRaw,
    usableFrac: usable,
    methods: {
      raw: { rate: rRaw, effect: rRaw - baseline, sigma: null, gate: tau, label: classify(rRaw - baseline, tau, false) },
      a_h: { rate: rAh, effect: rAh - baseline, sigma: null, gate: tau, label: classify(rAh - baseline, tau, false) },
      seasonal: { rate: rSeas, effect: rSeas - baseline, sigma: null, gate: tau, label: classify(rSeas - baseline, tau, false) },
      residual_ai: { rate: rAi, effect: rAi - baseline, sigma, gate, label: classify(rAi - baseline, gate, true) },
    },
  }
}

export default function CounterfactualSimulator() {
  const [simTab, setSimTab] = useState<SimTab>('weeks')
  const [monthId, setMonthId] = useState(evidence.featured_months[1]?.case_id ?? evidence.featured_months[0].case_id)
  const [hiddenWeeks, setHiddenWeeks] = useState<Record<string, boolean>>({})
  const [method, setMethod] = useState<MethodKey>('residual_ai')

  const [replayId, setReplayId] = useState(evidence.three_day_replays[0].replay_id)
  const [restoredBlocks, setRestoredBlocks] = useState<[boolean, boolean, boolean]>([false, false, false])

  const activeMonth = useMemo(
    () => evidence.featured_months.find((m) => m.case_id === monthId) ?? evidence.featured_months[0],
    [monthId],
  )

  const weekEval = useMemo(() => {
    const kept = activeMonth.weeks.filter((w) => w.status === 'recorded' && !hiddenWeeks[w.week_id])
    const hiddenCount = activeMonth.weeks.filter((w) => w.status === 'recorded' && hiddenWeeks[w.week_id]).length
    const dSum = kept.reduce((s, w) => s + w.viirs_d, 0)
    const oSum = kept.reduce((s, w) => s + w.viirs_o, 0)
    const daysObs = kept.reduce((s, w) => s + w.days_with_file, 0)
    const live = predictLive(
      activeMonth.region_id as RegionId,
      dSum,
      oSum,
      daysObs,
      activeMonth.month,
      activeMonth.aqua_baseline_rate,
      activeMonth.practical_margin_tau,
      activeMonth.seasonal_factor,
    )
    const productionComplete = activeMonth.unavailable_weeks_count === 0 && hiddenCount === 0
    return { keptCount: kept.length, hiddenCount, daysObs, live, productionComplete }
  }, [activeMonth, hiddenWeeks])

  const activeReplay = useMemo(
    () => evidence.three_day_replays.find((r) => r.replay_id === replayId) ?? evidence.three_day_replays[0],
    [replayId],
  )
  const maskKey = restoredBlocks.map((b) => (b ? '1' : '0')).join('') as keyof typeof activeReplay.subsets
  const activeSubset = activeReplay.subsets[maskKey]
  const summary = evidence.issued_stability_summary
  const activeMethodReadout = weekEval.live.methods[method]

  const toggleWeek = (weekId: string) => {
    setHiddenWeeks((prev) => ({ ...prev, [weekId]: !prev[weekId] }))
  }

  return (
    <section id="counterfactual-sim" className="ms__card cf-sim" aria-labelledby="cf-sim-title">
      <header className="cf-sim__head">
        <div>
          <span className="ms__kicker">Counterfactual evidence simulator · Real NASA sub-periods</span>
          <h2 id="cf-sim-title" className="ms__title">Would this fire trend survive a different observation calendar?</h2>
        </div>
        <div className="cf-sim__tabs" role="tablist" aria-label="Simulator modes">
          <button
            type="button"
            role="tab"
            aria-selected={simTab === 'weeks'}
            className={`chip ${simTab === 'weeks' ? '' : 'chip--quiet'}`}
            onClick={() => setSimTab('weeks')}
          >
            ISO-week outages &amp; k*
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={simTab === 'blocks'}
            className={`chip ${simTab === 'blocks' ? '' : 'chip--quiet'}`}
            onClick={() => setSimTab('blocks')}
          >
            3-day blocks &amp; acquisition
          </button>
        </div>
      </header>

      <p className="cf-sim__lead">
        Toggle recorded NASA observations off or restore hidden 3-day blocks to inspect exactly when a directional verdict collapses.
        Genuinely unavailable NASA archive weeks are locked and never fabricated.
      </p>

      <div className="cf-sim__stats" aria-label="Benchmark stability summary across 38 issued open claims">
        <div><span>Issued open claims</span><strong>{summary.n_issued_open_months}</strong></div>
        <div><span>Fragile to 1 lost week (k* = 1)</span><strong>{summary.k_star_1_week_fragile} / {summary.n_issued_open_months}</strong></div>
        <div><span>Mean 1-week drop stability</span><strong>{summary.mean_1_week_drop_stability_pct}%</strong></div>
        <div><span>Survive all week drops</span><strong>{summary.survives_all_nonempty_week_subsets} / {summary.n_issued_open_months}</strong></div>
      </div>

      {simTab === 'weeks' && (
        <div className="cf-sim__panel">
          <div className="cf-sim__controls">
            <label htmlFor="cf-month-select">
              Real NASA month
              <select
                id="cf-month-select"
                value={activeMonth.case_id}
                onChange={(e) => { setMonthId(e.target.value); setHiddenWeeks({}) }}
              >
                {evidence.featured_months.map((m) => (
                  <option key={m.case_id} value={m.case_id}>
                    {m.region_name} · {m.period_label} ({m.paired_comparison_eligible ? (m.k_star_weeks ? `k* = ${m.k_star_weeks} wk` : m.published_ai_label === 'insufficient_evidence' ? 'withheld' : 'rock-solid') : 'incomplete archive'})
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="cf-method-select">
              Calibration method
              <select
                id="cf-method-select"
                value={method}
                onChange={(e) => setMethod(e.target.value as MethodKey)}
              >
                {(Object.keys(METHOD_LABELS) as MethodKey[]).map((k) => (
                  <option key={k} value={k}>{METHOD_LABELS[k]}</option>
                ))}
              </select>
            </label>
            {weekEval.hiddenCount > 0 && (
              <button type="button" className="chip chip--quiet" onClick={() => setHiddenWeeks({})}>
                Restore all recorded weeks
              </button>
            )}
          </div>

          <div className="cf-sim__weeks" role="group" aria-label="Overlapping NASA ISO weeks">
            {activeMonth.weeks.map((w) => {
              const isUnavail = w.status === 'genuinely_unavailable'
              const isHidden = !isUnavail && !!hiddenWeeks[w.week_id]
              const stateLabel = isUnavail ? 'Genuinely unavailable' : isHidden ? 'Intentionally hidden' : 'Recorded'
              return (
                <button
                  key={w.week_id}
                  type="button"
                  disabled={isUnavail}
                  aria-pressed={isHidden}
                  className={`cf-sim__wk ${isUnavail ? 'is-unavail' : isHidden ? 'is-hidden' : 'is-rec'}`}
                  onClick={() => toggleWeek(w.week_id)}
                >
                  <span className="cf-sim__wk-id">{w.week_id}</span>
                  <span className="cf-sim__wk-dates">{w.start_date.slice(5)} to {w.end_date.slice(5)}</span>
                  <span className="cf-sim__wk-rate">
                    {w.viirs_rate !== null ? `VIIRS ${w.viirs_rate.toFixed(4)}` : 'No file'}
                  </span>
                  <span className="cf-sim__wk-tag">{stateLabel}</span>
                </button>
              )
            })}
          </div>

          <div className="cf-sim__readout" role="status" aria-live="polite">
            <div>
              <span>Active calendar</span>
              <strong>{weekEval.keptCount}/{activeMonth.weeks.length} weeks kept · {weekEval.hiddenCount} hidden · {activeMonth.unavailable_weeks_count} unavailable</strong>
            </div>
            <div>
              <span>{METHOD_LABELS[method]} estimate</span>
              <strong>
                {activeMethodReadout.rate !== null ? activeMethodReadout.rate.toFixed(4) : '—'}
                {activeMethodReadout.effect !== null && ` (${activeMethodReadout.effect >= 0 ? '+' : ''}${activeMethodReadout.effect.toFixed(4)} vs baseline)`}
              </strong>
            </div>
            <div>
              <span>Counterfactual verdict</span>
              <strong className={activeMethodReadout.label === activeMonth.aqua_reference_label ? 'is-ok' : 'is-warn'}>
                {VERDICT_LABELS[activeMethodReadout.label] ?? activeMethodReadout.label}
                {activeMethodReadout.sigma !== null ? ` (gate ±${activeMethodReadout.gate.toFixed(4)})` : ` (margin ±${activeMethodReadout.gate.toFixed(4)})`}
              </strong>
            </div>
            <div>
              <span>Production completeness rule</span>
              <strong>{weekEval.productionComplete ? 'Complete calendar — eligible' : 'Withheld — incomplete calendar'}</strong>
            </div>
          </div>

          <div className="cf-sim__cert">
            <p>
              <strong>Minimum-evidence certificate ({activeMonth.region_name}, {activeMonth.period_label}):</strong>{' '}
              {!activeMonth.paired_comparison_eligible
                ? `Archive already missing ${activeMonth.unavailable_weeks_count} overlapping week(s); production rule withholds regardless of partial rates.`
                : activeMonth.published_ai_label === 'insufficient_evidence'
                  ? 'Already withheld inside the frozen uncertainty margin on the complete calendar.'
                  : activeMonth.k_star_weeks === null
                    ? `Survives every non-empty subset of recorded weeks (1-week drop stability ${activeMonth.stability_1_week_drop_pct}%; analytical daily-drop bound ≥ ${activeMonth.analytical_min_days_bound} days).`
                    : `Tipping point k* = ${activeMonth.k_star_weeks} recorded week${activeMonth.k_star_weeks === 1 ? '' : 's'} removed collapses the verdict (1-week drop stability ${activeMonth.stability_1_week_drop_pct}%; analytical daily-drop bound ${activeMonth.analytical_min_days_bound} day${activeMonth.analytical_min_days_bound === 1 ? '' : 's'}).`}
              {activeMonth.most_influential_week && (
                <> Most influential week: <code>{activeMonth.most_influential_week.week_id}</code> (removing it shifts Δ by {activeMonth.most_influential_week.effect_shift_on_removal.toFixed(4)} → {VERDICT_LABELS[activeMonth.most_influential_week.verdict_without_week]}).</>
              )}
            </p>
          </div>
        </div>
      )}

      {simTab === 'blocks' && (
        <div className="cf-sim__panel">
          <div className="cf-sim__controls">
            <label htmlFor="cf-replay-select">
              Real 9-day outage replay
              <select
                id="cf-replay-select"
                value={activeReplay.replay_id}
                onChange={(e) => { setReplayId(e.target.value); setRestoredBlocks([false, false, false]) }}
              >
                {evidence.three_day_replays.map((r) => (
                  <option key={r.replay_id} value={r.replay_id}>
                    {r.region_name} · {r.period_label} — {r.mask_label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="chip chip--quiet" onClick={() => setRestoredBlocks([false, false, false])}>
              Hide all 9 days
            </button>
            <button type="button" className="chip chip--quiet" onClick={() => setRestoredBlocks([true, true, true])}>
              Restore full month
            </button>
          </div>

          <div className="cf-sim__weeks" role="group" aria-label="Hidden 3-day NASA observation blocks">
            {activeReplay.blocks.map((bl, idx) => {
              const on = restoredBlocks[idx]
              return (
                <button
                  key={bl.label}
                  type="button"
                  aria-pressed={on}
                  className={`cf-sim__wk ${on ? 'is-rec' : 'is-hidden'}`}
                  onClick={() => setRestoredBlocks((prev) => {
                    const next: [boolean, boolean, boolean] = [...prev] as [boolean, boolean, boolean]
                    next[idx] = !next[idx]
                    return next
                  })}
                >
                  <span className="cf-sim__wk-id">{bl.label}</span>
                  <span className="cf-sim__wk-dates">VIIRS {bl.viirs_rate.toFixed(4)} · spread {bl.spread_score.toFixed(4)}</span>
                  <span className="cf-sim__wk-tag">{on ? 'Restored (+3 days)' : 'Intentionally hidden'}</span>
                </button>
              )
            })}
          </div>

          <div className="cf-sim__readout" role="status" aria-live="polite">
            <div>
              <span>Observed days</span>
              <strong>{activeSubset.days_observed}/{activeReplay.days_in_month} days (+{activeSubset.recovered_days} recovered)</strong>
            </div>
            <div>
              <span>Residual AI estimate</span>
              <strong>{activeSubset.methods.residual_ai.rate?.toFixed(4)} ({activeSubset.methods.residual_ai.effect !== null && activeSubset.methods.residual_ai.effect >= 0 ? '+' : ''}{activeSubset.methods.residual_ai.effect?.toFixed(4)})</strong>
            </div>
            <div>
              <span>Uncertainty gate &amp; verdict</span>
              <strong>±{activeSubset.methods.residual_ai.gate.toFixed(4)} → {VERDICT_LABELS[activeSubset.methods.residual_ai.label]}</strong>
            </div>
            <div>
              <span>Error vs Aqua ({activeReplay.aqua_full_target_rate.toFixed(4)})</span>
              <strong>MAE {activeSubset.abs_error_ai_vs_aqua?.toFixed(4)}</strong>
            </div>
          </div>

          <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Multi-budget acquisition optimizer comparison">
            <table className="ms__table">
              <caption>Pooled multi-budget acquisition across 5 real 3-day-block replays (MAE ↓ · correct directions of 5)</caption>
              <thead>
                <tr>
                  <th scope="col">Budget</th>
                  <th scope="col">Random (exact)</th>
                  <th scope="col">Earliest</th>
                  <th scope="col">Highest neighbor</th>
                  <th scope="col">Max σ-reduction</th>
                  <th scope="col">Uncertainty spread</th>
                </tr>
              </thead>
              <tbody>
                {evidence.pooled_three_day_budgets.map((b) => (
                  <tr key={b.budget_days} className={b.budget_days === 3 ? 'is-hi' : ''}>
                    <th scope="row">{b.budget_days} days ({b.budget_blocks} blk)</th>
                    <td>{b.random_exact_mae.toFixed(4)} ({b.random_exact_correct}/5)</td>
                    <td>{b.earliest_mae.toFixed(4)} ({b.earliest_correct}/5)</td>
                    <td>{b.highest_neighbor_mae.toFixed(4)} ({b.highest_neighbor_correct}/5)</td>
                    <td>{b.max_uncertainty_reduction_mae.toFixed(4)} ({b.max_uncertainty_reduction_correct}/5)</td>
                    <td>{b.uncertainty_aware_spread_mae.toFixed(4)} ({b.uncertainty_aware_spread_correct}/5)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cf-sim__note">
            Restoring all 9 days lowers MAE monotonically (0.0336 → 0.0156). On California June 2025, the complete 30-day Residual AI estimate (−0.0196) properly withholds inside ±0.0220, illustrating why partial calendars are withheld in production even when hidden fire days make a subset appear decisive.
          </p>
        </div>
      )}
    </section>
  )
}
