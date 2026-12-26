import { useEffect, useRef, useState } from 'react'
import type { EqualBudgetRepairArtifact, EqualBudgetReplayExample, RiskCoverageArtifact } from './benchmarkLoader'

const VERDICT_LABEL: Record<string, string> = {
  increase: 'Fire rose (increase)',
  decrease: 'Fire fell (decrease)',
  within_margin: 'Within margin (flat)',
  insufficient_evidence: 'Not enough proof (withheld)',
}

const MASK_SHORT: Record<string, string> = {
  late_month_9d: 'late outage',
  mid_month_9d: 'mid outage',
  split_jul2024_9d: 'split outage',
}

const SELECTOR_SHORT: Record<string, string> = {
  uncertainty_aware_spread: 'Uncertainty spread (highest net score)',
  ai_evidence_selector: 'AI selector',
  highest_activity_neighbor: 'Highest-activity neighbor',
}

const OUTCOME_LABEL: Record<string, { text: string; cls: string }> = {
  recovered_correct: { text: 'Recovered correct claim', cls: 'ms__tag--ok' },
  kept_correct: { text: 'Kept correct claim', cls: 'ms__tag--ok' },
  lost_correct: { text: 'Lost previously correct claim', cls: 'ms__tag--warn' },
  new_error: { text: 'Introduced wrong claim', cls: 'ms__tag--warn' },
  unchanged_withheld: { text: 'Still withheld', cls: '' },
}

const CHOICE_FILTERS = [
  { id: 'all', label: 'All examples' },
  { id: 'helped', label: 'Helped' },
  { id: 'tied', label: 'Tied' },
  { id: 'worse', label: 'Did worse' },
] as const

function choiceResult(replay: EqualBudgetReplayExample) {
  const score = (selector: string) => {
    const verdict = replay.candidate_blocks
      .find((block) => block.selected_by.includes(selector))?.after_reveal.ai_verdict
    if (verdict === undefined) return null
    if (verdict === 'insufficient_evidence') return 0
    return verdict === replay.aqua_reference_direction ? 1 : -1
  }
  const spread = score('uncertainty_aware_spread')
  const activity = score('highest_activity_neighbor')
  if (spread === null || activity === null) return null
  if (spread > activity) return 'helped'
  if (spread < activity) return 'worse'
  return 'tied'
}

const SERIES_STYLE: Record<string, { color: string; dash?: string; short: string }> = {
  residual_ai: { color: '#70d69e', short: 'Residual AI' },
  ablation_a_h_gated: { color: '#e5a43b', dash: '5 3', short: 'Single factor' },
  seasonal_competitor_gated: { color: '#729c9e', dash: '2 3', short: 'Seasonal' },
  raw_handover_gated: { color: '#c97b63', dash: '8 4', short: 'Raw VIIRS' },
}

