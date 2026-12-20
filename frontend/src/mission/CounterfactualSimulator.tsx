import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import evidence from '../content/counterfactualEvidence.json'
import { FACTS } from '../content/facts'
import { playSfx, preloadSfx } from '../lib/sfx'
import type { ProfessorMood } from '../story/Professor'
import CounterfactualStage3D, { type OrbitalShard } from './CounterfactualStage3D'
import './counterfactualSimulator.css'

const Professor = lazy(() => import('../story/Professor'))

type SimTab = 'blocks_month' | 'three_day'
type MethodKey = 'residual_ai' | 'a_h' | 'seasonal' | 'raw'
type RegionId = keyof typeof evidence.region_specs
type MissionId = 'cp1' | 'cp2' | 'cp3' | 'cp4' | 'sandbox'

const STORAGE_KEY = 'the-third-eye-sim-checkpoints-v1'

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

interface MissionDef {
  id: Exclude<MissionId, 'sandbox'>
  step: string
  shortTitle: string
  title: string
  tab: SimTab
  caseId: string
  replayId?: string
  defaultMethod: MethodKey
  objective: string
  hint: string
  successCopy: string
}

const MISSIONS: MissionDef[] = [
  {
    id: 'cp1',
    step: '01',
    shortTitle: 'Break a Headline',
    title: 'Collapse a real NASA trend (k* = 1)',
    tab: 'blocks_month',
    caseId: 'GAUL-826:2022-09',
    defaultMethod: 'residual_ai',
    objective: 'Click 1 orbital shard (try 2022-W36) to eject it from orbit and collapse British Columbia’s Sep 2022 Increase into Insufficient evidence.',
    hint: 'Not every week carries equal weight — ejecting 2022-W36 (peak fire week) pushes Δ inside the ±0.0233 uncertainty gate.',
    successCopy: 'Checkpoint cleared: losing 1 week (7 days) collapses the published Increase into Insufficient evidence (k* = 1, d* = 7d).',
  },
  {
    id: 'cp2',
    step: '02',
    shortTitle: 'Test a Fire Giant',
    title: 'Stress-test a resilient fire surge',
    tab: 'blocks_month',
    caseId: 'GAUL-826:2023-09',
    defaultMethod: 'residual_ai',
    objective: 'Knock out at least 2 orbital shards on British Columbia’s Sep 2023 fire surge and test whether any outage can erase Increase.',
    hint: 'Click any 2 orbital shards to simulate a 14-day blackout while keeping at least 1 shard active.',
    successCopy: 'Checkpoint cleared: Increase survives every non-empty subset — yet the production completeness rule still withholds incomplete calendars.',
  },
  {
    id: 'cp3',
    step: '03',
    shortTitle: '3-Day Gambit',
    title: 'Spend a 3-day recovery budget',
    tab: 'three_day',
    caseId: 'GAUL-3218:2025-06',
    replayId: 'GAUL-3218:2025-06__mid_month_9d',
    defaultMethod: 'residual_ai',
    objective: '9 mid-month days are ejected. Restore exactly 1 three-day shard (3-day budget) that keeps Decrease accurate against Aqua.',
    hint: 'Two candidate blocks pull Δ inside the uncertainty margin; one preserves Decrease at MAE 0.000038.',
    successCopy: 'Checkpoint cleared: restoring Days 16–18 alone keeps Decrease aligned with Aqua (MAE 0.000038). Uncertainty spread selects it without seeing hidden counts.',
  },
  {
    id: 'cp4',
    step: '04',
    shortTitle: 'Archive Trap',
    title: 'Expose a Raw VIIRS false alarm',
    tab: 'blocks_month',
    caseId: 'GAUL-3218:2024-07',
    defaultMethod: 'residual_ai',
    objective: '11 NASA VIIRS files are genuinely missing (amber-rimmed partial shards). Switch Calibration lens to Raw VIIRS to expose the false Decrease.',
    hint: 'Switch Calibration lens below from Residual AI + gate to Raw VIIRS.',
    successCopy: 'Checkpoint cleared: Raw VIIRS falsely calls Decrease (−0.0376) on an incomplete 20/31-day archive while Aqua actually rose (+0.1190).',
  },
]

