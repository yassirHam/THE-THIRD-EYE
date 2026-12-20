import { useEffect, useMemo, useState } from 'react'
import evidence from '../content/counterfactualEvidence.json'
import { FACTS } from '../content/facts'
import './counterfactualSimulator.css'

type SimTab = 'blocks_month' | 'three_day'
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

function downloadBlob(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function escHtml(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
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

export default function CounterfactualSimulator({ activeCaseId }: { activeCaseId?: string }) {
  const [simTab, setSimTab] = useState<SimTab>('blocks_month')
  const [monthId, setMonthId] = useState(() => {
    if (activeCaseId && evidence.months.some((m) => m.case_id === activeCaseId)) return activeCaseId
    return 'GAUL-826:2022-09'
  })
  const [hiddenBlocks, setHiddenBlocks] = useState<Record<string, boolean>>({})
  const [method, setMethod] = useState<MethodKey>('residual_ai')

  const [replayId, setReplayId] = useState(evidence.three_day_replays[0].replay_id)
  const [restoredBlocks, setRestoredBlocks] = useState<[boolean, boolean, boolean]>([false, false, false])

  useEffect(() => {
    if (activeCaseId && evidence.months.some((m) => m.case_id === activeCaseId)) {
      setMonthId(activeCaseId)
      setHiddenBlocks({})
    }
  }, [activeCaseId])

  const caMonths = useMemo(() => evidence.months.filter((m) => m.region_id === 'GAUL-3218'), [])
  const bcMonths = useMemo(() => evidence.months.filter((m) => m.region_id === 'GAUL-826'), [])

  const activeMonth = useMemo(
    () => evidence.months.find((m) => m.case_id === monthId) ?? evidence.months[0],
    [monthId],
  )

  const monthEval = useMemo(() => {
    const isSelectable = (status: string) => status === 'recorded' || status === 'partially_recorded'
    const kept = activeMonth.blocks.filter((b) => isSelectable(b.status) && !hiddenBlocks[b.block_id])
    const hiddenList = activeMonth.blocks.filter((b) => isSelectable(b.status) && hiddenBlocks[b.block_id])
    const dSum = kept.reduce((s, b) => s + b.viirs_d, 0)
    const oSum = kept.reduce((s, b) => s + b.viirs_o, 0)
    const daysObs = kept.reduce((s, b) => s + b.days_with_file, 0)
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
    const productionComplete = activeMonth.paired_comparison_eligible && hiddenList.length === 0
    return { keptCount: kept.length, hiddenList, daysObs, live, productionComplete }
  }, [activeMonth, hiddenBlocks])

  const activeReplay = useMemo(
    () => evidence.three_day_replays.find((r) => r.replay_id === replayId) ?? evidence.three_day_replays[0],
    [replayId],
  )
  const maskKey = restoredBlocks.map((b) => (b ? '1' : '0')).join('') as keyof typeof activeReplay.subsets
  const activeSubset = activeReplay.subsets[maskKey]
  const summary = evidence.issued_stability_summary
  const activeMethodReadout = monthEval.live.methods[method]

  const toggleBlock = (blockId: string) => {
    setHiddenBlocks((prev) => ({ ...prev, [blockId]: !prev[blockId] }))
  }

  const exportMarkdownCertificate = () => {
    const m = activeMonth
    const r = activeMethodReadout
    const hiddenNames = monthEval.hiddenList.map((b) => b.block_id).join(', ') || 'None (0 hidden — full recorded calendar)'
    const kLine = !m.paired_comparison_eligible
      ? (m.ineligible_reason_plain ?? `Archive incomplete (${m.viirs_days_with_file}/${m.days_in_month} VIIRS days); withheld by production coverage rule.`)
      : m.published_ai_label === 'insufficient_evidence'
        ? 'Withheld inside frozen uncertainty margin on full calendar.'
        : m.k_star_blocks === null
          ? `Survives every non-empty in-month block subset (1-block stability ${m.stability_1_block_drop_pct}%; analytical min-days bound >= ${m.analytical_min_days_bound} days).`
          : `k* = ${m.k_star_blocks} in-month block(s) / d* = ${m.d_star_days} days removed collapses verdict (1-block stability ${m.stability_1_block_drop_pct}%; analytical min-days bound ${m.analytical_min_days_bound} days).`
    const md = [
      `# THE THIRD EYE — Counterfactual Stability Certificate`,
      ``,
      `- **Case:** ${m.region_name} · ${m.period_label} (\`${m.case_id}\`)`,
      `- **Published benchmark verdict:** ${VERDICT_LABELS[m.published_ai_label]} (Residual AI effect ${m.published_ai_effect?.toFixed(6) ?? 'n/a'}, OOF σ ${m.published_ai_sigma?.toFixed(6) ?? 'n/a'})`,
      `- **Same-sensor Aqua reference:** ${VERDICT_LABELS[m.aqua_reference_label]} (baseline ${m.aqua_baseline_rate.toFixed(6)}, target ${m.aqua_target_rate?.toFixed(6) ?? 'n/a'})`,
      `- **Calendar coverage:** VIIRS ${m.viirs_days_with_file}/${m.days_in_month} days · Aqua ${m.aqua_days_with_file}/${m.days_in_month} days`,
      `- **Minimum-evidence certificate:** ${kLine}`,
      m.most_influential_block
        ? `- **Most influential block:** \`${m.most_influential_block.block_id}\` (${m.most_influential_block.days}d, removal shifts Δ by ${m.most_influential_block.effect_shift_on_removal.toFixed(6)} → ${VERDICT_LABELS[m.most_influential_block.verdict_without_block]})`
        : '',
      ``,
      `## Tested Counterfactual Intervention`,
      `- **Method:** ${METHOD_LABELS[method]}`,
      `- **Active observed days:** ${monthEval.daysObs}/${m.days_in_month} (${monthEval.keptCount}/${m.blocks.length} in-month blocks kept)`,
      `- **Intentionally hidden blocks:** ${hiddenNames}`,
      `- **Counterfactual estimate:** ${r.rate?.toFixed(6) ?? 'unavailable'} (Δ ${r.effect !== null ? (r.effect >= 0 ? '+' : '') + r.effect.toFixed(6) : 'n/a'}, gate ±${r.gate.toFixed(6)}) → **${VERDICT_LABELS[r.label]}**`,
      `- **Production completeness rule:** ${monthEval.productionComplete ? 'Eligible' : 'Withheld — incomplete calendar'}`,
      ``,
      `## Exact In-Month Partition Blocks`,
      `| Block | Kind | Days | Status | VIIRS D | VIIRS O | Rate |`,
      `|---|---|---:|---|---:|---:|---:|`,
      ...m.blocks.map((b) => {
        const st = b.status === 'genuinely_unavailable'
          ? 'Genuinely unavailable'
          : hiddenBlocks[b.block_id]
            ? 'Intentionally hidden'
            : b.status === 'partially_recorded'
              ? `Partial (${b.days_with_file}/${b.days_in_period}d; missing locked)`
              : 'Recorded'
        return `| ${b.block_id} | ${b.kind} | ${b.days_with_file}/${b.days_in_period} | ${st} | ${b.viirs_d} | ${b.viirs_o} | ${b.viirs_rate?.toFixed(6) ?? '—'} |`
      }),
      ``,
      `## Provenance`,
      `- **Benchmark artifact:** \`${FACTS.benchmark.file}\``,
      `- **SHA-256:** \`${FACTS.benchmark.sha256}\``,
      `- **Repository:** ${FACTS.repoUrl}`,
      `- **Reproduce:** \`python benchmark/counterfactual_stability.py\``,
      ``,
    ].filter((x) => x !== undefined).join('\n')
    downloadBlob(`stability-certificate-${m.case_id.replace(':', '_')}.md`, md, 'text/markdown')
  }

  const exportHtmlCertificate = () => {
    const m = activeMonth
    const r = activeMethodReadout
    const rows = m.blocks.map((b) => {
      const st = b.status === 'genuinely_unavailable'
        ? 'Genuinely unavailable'
        : hiddenBlocks[b.block_id]
          ? 'Intentionally hidden'
          : b.status === 'partially_recorded'
            ? `Partial (${b.days_with_file}/${b.days_in_period}d)`
            : 'Recorded'
      return `<tr><td>${escHtml(b.block_id)}</td><td>${escHtml(b.kind.replace('_', ' '))}</td><td>${b.days_with_file}/${b.days_in_period}</td><td>${escHtml(st)}</td><td>${b.viirs_d}</td><td>${b.viirs_o.toLocaleString()}</td><td>${b.viirs_rate?.toFixed(6) ?? '—'}</td></tr>`
    }).join('')
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Stability Certificate · ${escHtml(m.region_name)} ${escHtml(m.period_label)}</title><style>body{font:15px/1.5 system-ui,sans-serif;color:#182429;background:#f2f4f4;margin:0;padding:24px}main{max-width:860px;margin:auto;background:#fff;padding:32px;border-top:5px solid #8c5a0a}h1{margin:.2em 0;font:600 1.8em Georgia,serif}table{width:100%;border-collapse:collapse;margin:14px 0;font-variant-numeric:tabular-nums}th,td{border-bottom:1px solid #d2dada;padding:6px;text-align:right}th:first-child,td:first-child,th:nth-child(2),td:nth-child(2),th:nth-child(4),td:nth-child(4){text-align:left}thead th{background:#edf3f2}code{font-size:.88em}@media print{body{background:#fff;padding:0}main{padding:0;border:none}}</style></head><body><main><b>THE THIRD EYE · COUNTERFACTUAL STABILITY CERTIFICATE</b><h1>${escHtml(m.region_name)} · ${escHtml(m.period_label)} (${escHtml(m.case_id)})</h1><p><strong>Published verdict:</strong> ${escHtml(VERDICT_LABELS[m.published_ai_label])} · <strong>Aqua reference:</strong> ${escHtml(VERDICT_LABELS[m.aqua_reference_label])} · <strong>k* / d* tipping point:</strong> ${m.k_star_blocks === null ? (m.paired_comparison_eligible && m.published_ai_label !== 'insufficient_evidence' ? 'Survives all non-empty in-month subsets' : 'Not issued') : `${m.k_star_blocks} block(s) / ${m.d_star_days} days`} · <strong>1-block stability:</strong> ${m.stability_1_block_drop_pct !== null ? `${m.stability_1_block_drop_pct}%` : 'n/a'} · <strong>Min-days bound:</strong> ${m.analytical_min_days_bound !== null ? `${m.analytical_min_days_bound}d` : 'n/a'}</p><p><strong>Counterfactual state (${escHtml(METHOD_LABELS[method])}):</strong> ${monthEval.daysObs}/${m.days_in_month} days active → rate ${r.rate?.toFixed(6) ?? '—'}, Δ ${r.effect !== null ? (r.effect >= 0 ? '+' : '') + r.effect.toFixed(6) : '—'}, gate ±${r.gate.toFixed(6)}, verdict <strong>${escHtml(VERDICT_LABELS[r.label])}</strong> (${monthEval.productionComplete ? 'Eligible' : 'Withheld — incomplete calendar'}).</p><table><thead><tr><th>Block</th><th>Kind</th><th>Days</th><th>Status</th><th>VIIRS D</th><th>VIIRS O</th><th>Rate</th></tr></thead><tbody>${rows}</tbody></table><p><strong>Benchmark SHA-256:</strong> <code>${escHtml(FACTS.benchmark.sha256)}</code> · Reproduce: <code>python benchmark/counterfactual_stability.py</code></p></main></body></html>`
    downloadBlob(`stability-certificate-${m.case_id.replace(':', '_')}.html`, html, 'text/html')
  }

  return (
    <section id="counterfactual-sim" className="ms__card cf-sim" aria-labelledby="cf-sim-title">
      <header className="cf-sim__head">
        <div>
          <span className="ms__kicker">Counterfactual evidence simulator · Exact in-month partitions (all 96 open months)</span>
          <h2 id="cf-sim-title" className="ms__title">Would this fire trend survive a different observation calendar?</h2>
        </div>
        <div className="cf-sim__tabs" role="tablist" aria-label="Simulator modes">
          <button
            type="button"
            role="tab"
            aria-selected={simTab === 'blocks_month'}
            className={`chip ${simTab === 'blocks_month' ? '' : 'chip--quiet'}`}
            onClick={() => setSimTab('blocks_month')}
          >
            In-month outages &amp; k* (96 months)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={simTab === 'three_day'}
            className={`chip ${simTab === 'three_day' ? '' : 'chip--quiet'}`}
            onClick={() => setSimTab('three_day')}
          >
            3-day blocks &amp; acquisition
          </button>
        </div>
      </header>

      <p className="cf-sim__lead">
        Every month is partitioned strictly into interior NASA ISO weeks plus the exact in-month boundary days (zero adjacent-month spill; 0 hidden blocks reproduces every published 6-decimal verdict). Genuinely unavailable archive periods remain locked.
      </p>

      <div className="cf-sim__stats" aria-label="Benchmark stability summary across 38 issued open claims">
        <div><span>Issued open claims</span><strong>{summary.n_issued_open_months}</strong></div>
        <div><span>Fragile to 1 lost block (k* = 1)</span><strong>{summary.k_star_1_block_fragile} / {summary.n_issued_open_months}</strong></div>
        <div><span>Mean 1-block drop stability</span><strong>{summary.mean_1_block_drop_stability_pct}%</strong></div>
        <div><span>Survive all block drops</span><strong>{summary.survives_all_nonempty_block_subsets} / {summary.n_issued_open_months}</strong></div>
      </div>

      {simTab === 'blocks_month' && (
        <div className="cf-sim__panel">
          <div className="cf-sim__controls">
            <label htmlFor="cf-month-select">
              Real NASA month (all 96 open months)
              <select
                id="cf-month-select"
                value={activeMonth.case_id}
                onChange={(e) => { setMonthId(e.target.value); setHiddenBlocks({}) }}
              >
                {[
                  { label: 'California (48 open months)', list: caMonths },
                  { label: 'British Columbia (48 open months)', list: bcMonths },
                ].map((grp) => (
                  <optgroup key={grp.label} label={grp.label}>
                    {grp.list.map((m) => (
                      <option key={m.case_id} value={m.case_id}>
                        {m.region_name} · {m.period_label} ({m.paired_comparison_eligible ? (m.k_star_blocks ? `k* = ${m.k_star_blocks} · d* = ${m.d_star_days}d` : m.published_ai_label === 'insufficient_evidence' ? 'withheld' : 'rock-solid') : `ineligible · VIIRS ${m.viirs_days_with_file}/${m.days_in_month}d · Aqua ${m.aqua_days_with_file}/${m.days_in_month}d`})
                      </option>
                    ))}
                  </optgroup>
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
            {monthEval.hiddenList.length > 0 && (
              <button type="button" className="chip chip--quiet" onClick={() => setHiddenBlocks({})}>
                Restore all recorded blocks
              </button>
            )}
          </div>

          <div className="cf-sim__weeks" role="group" aria-label="Exact in-month NASA observation blocks">
            {activeMonth.blocks.map((b) => {
              const isUnavail = b.status === 'genuinely_unavailable'
              const isPartial = b.status === 'partially_recorded'
              const isHidden = !isUnavail && !!hiddenBlocks[b.block_id]
              const stateLabel = isUnavail
                ? 'Genuinely unavailable'
                : isHidden
                  ? 'Intentionally hidden'
                  : isPartial
                    ? `Partial (${b.days_with_file}/${b.days_in_period}d · missing locked)`
                    : 'Recorded'
              const title = b.kind === 'boundary_remainder' ? `Boundary days (${b.days_in_period}d)` : b.block_id
              const dates = b.kind === 'boundary_remainder' ? `In-month edge (${b.days_with_file}/${b.days_in_period}d)` : `${b.start_date.slice(5)} to ${b.end_date.slice(5)}`
              return (
                <button
                  key={b.block_id}
                  type="button"
                  disabled={isUnavail}
                  aria-pressed={isHidden}
                  className={`cf-sim__wk ${isUnavail ? 'is-unavail' : isHidden ? 'is-hidden' : isPartial ? 'is-partial' : 'is-rec'}`}
                  onClick={() => toggleBlock(b.block_id)}
                >
                  <span className="cf-sim__wk-id">{title}</span>
                  <span className="cf-sim__wk-dates">{dates}</span>
                  <span className="cf-sim__wk-rate">
                    {b.viirs_rate !== null ? `VIIRS ${b.viirs_rate.toFixed(4)}` : 'No file'}
                  </span>
                  <span className="cf-sim__wk-tag">{stateLabel}</span>
                </button>
              )
            })}
          </div>

          <div className="cf-sim__readout" role="status" aria-live="polite">
            <div>
              <span>Active calendar</span>
              <strong>{monthEval.daysObs}/{activeMonth.days_in_month} observed VIIRS days · {monthEval.keptCount}/{activeMonth.blocks.length} active blocks · {monthEval.hiddenList.length} hidden{activeMonth.partial_blocks_count > 0 ? ` · ${activeMonth.partial_blocks_count} partial` : ''}{activeMonth.unavailable_blocks_count > 0 ? ` · ${activeMonth.unavailable_blocks_count} empty` : ''}</strong>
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
              <strong>{monthEval.productionComplete ? 'Complete calendar — eligible' : 'Withheld — incomplete calendar'}</strong>
            </div>
          </div>

          <div className="cf-sim__cert">
            <p>
              <strong>Minimum-evidence certificate ({activeMonth.region_name}, {activeMonth.period_label}):</strong>{' '}
              {!activeMonth.paired_comparison_eligible
                ? (activeMonth.ineligible_reason_plain ?? `Archive missing files (${activeMonth.viirs_days_with_file}/${activeMonth.days_in_month} VIIRS days); production rule withholds.`)
                : activeMonth.published_ai_label === 'insufficient_evidence'
                  ? 'Already withheld inside the frozen uncertainty margin on the complete calendar.'
                  : activeMonth.k_star_blocks === null
                    ? `Survives every non-empty in-month block subset (1-block drop stability ${activeMonth.stability_1_block_drop_pct}%; analytical daily-drop bound ≥ ${activeMonth.analytical_min_days_bound} days).`
                    : `Tipping point k* = ${activeMonth.k_star_blocks} in-month block${activeMonth.k_star_blocks === 1 ? '' : 's'} (d* = ${activeMonth.d_star_days} days) removed collapses the verdict (1-block drop stability ${activeMonth.stability_1_block_drop_pct}%; analytical daily-drop bound ${activeMonth.analytical_min_days_bound} day${activeMonth.analytical_min_days_bound === 1 ? '' : 's'}).`}
              {activeMonth.most_influential_block && (
                <> Most influential block: <code>{activeMonth.most_influential_block.block_id}</code> ({activeMonth.most_influential_block.days}d; removing it shifts Δ by {activeMonth.most_influential_block.effect_shift_on_removal.toFixed(4)} → {VERDICT_LABELS[activeMonth.most_influential_block.verdict_without_block]}).</>
              )}
            </p>
            <div className="cf-sim__export">
              <button type="button" className="chip chip--quiet" onClick={exportMarkdownCertificate}>
                Export Stability Certificate (.md)
              </button>
              <button type="button" className="chip chip--quiet" onClick={exportHtmlCertificate}>
                Download Printable Certificate (.html)
              </button>
            </div>
          </div>
        </div>
      )}

      {simTab === 'three_day' && (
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

          <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Leakage-free multi-budget acquisition comparison">
            <table className="ms__table">
              <caption>Pooled multi-budget acquisition across 5 real 3-day-block replays (MAE ↓ · correct directions of 5; pre-retrieval selectors never see hidden counts)</caption>
              <thead>
                <tr>
                  <th scope="col">Budget</th>
                  <th scope="col">Random (exact)</th>
                  <th scope="col">Earliest / Neighbor</th>
                  <th scope="col">Pre-reveal E[σ]</th>
                  <th scope="col">Uncertainty spread</th>
                  <th scope="col">Oracle min-σ (post-reveal bound)</th>
                </tr>
              </thead>
              <tbody>
                {evidence.pooled_three_day_budgets.map((b) => (
                  <tr key={b.budget_days} className={b.budget_days === 3 ? 'is-hi' : ''}>
                    <th scope="row">{b.budget_days} days ({b.budget_blocks} blk)</th>
                    <td>{b.random_exact_mae.toFixed(4)} ({b.random_exact_correct}/5)</td>
                    <td>{b.earliest_mae.toFixed(4)} ({b.earliest_correct}/5)</td>
                    <td>{b.pre_reveal_expected_sigma_mae.toFixed(4)} ({b.pre_reveal_expected_sigma_correct}/5)</td>
                    <td>{b.uncertainty_aware_spread_mae.toFixed(4)} ({b.uncertainty_aware_spread_correct}/5)</td>
                    <td>{b.oracle_post_reveal_min_sigma_mae.toFixed(4)} ({b.oracle_post_reveal_min_sigma_correct}/5)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cf-sim__note">
            Pre-retrieval selectors use only visible observations and never inspect hidden detections. At 3 days, uncertainty-aware spread (5/5, MAE 0.0244) matches the post-reveal oracle bound and outperforms random (3.67/5) and earliest/neighbor (3/5). Restoring all 9 days lowers MAE monotonically (0.0336 → 0.0156) while returning California June 2025 to its complete-month abstention (−0.0196 inside ±0.0220).
          </p>
        </div>
      )}
    </section>
  )
}