export default function RiskCoverageCard({
  rc,
  eq,
  selectedReplayId: controlledReplayId,
  onSelectReplayId,
  revealedBlockIdx: controlledBlockIdx,
  onRevealBlockIdx,
}: {
  rc: RiskCoverageArtifact | null
  eq: EqualBudgetRepairArtifact | null
  selectedReplayId?: string
  onSelectReplayId?: (id: string) => void
  revealedBlockIdx?: number | null
  onRevealBlockIdx?: (idx: number | null) => void
}) {
  const [localReplayId, setLocalReplayId] = useState<string>('')
  const [localBlockIdx, setLocalBlockIdx] = useState<number | null>(null)
  const [choiceFilter, setChoiceFilter] = useState<(typeof CHOICE_FILTERS)[number]['id']>('all')
  const [replayOpen, setReplayOpen] = useState(() => typeof window !== 'undefined' && window.location.hash === '#replay-3day-gap')
  const selectedReplayId = controlledReplayId !== undefined ? controlledReplayId : localReplayId
  const setSelectedReplayId = onSelectReplayId ?? setLocalReplayId
  const revealedBlockIdx = controlledBlockIdx !== undefined ? controlledBlockIdx : localBlockIdx
  const setRevealedBlockIdx = onRevealBlockIdx ?? setLocalBlockIdx

  const chart = useRef<SVGSVGElement>(null)
  const [chartWidth, setChartWidth] = useState(680)
  useEffect(() => {
    if (!chart.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width)
      if (width > 0) setChartWidth(Math.min(1320, Math.max(180, width)))
    })
    observer.observe(chart.current)
    return () => observer.disconnect()
  }, [rc])

  if (!rc && !eq) return null

  const replays = eq?.replay_examples_2024_2025 ?? []
  const matchingReplays = choiceFilter === 'all' ? replays
    : replays.filter((replay) => choiceResult(replay) === choiceFilter)
  const activeReplay = matchingReplays.find((r) => r.replay_id === selectedReplayId)
    ?? matchingReplays[0] ?? null
  const activeRevealedBlock =
    activeReplay && revealedBlockIdx !== null
      ? activeReplay.candidate_blocks.find((b) => b.block_index === revealedBlockIdx) ?? null
      : null

  const W = chartWidth
  const H = 250
  const padL = W < 400 ? 38 : 50
  const padR = 24
  const padT = 22
  const padB = 46
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  // Zoomed active X range (24..50) so zero-error frontier divergence (38..48) fills the canvas cleanly
  const minX = 24
  const maxX = 50
  const maxObservedErr = rc
    ? Math.max(3, ...Object.values(rc.frontiers).flat().map((pt) => pt.incorrect_or_unsupported))
    : 4
  const maxY = Math.max(4, Math.ceil(maxObservedErr))
  const yStep = maxY > 6 ? 2 : 1
  const yTicks: number[] = []
  for (let v = 0; v <= maxY; v += yStep) yTicks.push(v)
  const sx = (k: number) => padL + ((Math.min(maxX, Math.max(minX, k)) - minX) / (maxX - minX)) * plotW
  const sy = (err: number) => padT + plotH - (Math.min(maxY, Math.max(0, err)) / maxY) * plotH

  const selectorLabels: Record<string, string> = {
    no_extra_check: 'No extra check (masked month only)',
    random_block: 'Random 3-day block (25-seed mean)',
    highest_activity_neighbor: 'Highest-activity neighbor block',
    uncertainty_aware_spread: 'Uncertainty spread (highest net score)',
    ai_evidence_selector: 'AI boundary-impact selector',
  }

  return (
    <section id="res-risk" className="res-chapter" aria-labelledby="res-risk-title">
      {rc && (
        <div className="res-subblock">
          <div className="res-chapter__head">
            <div>
              <h2 id="res-risk-title" className="res-chapter__title">Risk–coverage trade-off &amp; archive retrieval</h2>
              <p className="res-chapter__lead">
                Compare methods at equal claim volume across <strong>{rc.n_cases} eligible open months</strong> (zoomed to 24–50 claims where all four methods diverge; 0–24 claims have 0 errors for every method). Sealed 2020–2021 years remain excluded.
              </p>
            </div>
          </div>

          <div className="ms__rcwrap">
            <svg ref={chart} className="ms__rcsvg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Risk-coverage chart plotting claims issued (24 to 50) versus incorrect or unsupported claims">
              {/* Highlighted active divergence zone (38–46 claims) */}
              <rect x={sx(38)} y={padT} width={Math.max(4, sx(46) - sx(38))} height={plotH} fill="rgba(229,164,59,0.06)" />
              {yTicks.map((yv) => (
                <g key={yv}>
                  <line x1={padL} y1={sy(yv)} x2={W - padR} y2={sy(yv)} stroke="rgba(229,217,188,0.12)" />
                  <text x={padL - 8} y={sy(yv) + 4} textAnchor="end" fill="rgba(229,217,188,0.72)" fontSize="13">{yv}</text>
                </g>
              ))}
              {(W < 340 ? [24, 32, 40, 48] : [24, 28, 32, 36, 40, 44, 48]).map((xv) => (
                <g key={xv}>
                  <line x1={sx(xv)} y1={padT} x2={sx(xv)} y2={padT + plotH} stroke="rgba(229,217,188,0.08)" />
                  <text x={sx(xv)} y={H - 26} textAnchor="middle" fill="rgba(229,217,188,0.72)" fontSize="13">{xv}</text>
                </g>
              ))}
              <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="rgba(229,217,188,0.45)" />
              <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="rgba(229,217,188,0.45)" />
              <text x={padL + plotW / 2} y={H - 5} textAnchor="middle" fill="rgba(229,217,188,0.84)" fontSize="13">Claims issued (active 24–50 of {rc.n_cases})</text>
              <text x={14} y={padT + plotH / 2} textAnchor="middle" fill="rgba(229,217,188,0.84)" fontSize="13" transform={`rotate(-90 14 ${padT + plotH / 2})`}>Errors</text>

              {Object.entries(rc.frontiers).map(([key, pts]) => {
                const st = SERIES_STYLE[key]
                const visible = pts.filter((pt) => pt.claims_issued >= minX)
                if (!st || visible.length < 2) return null
                const d = visible.map((pt, i) => `${i === 0 ? 'M' : 'L'}${sx(pt.claims_issued).toFixed(1)},${sy(pt.incorrect_or_unsupported).toFixed(1)}`).join(' ')
                const maxZero = rc.zero_error_max_claims[key]
                return (
                  <g key={key}>
                    <path
                      d={d}
                      fill="none"
                      stroke={st.color}
                      strokeWidth={key === 'residual_ai' ? 2.6 : 1.9}
                      strokeDasharray={st.dash}
                    />
                    {typeof maxZero === 'number' && maxZero >= minX && (
                      <circle cx={sx(maxZero)} cy={sy(0)} r={key === 'residual_ai' ? 4.5 : 3.5} fill={st.color} stroke="#080b0d" strokeWidth="1.2" />
                    )}
                  </g>
                )
              })}
            </svg>
            <div className="ms__rclegend">
              <p>Zero-error frontier maxima (marked along baseline)</p>
              {Object.entries(SERIES_STYLE).map(([key, style]) => rc.frontiers[key] && (
                <span key={key}>
                  <i style={{ background: style.color }} />
                  {style.short}
                  <strong>{rc.zero_error_max_claims[key]}</strong>
                </span>
              ))}
            </div>
          </div>

          <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Risk-coverage sweep summary table">
            <table className="ms__table ms__table--wraplast">
              <thead>
                <tr>
                  <th>72-month sweep method</th>
                  <th>0-error max</th>
                  <th>AURC (10–44)</th>
                  <th>Honest interpretation</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Seasonal (OOF-gated)</strong></td>
                  <td className="is-good"><strong>{rc.zero_error_max_claims.seasonal_competitor_gated ?? '—'}</strong></td>
                  <td>{rc.aurc_10_to_44_claims.seasonal_competitor_gated?.toFixed(4) ?? '—'}</td>
                  <td>Ties raw VIIRS for most zero-error claims; higher rate error in British Columbia.</td>
                </tr>
                <tr>
                  <td><strong>Raw VIIRS (margin-gated)</strong></td>
                  <td className="is-good"><strong>{rc.zero_error_max_claims.raw_handover_gated}</strong></td>
                  <td>{rc.aurc_10_to_44_claims.raw_handover_gated?.toFixed(4) ?? '—'}</td>
                  <td>Lowest AURC over common range; raw rate MAE is 2.7× Residual AI (0.02450 vs 0.00909).</td>
                </tr>
                <tr className="is-hi">
                  <td><strong>Residual AI (OOF-gated)</strong></td>
                  <td><strong>{rc.zero_error_max_claims.residual_ai}</strong></td>
                  <td>{rc.aurc_10_to_44_claims.residual_ai?.toFixed(4) ?? '—'}</td>
                  <td>One more direction than single-factor at their respective zero-error maxima.</td>
                </tr>
                <tr>
                  <td><strong>Single-factor a_H (same gate)</strong></td>
                  <td>{rc.zero_error_max_claims.ablation_a_h_gated}</td>
                  <td>{rc.aurc_10_to_44_claims.ablation_a_h_gated?.toFixed(4) ?? '—'}</td>
                  <td>Both issue the same 36 claims at default threshold when error allowance is recomputed.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <p className="ms__note">{rc.honest_finding}</p>

          {rc.frozen_sealed_2020_2021_citation && (
            <div className="res-sealed-note" role="note">
              <strong>Sealed 2020–2021 one-shot holdout ({rc.frozen_sealed_2020_2021_citation.n_eligible_months} eligible months, frozen — never tuned):</strong>{' '}
              Full Residual AI issued <strong>{rc.frozen_sealed_2020_2021_citation.residual_ai.correct_directional}/31</strong> correct directional calls (<strong>0</strong> unsupported, <strong>0</strong> reversals) and reduced all-46 rate MAE by <strong>{rc.frozen_sealed_2020_2021_citation.mae_improvement_vs_ablation_pct}%</strong> ({rc.frozen_sealed_2020_2021_citation.residual_ai.all_46_mae.toFixed(5)} vs. {rc.frozen_sealed_2020_2021_citation.ablation_no_residual.all_46_mae.toFixed(5)} for <code>a_H</code>). Removing the learned residual still achieved <strong>{rc.frozen_sealed_2020_2021_citation.ablation_no_residual.correct_directional}/31</strong> correct with zero unsupported claims.
            </div>
          )}
        </div>
      )}

      {eq && (
        <div className="res-subblock res-subblock--ruled">
          <h3 className="res-subblock__title">Equal-budget archive retrieval (&ldquo;One Extra Look&rdquo;)</h3>
          <p className="ms__sub">
            Hide nine days in previously examined open months and retrieve one three-day block (six days stay missing; public rule still withholds). For contiguous gaps the neighbor rule ties across all three blocks and defaults to the earliest.
          </p>
          <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Equal-budget archive retrieval table">
            <table className="ms__table">
              <thead>
                <tr>
                  <th>Selector (2024–2025 · {eq.late_split_2024_2025.n_trials} trials)</th>
                  <th>Correct</th>
                  <th>Rec / Lost</th>
                  <th>Errors</th>
                  <th>Net</th>
                  <th>MAE Δ</th>
                  <th>Pooled 216</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(selectorLabels).map(([k, label]) => {
                  const t = eq.late_split_2024_2025.selectors[k]
                  const p = eq.pooled_2022_2025.selectors[k]
                  if (!t || !p) return null
                  const isWin = k === eq.recommended_shipped_selector
                  return (
                    <tr key={k} className={isWin ? 'is-hi' : ''}>
                      <td><strong>{label}</strong></td>
                      <td>{t.correct_decisive_before} → <strong>{t.correct_decisive_after}</strong></td>
                      <td>
                        <span className={t.supported_trends_recovered > 0 ? 'is-good' : ''}>+{t.supported_trends_recovered}</span>
                        {' / '}
                        <span className={t.correct_claims_lost > 0 ? 'is-bad' : 'is-good'}>−{t.correct_claims_lost}</span>
                      </td>
                      <td className={t.unsupported_or_wrong_after > t.unsupported_or_wrong_before ? 'is-bad' : 'is-good'}>
                        {t.unsupported_or_wrong_before} → {t.unsupported_or_wrong_after}
                      </td>
                      <td className={t.net_decision_gain > 0 ? 'is-good' : ''}><strong>{t.net_decision_gain >= 0 ? `+${t.net_decision_gain}` : t.net_decision_gain}</strong></td>
                      <td>{t.mae_before.toFixed(4)} → <strong>{t.mae_after.toFixed(4)}</strong> (−{t.mae_reduction_pct}%)</td>
                      <td>{p.correct_decisive_before}→{p.correct_decisive_after} · <strong>{p.net_decision_gain >= 0 ? `+${p.net_decision_gain}` : p.net_decision_gain}</strong></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="ms__note">
            <strong>Observed 2024–2025 winner:</strong> <code>uncertainty_aware_spread</code> (47→50 correct, +3/−0, net +3.0, −21.21% MAE; pooled 105→111, net +8.0). All 3 recovered 2024–2025 trials come from <strong>California Sep 2025</strong> (any block recovers <code>decrease</code>); <strong>California Jun 2025</strong> shows block-choice value (June 16–18 preserves <code>decrease</code>, whereas June 10–12 causes withdrawal).
          </p>

          {/* COLLAPSIBLE INTERACTIVE 3-DAY GAP REPLAY (ZERO PAGE CLUTTER UNTIL OPENED) */}
          {replays.length > 0 && (
            <details
              className="res-drawer"
              id="replay-3day-gap"
              open={replayOpen}
              onToggle={(e) => setReplayOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>Open Interactive 3-Day Gap Replay (compare selector block picks across 5 real 2024–2025 trials)</summary>
              <div className="ms__replay">
                <div className="ms__headrow">
                  <p className="ms__sub" style={{ margin: 0 }}>
                    Filter curated trials where uncertainty spread helped, tied, or did worse than highest visible neighbor activity, then click any 3-day block to reveal.
                  </p>
                  {activeRevealedBlock && (
                    <button
                      type="button"
                      className="chip chip--quiet"
                      onClick={() => setRevealedBlockIdx(null)}
                    >
                      Reset reveal
                    </button>
                  )}
                </div>

                <div className="ms__btnrow" role="group" aria-label="Filter replay examples by outcome">
                  {CHOICE_FILTERS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={choiceFilter === id}
                      className={`chip ${choiceFilter === id ? '' : 'chip--quiet'}`}
                      onClick={() => {
                        setChoiceFilter(id)
                        setRevealedBlockIdx(null)
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {!activeReplay && <p className="ms__sub" role="status">No curated 2024–2025 examples match this filter.</p>}
                {activeReplay && (
                  <>
                    <div className="ms__btnrow" role="group" aria-label="Choose a 2024–2025 masked trial to replay">
                      {matchingReplays.map((rp) => {
                        const isAct = rp.replay_id === activeReplay.replay_id
                        return (
                          <button
                            key={rp.replay_id}
                            type="button"
                            aria-pressed={isAct}
                            className={`chip ${isAct ? '' : 'chip--quiet'}`}
                            onClick={() => {
                              setSelectedReplayId(rp.replay_id)
                              setRevealedBlockIdx(null)
                            }}
                          >
                            {rp.region_name} · {rp.period_label} ({MASK_SHORT[rp.mask_id] ?? rp.mask_id})
                          </button>
                        )
                      })}
                    </div>

                    <div className="ms__replay-before">
                      <div className="ms__card-meta">
                        <span className="ms__id">{activeReplay.case_id}</span>
                        <span>{activeReplay.region_name} · {activeReplay.period_label}</span>
                        <span>{activeReplay.mask_label}</span>
                      </div>
                      <dl className="ms__kv" style={{ marginTop: 10 }}>
                        <div>
                          <dt>Initial masked coverage</dt>
                          <dd><strong>{activeReplay.before_masked.visible_days_count}/{activeReplay.days_in_month}</strong> visible days (9 hidden)</dd>
                        </div>
                        <div>
                          <dt>Initial masked VIIRS rate</dt>
                          <dd>{activeReplay.before_masked.viirs_rate.toFixed(4)} ({activeReplay.before_masked.viirs_d.toLocaleString('en-US')} / {activeReplay.before_masked.viirs_o.toLocaleString('en-US')})</dd>
                        </div>
                        <div>
                          <dt>Residual AI vs. Aqua ({activeReplay.aqua_baseline_rate.toFixed(4)})</dt>
                          <dd>
                            <span className="ms__nowrap">{activeReplay.before_masked.ai_pred_rate.toFixed(4)}</span>{' '}
                            <span className="ms__nowrap">(Δ {activeReplay.before_masked.ai_effect_vs_baseline >= 0 ? '+' : ''}{activeReplay.before_masked.ai_effect_vs_baseline.toFixed(4)}</span>{' '}
                            <span className="ms__nowrap">vs ±{activeReplay.before_masked.ai_gate_threshold.toFixed(4)})</span>
                          </dd>
                        </div>
                        <div>
                          <dt>Initial masked verdict</dt>
                          <dd>
                            <strong>{VERDICT_LABEL[activeReplay.before_masked.ai_verdict] ?? activeReplay.before_masked.ai_verdict}</strong>
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="ms__replay-blocks">
                      {activeReplay.candidate_blocks.map((blk) => {
                        const isWin = blk.block_index === activeReplay.winner_block_index
                        const isPicked = revealedBlockIdx === blk.block_index
                        return (
                          <button
                            key={blk.block_index}
                            type="button"
                            className={`ms__rblock ${isWin ? 'is-winner' : ''} ${isPicked ? 'is-picked' : ''}`}
                            aria-pressed={isPicked}
                            onClick={() => setRevealedBlockIdx(blk.block_index)}
                          >
                            <div className="ms__rblock-head">
                              <strong>{blk.label}</strong>
                              {isWin && <span className="ms__tag ms__tag--ok">Winner pick</span>}
                            </div>
                            <span className="ms__rblock-meta">
                              Pre-reveal spread: <strong>{blk.spread_score.toFixed(4)}</strong>
                            </span>
                            <span className="ms__rblock-meta">
                              Selected by: {blk.selected_by.length > 0 ? blk.selected_by.map((s) => SELECTOR_SHORT[s] ?? s).join(', ') : 'none'}
                            </span>
                            <span className="ms__rblock-cta">
                              {isPicked ? 'Revealed below ↓' : `Reveal ${blk.label} →`}
                            </span>
                          </button>
                        )
                      })}
                    </div>

                    {activeRevealedBlock && (() => {
                      const ar = activeRevealedBlock.after_reveal
                      const out = OUTCOME_LABEL[ar.outcome_vs_before] ?? { text: ar.outcome_vs_before, cls: '' }
                      return (
                        <div className="ms__replay-after" role="region" aria-label="Post-reveal verdict update">
                          <div className="ms__headrow">
                            <strong>
                              Revealed {activeRevealedBlock.label} ({activeRevealedBlock.revealed_viirs_d.toLocaleString('en-US')} fire / {activeRevealedBlock.revealed_viirs_o.toLocaleString('en-US')} clear · VIIRS {activeRevealedBlock.revealed_viirs_rate.toFixed(4)})
                            </strong>
                            <span className={`ms__tag ${out.cls}`}>{out.text}</span>
                          </div>
                          <dl className="ms__kv" style={{ marginTop: 10 }}>
                            <div>
                              <dt>Updated {ar.combined_days_count}-day VIIRS → AI</dt>
                              <dd><span className="ms__nowrap">{ar.combined_viirs_rate.toFixed(4)} → <strong>{ar.ai_pred_rate.toFixed(4)}</strong></span></dd>
                            </div>
                            <div>
                              <dt>Updated Δ vs. gate (±{ar.ai_gate_threshold.toFixed(4)})</dt>
                              <dd><strong className="ms__nowrap">{ar.ai_effect_vs_baseline >= 0 ? '+' : ''}{ar.ai_effect_vs_baseline.toFixed(4)}</strong></dd>
                            </div>
                            <div>
                              <dt>Verdict change</dt>
                              <dd>
                                {VERDICT_LABEL[activeReplay.before_masked.ai_verdict]} → <strong>{VERDICT_LABEL[ar.ai_verdict]}</strong>
                              </dd>
                            </div>
                            <div>
                              <dt>Aqua reference &amp; rate error</dt>
                              <dd>
                                <strong>{VERDICT_LABEL[activeReplay.aqua_reference_direction]}</strong> ({activeReplay.aqua_full_target_rate.toFixed(4)}) · <span className="ms__nowrap">|err| {activeReplay.before_masked.abs_error_vs_aqua.toFixed(4)} → <strong>{ar.abs_error_vs_aqua.toFixed(4)}</strong></span>
                              </dd>
                            </div>
                          </dl>
                        </div>
                      )
                    })()}
                  </>
                )}
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  )
}