function loadCompleted(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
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

function DecisionGateGauge({
  effect,
  gate,
  aquaEffect,
  verdictLabel,
  verdictState,
}: {
  effect: number | null
  gate: number
  aquaEffect: number | null
  verdictLabel: string
  verdictState: 'holds' | 'withheld' | 'false_alarm'
}) {
  const maxAbs = Math.max(gate * 2.25, Math.abs(effect ?? 0) * 1.18, Math.abs(aquaEffect ?? 0) * 1.18, 0.05)
  const toPct = (v: number) => Math.max(2, Math.min(98, 50 + (v / maxAbs) * 46))
  const gateLeft = toPct(-gate)
  const gateRight = toPct(gate)
  const needlePct = effect !== null ? toPct(effect) : 50
  const aquaPct = aquaEffect !== null ? toPct(aquaEffect) : null

  return (
    <div className="cf-gauge" aria-label={`Decision gate meter: ${verdictLabel}`}>
      <div className="cf-gauge__head">
        <span>Uncertainty Gate Vernier</span>
        <strong className={`cf-gauge__state is-${verdictState}`}>
          {verdictLabel} · Δ {effect !== null ? `${effect >= 0 ? '+' : ''}${effect.toFixed(4)}` : '—'} / ±{gate.toFixed(4)}
        </strong>
      </div>
      <div className="cf-gauge__track">
        <span className="cf-gauge__zero" aria-hidden="true" />
        <span
          className="cf-gauge__band"
          style={{ left: `${gateLeft}%`, width: `${Math.max(2, gateRight - gateLeft)}%` }}
          title={`Uncertainty gate band: ±${gate.toFixed(4)}`}
        />
        {aquaPct !== null && (
          <span
            className="cf-gauge__aqua"
            style={{ left: `${aquaPct}%` }}
            title={`Same-sensor Aqua reference Δ ${aquaEffect! >= 0 ? '+' : ''}${aquaEffect!.toFixed(4)}`}
          />
        )}
        <span className={`cf-gauge__needle is-${verdictState}`} style={{ left: `${needlePct}%` }} />
      </div>
      <div className="cf-gauge__scale">
        <span>−{maxAbs.toFixed(2)} Decrease</span>
        <span>Inside ±{gate.toFixed(4)} → Withhold</span>
        <span>+{maxAbs.toFixed(2)} Increase</span>
      </div>
    </div>
  )
}

export default function CounterfactualSimulator({ activeCaseId }: { activeCaseId?: string }) {
  const [missionId, setMissionId] = useState<MissionId>(() => {
    if (activeCaseId && activeCaseId !== 'GAUL-826:2022-09' && evidence.months.some((m) => m.case_id === activeCaseId)) {
      return 'sandbox'
    }
    return 'cp1'
  })
  const [completed, setCompleted] = useState<Record<string, boolean>>(loadCompleted)
  const [simTab, setSimTab] = useState<SimTab>('blocks_month')
  const [monthId, setMonthId] = useState(() => {
    if (activeCaseId && evidence.months.some((m) => m.case_id === activeCaseId)) return activeCaseId
    return 'GAUL-826:2022-09'
  })
  const [hiddenBlocks, setHiddenBlocks] = useState<Record<string, boolean>>({})
  const [method, setMethod] = useState<MethodKey>('residual_ai')
  const [replayId, setReplayId] = useState(evidence.three_day_replays[0].replay_id)
  const [restoredBlocks, setRestoredBlocks] = useState<[boolean, boolean, boolean]>([false, false, false])
  const [hoveredShardId, setHoveredShardId] = useState<string | null>(null)
  const [paused3d, setPaused3d] = useState(false)
  const [showOrez3d, setShowOrez3d] = useState(false)
  const [wrongBeepNote, setWrongBeepNote] = useState<string | null>(null)
  const lastCelebrated = useRef<string | null>(null)

  useEffect(() => { preloadSfx() }, [])
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(completed)) } catch { /* ignore */ }
  }, [completed])

  useEffect(() => {
    if (activeCaseId && evidence.months.some((m) => m.case_id === activeCaseId)) {
      setSimTab('blocks_month')
      setMonthId(activeCaseId)
      setHiddenBlocks({})
      setWrongBeepNote(null)
      const matching = MISSIONS.find((m) => m.tab === 'blocks_month' && m.caseId === activeCaseId)
      setMissionId(matching ? matching.id : 'sandbox')
    }
  }, [activeCaseId])

  const caMonths = useMemo(() => evidence.months.filter((m) => m.region_id === 'GAUL-3218'), [])
  const bcMonths = useMemo(() => evidence.months.filter((m) => m.region_id === 'GAUL-826'), [])

  const activeMonth = useMemo(
    () => evidence.months.find((m) => m.case_id === monthId) ?? evidence.months[0],
    [monthId],
  )
  const activeReplay = useMemo(
    () => evidence.three_day_replays.find((r) => r.replay_id === replayId) ?? evidence.three_day_replays[0],
    [replayId],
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

  const maskKey = restoredBlocks.map((b) => (b ? '1' : '0')).join('') as keyof typeof activeReplay.subsets
  const activeSubset = activeReplay.subsets[maskKey]
  const summary = evidence.issued_stability_summary
  const activeMethodReadout = monthEval.live.methods[method]
  const activeMission = missionId === 'sandbox' ? null : MISSIONS.find((m) => m.id === missionId) ?? null

  const selectMission = (id: MissionId, playSound = true) => {
    if (playSound) playSfx('mode')
    setMissionId(id)
    setWrongBeepNote(null)
    setHoveredShardId(null)
    if (id === 'sandbox') return
    const def = MISSIONS.find((m) => m.id === id)
    if (!def) return
    setSimTab(def.tab)
    setMethod(def.defaultMethod)
    if (def.tab === 'blocks_month') {
      setMonthId(def.caseId)
      setHiddenBlocks({})
    } else if (def.replayId) {
      setReplayId(def.replayId)
      setRestoredBlocks([false, false, false])
    }
  }

  const missionMet = useMemo(() => {
    if (!activeMission) return false
    switch (activeMission.id) {
      case 'cp1':
        return (
          simTab === 'blocks_month' &&
          activeMonth.case_id === 'GAUL-826:2022-09' &&
          method === 'residual_ai' &&
          monthEval.hiddenList.length >= 1 &&
          monthEval.live.methods.residual_ai.label === 'insufficient_evidence'
        )
      case 'cp2':
        return (
          simTab === 'blocks_month' &&
          activeMonth.case_id === 'GAUL-826:2023-09' &&
          method === 'residual_ai' &&
          monthEval.hiddenList.length >= 2 &&
          monthEval.keptCount >= 1 &&
          monthEval.live.methods.residual_ai.label === 'increase'
        )
      case 'cp3':
        return (
          simTab === 'three_day' &&
          activeReplay.replay_id === 'GAUL-3218:2025-06__mid_month_9d' &&
          maskKey === '001'
        )
      case 'cp4':
        return (
          simTab === 'blocks_month' &&
          activeMonth.case_id === 'GAUL-3218:2024-07' &&
          method === 'raw' &&
          monthEval.hiddenList.length === 0 &&
          activeMethodReadout.label === 'decrease'
        )
    }
  }, [activeMission, simTab, activeMonth.case_id, monthEval, activeReplay.replay_id, maskKey, method, activeMethodReadout.label])

  useEffect(() => {
    if (activeMission && missionMet && !completed[activeMission.id]) {
      setCompleted((prev) => ({ ...prev, [activeMission.id]: true }))
      if (lastCelebrated.current !== activeMission.id) {
        lastCelebrated.current = activeMission.id
        playSfx('mode')
      }
      setWrongBeepNote(null)
    }
  }, [activeMission, missionMet, completed])

  const completedCount = MISSIONS.filter((m) => completed[m.id]).length
  const nextMission: MissionId | null = useMemo(() => {
    if (missionId === 'cp1') return 'cp2'
    if (missionId === 'cp2') return 'cp3'
    if (missionId === 'cp3') return 'cp4'
    if (missionId === 'cp4') return 'sandbox'
    return null
  }, [missionId])

  const toggleBlock = (blockId: string) => {
    const blk = activeMonth.blocks.find((b) => b.block_id === blockId)
    if (!blk || blk.status === 'genuinely_unavailable') return
    playSfx('skip')
    setWrongBeepNote(null)
    setHiddenBlocks((prev) => {
      const next = { ...prev, [blockId]: !prev[blockId] }
      if (activeMission?.id === 'cp1' && activeMonth.case_id === 'GAUL-826:2022-09' && next[blockId]) {
        if (blockId === '2022-W38' || blockId === '2022-09-edge') {
          setWrongBeepNote(`${blockId} was not load-bearing — Increase survived. Try ejecting 2022-W36 (peak fire week).`)
        }
      }
      return next
    })
  }

  const toggleReplayBlock = (idx: number) => {
    setRestoredBlocks((prev) => {
      const next: [boolean, boolean, boolean] = [...prev] as [boolean, boolean, boolean]
      next[idx] = !next[idx]
      const nextMask = next.map((b) => (b ? '1' : '0')).join('')
      if (activeMission?.id === 'cp3' && activeReplay.replay_id === 'GAUL-3218:2025-06__mid_month_9d') {
        if (nextMask === '100' || nextMask === '010') {
          playSfx('wrong')
          setWrongBeepNote(`${activeReplay.blocks[idx].label} pushed Δ inside ±0.0219 (Insufficient evidence). Eject it and test Days 16–18.`)
        } else if (nextMask === '001') {
          setWrongBeepNote(null)
        } else {
          playSfx('skip')
          setWrongBeepNote(next.filter(Boolean).length > 1 ? 'Budget is 3 days (1 shard only). Eject extra shards to lock a single pick.' : null)
        }
      } else {
        playSfx('skip')
      }
      return next
    })
  }

  const stageShards: OrbitalShard[] = useMemo(() => {
    if (simTab === 'blocks_month') {
      const isSelectable = (status: string) => status === 'recorded' || status === 'partially_recorded'
      return activeMonth.blocks.map((b) => {
        const isUnavail = b.status === 'genuinely_unavailable'
        const isPartial = b.status === 'partially_recorded'
        const isHidden = !isUnavail && !!hiddenBlocks[b.block_id]
        let impactPreview: string | undefined
        if (!isUnavail) {
          const nextHidden = { ...hiddenBlocks, [b.block_id]: !isHidden }
          const nextKept = activeMonth.blocks.filter((x) => isSelectable(x.status) && !nextHidden[x.block_id])
          const nextLive = predictLive(
            activeMonth.region_id as RegionId,
            nextKept.reduce((s, x) => s + x.viirs_d, 0),
            nextKept.reduce((s, x) => s + x.viirs_o, 0),
            nextKept.reduce((s, x) => s + x.days_with_file, 0),
            activeMonth.month,
            activeMonth.aqua_baseline_rate,
            activeMonth.practical_margin_tau,
            activeMonth.seasonal_factor,
          )
          const nextRead = nextLive.methods[method]
          const verb = isHidden ? 'Restore' : 'Eject'
          const nextLbl = VERDICT_LABELS[nextRead.label] ?? nextRead.label
          if (nextRead.effect !== null) {
            const deltaText = `${nextRead.effect >= 0 ? '+' : ''}${nextRead.effect.toFixed(4)}`
            impactPreview = `${verb} → Δ ${deltaText} (${nextLbl})`
          } else {
            impactPreview = `${verb} → ${nextLbl} (0 active days)`
          }
        }
        return {
          id: b.block_id,
          label: b.kind === 'boundary_remainder' ? `Boundary (${b.days_in_period}d)` : b.block_id,
          dates: b.kind === 'boundary_remainder' ? `Edge days (${b.days_with_file}/${b.days_in_period}d)` : `${b.start_date.slice(5)} → ${b.end_date.slice(5)}`,
          weight: b.days_in_period,
          status: isUnavail ? 'genuinely_unavailable' : isHidden ? 'intentionally_hidden' : isPartial ? 'partially_recorded' : 'recorded',
          rate: b.viirs_rate,
          interactive: !isUnavail,
          isRecommended: activeMission?.id === 'cp1' && !completed.cp1 && b.block_id === '2022-W36',
          impactPreview,
        }
      })
    }
    const visibleDays = activeReplay.visible_days_before
    return [
      {
        id: '__visible_base__',
        label: `Visible NASA Orbit (${visibleDays}d)`,
        dates: 'Observed baseline days (locked)',
        weight: visibleDays,
        status: 'recorded',
        rate: activeReplay.subsets['000'].viirs_rate,
        interactive: false,
      },
      ...activeReplay.blocks.map((bl, idx) => {
        const nextRestored = [...restoredBlocks] as [boolean, boolean, boolean]
        nextRestored[idx] = !nextRestored[idx]
        const nextKey = nextRestored.map((x) => (x ? '1' : '0')).join('') as keyof typeof activeReplay.subsets
        const nextSub = activeReplay.subsets[nextKey].methods.residual_ai
        const verb = restoredBlocks[idx] ? 'Eject' : 'Restore'
        const effStr = nextSub.effect !== null ? `${nextSub.effect >= 0 ? '+' : ''}${nextSub.effect.toFixed(4)}` : '—'
        return {
          id: `replay-${idx}`,
          label: bl.label,
          dates: `3-day candidate · spread ${bl.spread_score.toFixed(4)}`,
          weight: 4.5,
          status: (restoredBlocks[idx] ? 'recorded' : 'intentionally_hidden') as OrbitalShard['status'],
          rate: bl.viirs_rate,
          interactive: true,
          isRecommended: activeMission?.id === 'cp3' && !completed.cp3 && idx === 2,
          impactPreview: `${verb} → Δ ${effStr} (${VERDICT_LABELS[nextSub.label] ?? nextSub.label})`,
        }
      }),
    ]
  }, [simTab, activeMonth, hiddenBlocks, method, activeReplay, restoredBlocks, activeMission, completed])

  const handleStageToggle = (id: string) => {
    if (simTab === 'blocks_month') toggleBlock(id)
    else if (id.startsWith('replay-')) {
      const idx = Number(id.slice('replay-'.length))
      if (!Number.isNaN(idx)) toggleReplayBlock(idx)
    }
  }

  const currentEffect = simTab === 'blocks_month' ? activeMethodReadout.effect : activeSubset.methods.residual_ai.effect
  const currentGate = simTab === 'blocks_month' ? activeMethodReadout.gate : activeSubset.methods.residual_ai.gate
  const currentLabel = simTab === 'blocks_month' ? activeMethodReadout.label : activeSubset.methods.residual_ai.label
  const aquaRefLabel = simTab === 'blocks_month' ? activeMonth.aqua_reference_label : activeReplay.aqua_reference_direction
  const aquaEffect = simTab === 'blocks_month'
    ? (activeMonth.aqua_target_rate !== null ? activeMonth.aqua_target_rate - activeMonth.aqua_baseline_rate : null)
    : activeReplay.aqua_full_target_rate - activeReplay.aqua_baseline_rate

  const verdictState: 'holds' | 'withheld' | 'false_alarm' = useMemo(() => {
    if (currentLabel === 'insufficient_evidence' || currentLabel === 'within_margin' || currentLabel === 'unavailable') return 'withheld'
    if (currentLabel !== aquaRefLabel) return 'false_alarm'
    return 'holds'
  }, [currentLabel, aquaRefLabel])

  const coverageFrac = simTab === 'blocks_month'
    ? monthEval.daysObs / Math.max(1, activeMonth.days_in_month)
    : activeSubset.days_observed / Math.max(1, activeReplay.days_in_month)

  const effectRatio = currentEffect !== null && currentGate > 0 ? Math.abs(currentEffect) / currentGate : 0

  const orezMood: ProfessorMood = useMemo(() => {
    if (wrongBeepNote) return 'wrong'
    if (activeMission && missionMet) return 'correct'
    if (verdictState === 'false_alarm') return 'reveal'
    if (activeMission) return 'thinking'
    return 'explaining'
  }, [wrongBeepNote, activeMission, missionMet, verdictState])

  const orezSpeech = useMemo(() => {
    if (wrongBeepNote) return wrongBeepNote
    if (activeMission) return missionMet ? activeMission.successCopy : activeMission.objective
    if (verdictState === 'false_alarm') {
      return `Alert: ${METHOD_LABELS[method]} calls ${VERDICT_LABELS[currentLabel]}, contradicting same-sensor Aqua (${VERDICT_LABELS[aquaRefLabel]}).`
    }
    const focusLabel = simTab === 'three_day'
      ? `${activeReplay.region_name} · ${activeReplay.period_label}`
      : `${activeMonth.region_name} · ${activeMonth.period_label}`
    return `Free Sandbox (${focusLabel}). Click any 3D shard to eject or restore NASA calendar blocks.`
  }, [wrongBeepNote, activeMission, missionMet, verdictState, method, currentLabel, aquaRefLabel, simTab, activeReplay.region_name, activeReplay.period_label, activeMonth.region_name, activeMonth.period_label])

  const witnessLabel = useMemo(() => {
    const ids = activeMonth.d_star_block_ids ?? []
    if (!ids.length) return ''
    return ids.map((id) => {
      const blk = activeMonth.blocks.find((b) => b.block_id === id)
      return blk ? `${blk.block_id} (${blk.start_date} to ${blk.end_date})` : id
    }).join(', ')
  }, [activeMonth])

  const exportMarkdownCertificate = () => {
    const m = activeMonth
    const r = activeMethodReadout
    const hiddenNames = monthEval.hiddenList.map((b) => b.block_id).join(', ') || 'None (0 hidden — full recorded calendar)'
    const kLine = !m.paired_comparison_eligible
      ? (m.ineligible_reason_plain ?? `Archive incomplete (${m.viirs_days_with_file}/${m.days_in_month} VIIRS days); withheld by production coverage rule.`)
      : m.published_ai_label === 'insufficient_evidence'
        ? 'Residual AI block stability: withheld inside frozen uncertainty margin on full calendar.'
        : m.k_star_blocks === null
          ? `Residual AI block stability: survives every non-empty in-month block subset (1-block drop stability ${m.stability_1_block_drop_pct}%; 2-block drop stability ${m.stability_2_block_drop_pct}%).`
          : `Residual AI block stability: k* = ${m.k_star_blocks} block(s), d* = ${m.d_star_days} days removed via ${witnessLabel || m.d_star_block_ids?.join(', ')} collapses verdict (1-block stability ${m.stability_1_block_drop_pct}%).`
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
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Stability Certificate · ${escHtml(m.region_name)} ${escHtml(m.period_label)}</title><style>body{font:15px/1.5 system-ui,sans-serif;color:#182429;background:#f2f4f4;margin:0;padding:24px}main{max-width:860px;margin:auto;background:#fff;padding:32px;border-top:5px solid #8c5a0a}h1{margin:.2em 0;font:600 1.8em Georgia,serif}table{width:100%;border-collapse:collapse;margin:14px 0;font-variant-numeric:tabular-nums}th,td{border-bottom:1px solid #d2dada;padding:6px;text-align:right}th:first-child,td:first-child,th:nth-child(2),td:nth-child(2),th:nth-child(4),td:nth-child(4){text-align:left}thead th{background:#edf3f2}code{font-size:.88em}@media print{body{background:#fff;padding:0}main{padding:0;border:none}}</style></head><body><main><b>THE THIRD EYE · COUNTERFACTUAL STABILITY CERTIFICATE</b><h1>${escHtml(m.region_name)} · ${escHtml(m.period_label)} (${escHtml(m.case_id)})</h1><p><strong>Residual AI block stability:</strong> <strong>Published verdict:</strong> ${escHtml(VERDICT_LABELS[m.published_ai_label])} · <strong>Aqua reference:</strong> ${escHtml(VERDICT_LABELS[m.aqua_reference_label])} · <strong>k* / d* tipping point:</strong> ${m.k_star_blocks === null ? (m.paired_comparison_eligible && m.published_ai_label !== 'insufficient_evidence' ? 'Survives all non-empty in-month subsets' : 'Not issued') : `k* = ${m.k_star_blocks} block(s) · d* = ${m.d_star_days} days (${escHtml(witnessLabel)})`} · <strong>1-block stability:</strong> ${m.stability_1_block_drop_pct !== null ? `${m.stability_1_block_drop_pct}%` : 'n/a'} · <strong>2-block stability:</strong> ${m.stability_2_block_drop_pct !== null ? `${m.stability_2_block_drop_pct}%` : 'n/a'}</p><p><strong>Counterfactual state (${escHtml(METHOD_LABELS[method])}):</strong> ${monthEval.daysObs}/${m.days_in_month} days active → rate ${r.rate?.toFixed(6) ?? '—'}, Δ ${r.effect !== null ? (r.effect >= 0 ? '+' : '') + r.effect.toFixed(6) : '—'}, gate ±${r.gate.toFixed(6)}, verdict <strong>${escHtml(VERDICT_LABELS[r.label])}</strong> (${monthEval.productionComplete ? 'Eligible' : 'Withheld — incomplete calendar'}).</p><table><thead><tr><th>Block</th><th>Kind</th><th>Days</th><th>Status</th><th>VIIRS D</th><th>VIIRS O</th><th>Rate</th></tr></thead><tbody>${rows}</tbody></table><p><strong>Benchmark SHA-256:</strong> <code>${escHtml(FACTS.benchmark.sha256)}</code> · Reproduce: <code>python benchmark/counterfactual_stability.py</code></p></main></body></html>`
    downloadBlob(`stability-certificate-${m.case_id.replace(':', '_')}.html`, html, 'text/html')
  }

  return (
    <section id="counterfactual-sim" className="cf-sim" aria-labelledby="cf-sim-title">
      <header className="cf-sim__head">
        <div>
          <h2 id="cf-sim-title" className="res-chapter__title">Stress-test wildfire headlines in orbit</h2>
          <p className="res-chapter__lead">
            Knock individual NASA calendar blocks out of orbit to find each headline’s breaking point (k* / d*) across all 96 open months.
          </p>
        </div>
        <div className="cf-sim__head-right">
          <div className="cf-sim__progress-badge" aria-label={`Mission checkpoints completed: ${completedCount} of ${MISSIONS.length}`}>
            <span>Checkpoints</span>
            <strong>{completedCount} / {MISSIONS.length}</strong>
          </div>
          <button
            type="button"
            className="cf-orez-toggle"
            aria-pressed={showOrez3d}
            onClick={() => setShowOrez3d((v) => !v)}
          >
            {showOrez3d ? 'Hide 3D Orez' : 'Summon 3D Orez'}
          </button>
        </div>
      </header>

      {/* Borderless Stepped Mission Track */}
      <nav className="cf-missions" aria-label="Counterfactual mission checkpoints">
        {MISSIONS.map((m) => {
          const isCurrent = missionId === m.id
          const isDone = !!completed[m.id]
          return (
            <button
              key={m.id}
              type="button"
              className={`cf-mission-btn ${isCurrent ? 'is-active' : ''} ${isDone ? 'is-done' : ''}`}
              aria-current={isCurrent ? 'step' : undefined}
              onClick={() => selectMission(m.id)}
            >
              <span className="cf-mission-btn__num">{isDone ? '✓' : m.step}</span>
              <span className="cf-mission-btn__label">{m.shortTitle}</span>
            </button>
          )
        })}
        <button
          type="button"
          className={`cf-mission-btn cf-mission-btn--sandbox ${missionId === 'sandbox' ? 'is-active' : ''}`}
          aria-current={missionId === 'sandbox' ? 'step' : undefined}
          onClick={() => selectMission('sandbox')}
        >
          <span className="cf-mission-btn__num">∞</span>
          <span className="cf-mission-btn__label">Free Sandbox</span>
        </button>
      </nav>

      {/* FULL-WIDTH EDGE-TO-EDGE 3D ORBITAL ASTROLABE */}
      <CounterfactualStage3D
        regionId={(simTab === 'blocks_month' ? activeMonth.region_id : activeReplay.region_id) as 'GAUL-3218' | 'GAUL-826'}
        shards={stageShards}
        hoveredShardId={hoveredShardId}
        onHoverShard={setHoveredShardId}
        onToggleShard={handleStageToggle}
        verdictState={verdictState}
        coverageFrac={coverageFrac}
        effectRatio={effectRatio}
        paused={paused3d}
        onTogglePause={() => setPaused3d((p) => !p)}
        modeLabel={
          simTab === 'blocks_month'
            ? `${activeMonth.region_name} · ${activeMonth.period_label}`
            : `3-Day Recovery · ${activeReplay.region_name} ${activeReplay.period_label}`
        }
        missionPill={activeMission ? `${activeMission.step} · ${activeMission.shortTitle}` : 'SANDBOX'}
        verdictBadge={VERDICT_LABELS[currentLabel] ?? currentLabel}
      />

      {/* ASYMMETRIC ARCHITECTURAL DECK BELOW THE 3D STAGE */}
      <div className="cf-deck">
        <aside className={`cf-commander ${missionMet ? 'is-cleared' : ''}`} aria-live="polite">
          <div className="cf-commander__top">
            {showOrez3d && (
              <div className="cf-commander__avatar" aria-hidden="true">
                <Suspense fallback={<div className="cf-commander__fallback">OR</div>}>
                  <Professor mood={orezMood} paused={paused3d} />
                </Suspense>
              </div>
            )}
            <div className="cf-commander__meta">
              <span className="cf-commander__kicker">
                {activeMission
                  ? (completed[activeMission.id] ? `CHECKPOINT ${activeMission.step} CLEARED` : `MISSION ${activeMission.step} OF 04`)
                  : 'FREE SANDBOX MODE'}
              </span>
              <h3 className="cf-commander__title">
                {activeMission ? activeMission.title : 'Explore all 96 open NASA months'}
              </h3>
              <p className="cf-commander__speech">{orezSpeech}</p>
            </div>
          </div>

          {activeMission && !completed[activeMission.id] && !wrongBeepNote && (
            <p className="cf-commander__hint"><strong>Tactical clue:</strong> {activeMission.hint}</p>
          )}

          <div className="cf-commander__actions">
            {activeMission && completed[activeMission.id] && nextMission && (
              <button type="button" className="cf-btn-primary" onClick={() => selectMission(nextMission)}>
                {nextMission === 'sandbox' ? 'Unlock Free Sandbox →' : 'Next Checkpoint →'}
              </button>
            )}
            {simTab === 'blocks_month' && monthEval.hiddenList.length > 0 && (
              <button type="button" className="chip chip--quiet" onClick={() => { playSfx('skip'); setHiddenBlocks({}); setWrongBeepNote(null) }}>
                Restore all shards
              </button>
            )}
            {simTab === 'three_day' && restoredBlocks.some(Boolean) && (
              <button type="button" className="chip chip--quiet" onClick={() => { playSfx('skip'); setRestoredBlocks([false, false, false]); setWrongBeepNote(null) }}>
                Eject all 9 days
              </button>
            )}
          </div>

          <div className="cf-commander__bench" aria-label="Open benchmark fragility totals">
            <div><span>Issued</span><strong>{summary.n_issued_open_months}</strong></div>
            <div><span>k* = 1 fragile</span><strong>{summary.k_star_1_block_fragile}/{summary.n_issued_open_months}</strong></div>
            <div><span>1-blk stability</span><strong>{summary.mean_1_block_drop_stability_pct}%</strong></div>
            <div><span>All subsets hold</span><strong>{summary.survives_all_nonempty_block_subsets}/{summary.n_issued_open_months}</strong></div>
          </div>
        </aside>

        <div className="cf-controls-col">
          <DecisionGateGauge
            effect={currentEffect}
            gate={currentGate}
            aquaEffect={aquaEffect}
            verdictLabel={VERDICT_LABELS[currentLabel] ?? currentLabel}
            verdictState={verdictState}
          />

          <div className="cf-console">
            <div className="res-seg" role="tablist" aria-label="Simulator modes">
              <button
                type="button"
                role="tab"
                aria-selected={simTab === 'blocks_month'}
                className={`res-seg__btn ${simTab === 'blocks_month' ? 'is-active' : ''}`}
                onClick={() => { playSfx('mode'); setSimTab('blocks_month') }}
              >
                In-month outages (96m)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={simTab === 'three_day'}
                className={`res-seg__btn ${simTab === 'three_day' ? 'is-active' : ''}`}
                onClick={() => { playSfx('mode'); setSimTab('three_day') }}
              >
                3-day recovery gambit
              </button>
            </div>

            <div className="cf-sim__controls">
              <label htmlFor="cf-month-select">
                Real NASA month (all 96 open months)
                <select
                  id="cf-month-select"
                  value={activeMonth.case_id}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setSimTab('blocks_month')
                    setMonthId(nextId)
                    setHiddenBlocks({})
                    setWrongBeepNote(null)
                    const matching = MISSIONS.find((m) => m.tab === 'blocks_month' && m.caseId === nextId)
                    setMissionId(matching ? matching.id : 'sandbox')
                  }}
                >
                  {[
                    { label: 'California (48 open months)', list: caMonths },
                    { label: 'British Columbia (48 open months)', list: bcMonths },
                  ].map((grp) => (
                    <optgroup key={grp.label} label={grp.label}>
                      {grp.list.map((m) => (
                        <option key={m.case_id} value={m.case_id}>
                          {m.region_name} · {m.period_label} ({m.paired_comparison_eligible ? (m.k_star_blocks ? `k* = ${m.k_star_blocks} · d* = ${m.d_star_days}d` : m.published_ai_label === 'insufficient_evidence' ? 'withheld' : 'all subsets hold') : `ineligible · VIIRS ${m.viirs_days_with_file}/${m.days_in_month}d · Aqua ${m.aqua_days_with_file}/${m.days_in_month}d`})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              {simTab === 'blocks_month' ? (
                <label htmlFor="cf-method-select">
                  Calibration lens
                  <select
                    id="cf-method-select"
                    value={method}
                    onChange={(e) => { playSfx('skip'); setMethod(e.target.value as MethodKey) }}
                  >
                    {(Object.keys(METHOD_LABELS) as MethodKey[]).map((k) => (
                      <option key={k} value={k}>{METHOD_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <label htmlFor="cf-replay-select">
                  Constructed 9-day outage replay
                  <select
                    id="cf-replay-select"
                    value={activeReplay.replay_id}
                    onChange={(e) => {
                      const nextReplay = e.target.value
                      setReplayId(nextReplay)
                      setRestoredBlocks([false, false, false])
                      setWrongBeepNote(null)
                      setMissionId(nextReplay === 'GAUL-3218:2025-06__mid_month_9d' ? 'cp3' : 'sandbox')
                    }}
                  >
                    {evidence.three_day_replays.map((r) => (
                      <option key={r.replay_id} value={r.replay_id}>
                        {r.region_name} · {r.period_label} — {r.mask_label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SYNCED ORBITAL SHARD KEYS + HAIRLINE TELEMETRY READOUT */}
      {simTab === 'blocks_month' ? (
        <div className="cf-sim__panel">
          <div className="cf-sim__weeks" role="group" aria-label="Exact in-month NASA observation shards">
            {activeMonth.blocks.map((b) => {
              const isUnavail = b.status === 'genuinely_unavailable'
              const isPartial = b.status === 'partially_recorded'
              const isHidden = !isUnavail && !!hiddenBlocks[b.block_id]
              const isHovered = hoveredShardId === b.block_id
              const stateLabel = isUnavail
                ? 'Archive gap (locked)'
                : isHidden
                  ? 'Ejected (hidden)'
                  : isPartial
                    ? `Partial (${b.days_with_file}/${b.days_in_period}d · gap locked)`
                    : 'Active in orbit'
              const title = b.kind === 'boundary_remainder' ? `Boundary (${b.days_in_period}d)` : b.block_id
              const dates = b.kind === 'boundary_remainder' ? `In-month edge (${b.days_with_file}/${b.days_in_period}d)` : `${b.start_date.slice(5)} to ${b.end_date.slice(5)}`
              return (
                <button
                  key={b.block_id}
                  type="button"
                  disabled={isUnavail}
                  aria-pressed={isHidden}
                  className={`cf-sim__wk ${isUnavail ? 'is-unavail' : isHidden ? 'is-hidden' : isPartial ? 'is-partial' : 'is-rec'} ${isHovered ? 'is-hovered' : ''}`}
                  onMouseEnter={() => setHoveredShardId(b.block_id)}
                  onMouseLeave={() => setHoveredShardId((cur) => (cur === b.block_id ? null : cur))}
                  onFocus={() => setHoveredShardId(b.block_id)}
                  onBlur={() => setHoveredShardId((cur) => (cur === b.block_id ? null : cur))}
                  onClick={() => toggleBlock(b.block_id)}
                >
                  <span className="cf-sim__wk-id">{title}</span>
                  <span className="cf-sim__wk-dates">{dates}</span>
                  <span className="cf-sim__wk-rate">{b.viirs_rate !== null ? `VIIRS ${b.viirs_rate.toFixed(4)}` : 'No file'}</span>
                  <span className="cf-sim__wk-tag">{stateLabel}</span>
                </button>
              )
            })}
          </div>

          <div className="cf-sim__readout" role="status" aria-live="polite">
            <div>
              <span>Active calendar</span>
              <strong>{monthEval.daysObs}/{activeMonth.days_in_month} observed VIIRS days · {monthEval.keptCount}/{activeMonth.blocks.length} active · {monthEval.hiddenList.length} hidden{activeMonth.partial_blocks_count > 0 ? ` · ${activeMonth.partial_blocks_count} partial` : ''}{activeMonth.unavailable_blocks_count > 0 ? ` · ${activeMonth.unavailable_blocks_count} empty` : ''}</strong>
            </div>
            <div>
              <span>{METHOD_LABELS[method]} estimate</span>
              <strong>
                {activeMethodReadout.rate !== null ? activeMethodReadout.rate.toFixed(4) : '—'}
                {activeMethodReadout.effect !== null && ` (${activeMethodReadout.effect >= 0 ? '+' : ''}${activeMethodReadout.effect.toFixed(4)})`}
              </strong>
            </div>
            <div>
              <span>Counterfactual verdict</span>
              <strong className={verdictState === 'holds' ? 'is-ok' : verdictState === 'false_alarm' ? 'is-bad' : 'is-warn'}>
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
              <strong>Residual AI block stability ({activeMonth.region_name}, {activeMonth.period_label}):</strong>{' '}
              {!activeMonth.paired_comparison_eligible
                ? (activeMonth.ineligible_reason_plain ?? `Archive missing files (${activeMonth.viirs_days_with_file}/${activeMonth.days_in_month} VIIRS days); production rule withholds.`)
                : activeMonth.published_ai_label === 'insufficient_evidence'
                  ? 'Already withheld inside the frozen uncertainty margin on the complete calendar.'
                  : activeMonth.k_star_blocks === null
                    ? `Survives every non-empty in-month block subset (1-block drop stability ${activeMonth.stability_1_block_drop_pct}%; 2-block drop stability ${activeMonth.stability_2_block_drop_pct}%).`
                    : `Tipping point among whole blocks: k* = ${activeMonth.k_star_blocks} block${activeMonth.k_star_blocks === 1 ? '' : 's'} · d* = ${activeMonth.d_star_days} days removed (${witnessLabel}) collapses verdict (1-block stability ${activeMonth.stability_1_block_drop_pct}%).`}
              {activeMonth.most_influential_block && (
                <> Dominant shard: <code>{activeMonth.most_influential_block.block_id}</code> ({activeMonth.most_influential_block.days}d; removal shifts Δ by {activeMonth.most_influential_block.effect_shift_on_removal.toFixed(4)} → {VERDICT_LABELS[activeMonth.most_influential_block.verdict_without_block]}).</>
              )}
            </p>
            <div className="cf-sim__export">
              <button type="button" className="chip chip--quiet" onClick={exportMarkdownCertificate}>Export Certificate (.md)</button>
              <button type="button" className="chip chip--quiet" onClick={exportHtmlCertificate}>Printable Certificate (.html)</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="cf-sim__panel">
          <div className="cf-sim__weeks" role="group" aria-label="Hidden 3-day NASA observation shards">
            {activeReplay.blocks.map((bl, idx) => {
              const on = restoredBlocks[idx]
              const shardKey = `replay-${idx}`
              const isHovered = hoveredShardId === shardKey
              return (
                <button
                  key={bl.label}
                  type="button"
                  aria-pressed={on}
                  className={`cf-sim__wk ${on ? 'is-rec' : 'is-hidden'} ${isHovered ? 'is-hovered' : ''}`}
                  onMouseEnter={() => setHoveredShardId(shardKey)}
                  onMouseLeave={() => setHoveredShardId((cur) => (cur === shardKey ? null : cur))}
                  onFocus={() => setHoveredShardId(shardKey)}
                  onBlur={() => setHoveredShardId((cur) => (cur === shardKey ? null : cur))}
                  onClick={() => toggleReplayBlock(idx)}
                >
                  <span className="cf-sim__wk-id">{bl.label}</span>
                  <span className="cf-sim__wk-dates">VIIRS {bl.viirs_rate.toFixed(4)} · spread {bl.spread_score.toFixed(4)}</span>
                  <span className="cf-sim__wk-tag">{on ? 'Restored (+3 days)' : 'Ejected (click to restore)'}</span>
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
              <strong className={verdictState === 'holds' ? 'is-ok' : 'is-warn'}>±{activeSubset.methods.residual_ai.gate.toFixed(4)} → {VERDICT_LABELS[activeSubset.methods.residual_ai.label]}</strong>
            </div>
            <div>
              <span>Production completeness rule</span>
              <strong>
                {activeSubset.production_calendar_complete
                  ? `Complete calendar · ${VERDICT_LABELS[activeSubset.methods.residual_ai.label]}`
                  : `Withheld — incomplete calendar (MAE ${activeSubset.abs_error_ai_vs_aqua?.toFixed(4)})`}
              </strong>
            </div>
          </div>

          <p className="cf-sim__note">
            Pooled across five simulated 9-day outages in two selected California months (June and September 2025); pre-retrieval selectors never inspect hidden counts.
          </p>

          <details className="res-drawer">
            <summary>Inspect pooled multi-budget acquisition benchmark (5 constructed 9-day replays · zero oracle leakage)</summary>
            <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Leakage-free multi-budget acquisition comparison">
              <table className="ms__table">
                <caption>Pooled multi-budget acquisition across 5 constructed 3-day-block replays in two selected California months (MAE ↓ · correct directions of 5)</caption>
                <thead>
                  <tr>
                    <th scope="col">Budget</th>
                    <th scope="col">Random</th>
                    <th scope="col">Earliest blocks</th>
                    <th scope="col">Pre-reveal E[σ]</th>
                    <th scope="col">Uncertainty spread</th>
                    <th scope="col">Oracle min-σ bound</th>
                  </tr>
                </thead>
                <tbody>
                  {evidence.pooled_three_day_budgets.map((b) => (
                    <tr key={b.budget_days} className={b.budget_days === 3 ? 'is-hi' : ''}>
                      <th scope="row">{b.budget_days}d ({b.budget_blocks} blk)</th>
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
              Pre-retrieval selectors use only visible observations and never inspect hidden detections. At 3 days, uncertainty-aware spread (5/5, MAE 0.0244) matches the post-reveal oracle bound and outperforms random (3.67/5) and earliest/neighbor (3/5).
            </p>
          </details>
        </div>
      )}
    </section>
  )
}
