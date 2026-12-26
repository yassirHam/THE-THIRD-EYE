import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import evidence from '../content/counterfactualEvidence.json'
import { FACTS } from '../content/facts'
import { playSfx, preloadSfx } from '../lib/sfx'
import type { ProfessorMood } from '../story/Professor'
import CounterfactualStage3D, { type OrbitalShard } from './CounterfactualStage3D'
import MonthPicker from './MonthPicker'
import SimulatorChoice from './SimulatorChoice'
import './counterfactualSimulator.css'
import { Investigation, type Clue } from './Investigation'

const Professor = lazy(() => import('../story/Professor'))

export type OrbitalFeedbackKind = 'scan' | 'discovery' | 'miss' | 'wrong' | 'correct'
export interface OrbitalFeedbackEvent {
  kind: OrbitalFeedbackKind
  seq: number
  targetId?: string | null
}

let chimeCtx: AudioContext | null = null

function playHarmonicChime(kind: 'discovery' | 'correct') {
  if (typeof window === 'undefined') return
  try {
    if (localStorage.getItem('the-third-eye-sound') === 'off') return
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    if (!chimeCtx) chimeCtx = new Ctor()
    if (chimeCtx.state === 'suspended') void chimeCtx.resume().catch(() => {})
    const now = chimeCtx.currentTime + 0.01
    const notes = kind === 'discovery'
      ? [
          { freq: 587.33, start: 0, dur: 0.16, gain: 0.075, type: 'triangle' as OscillatorType },
          { freq: 880.0, start: 0.075, dur: 0.24, gain: 0.085, type: 'sine' as OscillatorType },
        ]
      : [
          { freq: 523.25, start: 0, dur: 0.38, gain: 0.065, type: 'triangle' as OscillatorType },
          { freq: 659.25, start: 0.055, dur: 0.42, gain: 0.065, type: 'sine' as OscillatorType },
          { freq: 783.99, start: 0.11, dur: 0.48, gain: 0.075, type: 'sine' as OscillatorType },
          { freq: 1046.5, start: 0.15, dur: 0.42, gain: 0.04, type: 'sine' as OscillatorType },
        ]
    for (const n of notes) {
      const osc = chimeCtx.createOscillator()
      const amp = chimeCtx.createGain()
      osc.type = n.type
      osc.frequency.setValueAtTime(n.freq, now + n.start)
      amp.gain.setValueAtTime(0.0001, now + n.start)
      amp.gain.linearRampToValueAtTime(n.gain, now + n.start + 0.015)
      amp.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur)
      osc.connect(amp)
      amp.connect(chimeCtx.destination)
      osc.start(now + n.start)
      osc.stop(now + n.start + n.dur + 0.02)
    }
  } catch {
    // Ignore audio context restrictions in headless or muted environments.
  }
}

type SimTab = 'blocks_month' | 'three_day'
type MethodKey = 'residual_ai' | 'a_h' | 'seasonal' | 'raw'
type RegionId = keyof typeof evidence.region_specs
type MissionId = 'cp1' | 'cp2' | 'cp3' | 'cp4' | 'sandbox'

const STORAGE_KEY = 'the-third-eye-sim-checkpoints-v2'

const METHOD_LABELS: Record<MethodKey, string> = {
  residual_ai: 'Residual AI + gate',
  a_h: 'Single-factor (a_H)',
  seasonal: 'Seasonal ratio',
  raw: 'Raw VIIRS',
}

const monthOptions = evidence.months.map(m => ({
  id: m.case_id, region: m.region_name, year: m.year, month: m.month, complete: m.paired_comparison_eligible,
  details: `Files in ${m.days_in_month} days · Aqua ${m.aqua_days_with_file} · VIIRS ${m.viirs_days_with_file}`,
}))

const lensDescriptions: Record<MethodKey, string> = {
  residual_ai: 'Correct the calibrated estimate and withhold uncertain directions.',
  a_h: 'Scale VIIRS by one factor for the region.',
  seasonal: 'Apply the ratio for this calendar month.',
  raw: 'Use observed VIIRS rates without calibration.',
}
const lensOptions = (Object.keys(METHOD_LABELS) as MethodKey[]).map(id => ({
  id, title: METHOD_LABELS[id], description: lensDescriptions[id],
}))

const replayOptions = evidence.three_day_replays.map(replay => {
  const dates = replay.blocks.flatMap(block => block.days)
  const continuous = dates.at(-1)! - dates[0] + 1 === dates.length
  const [period, year] = replay.period_label.split(' ')
  const range = continuous ? dates[0] + '–' + dates.at(-1) : 'Split'
  return {
    id: replay.replay_id,
    title: `${replay.period_label} · ${range}`,
    short: `${period.slice(0, 3)} ${year} · ${range}`,
    description: `Hidden days ${replay.blocks.map(b => b.days[0] + '–' + b.days.at(-1)).join(', ')}`,
  }
})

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
  successCopy: string
}

const MISSIONS: MissionDef[] = [
  {
    id: 'cp1',
    step: '01',
    shortTitle: 'Break a trend',
    title: 'Can one week change the call?',
    tab: 'blocks_month',
    caseId: 'GAUL-826:2022-09',
    defaultMethod: 'residual_ai',
    objective: 'Which week drives the increase? Compare two blocks, then test removing the last one selected.',
    successCopy: 'Removing one week puts the estimate inside the uncertainty margin. The model withholds the call.',
  },
  {
    id: 'cp2',
    step: '02',
    shortTitle: 'Test resilience',
    title: 'How long does the rise hold?',
    tab: 'blocks_month',
    caseId: 'GAUL-826:2023-09',
    defaultMethod: 'residual_ai',
    objective: 'Test a 14–16 day outage. Compare exactly two blocks, then remove them together.',
    successCopy: 'The rise survives every nonempty combination. Reporting still requires a complete calendar.',
  },
  {
    id: 'cp3',
    step: '03',
    shortTitle: 'Recover 3 days',
    title: 'Which three days matter?',
    tab: 'three_day',
    caseId: 'GAUL-3218:2025-06',
    replayId: 'GAUL-3218:2025-06__mid_month_9d',
    defaultMethod: 'residual_ai',
    objective: 'The 21 visible days suggest a decrease. Which three-day recovery preserves it?',
    successCopy: 'Days 16–18 preserve the decrease. Six days are still missing, so the result stays unpublished.',
  },
  {
    id: 'cp4',
    step: '04',
    shortTitle: 'Audit the archive',
    title: 'What did the sensor miss?',
    tab: 'blocks_month',
    caseId: 'GAUL-3218:2024-07',
    defaultMethod: 'residual_ai',
    objective: 'Audit July’s missing files. Inspect a partial week and a second block, then compare the sensors.',
    successCopy: 'Raw VIIRS suggests a decrease while Aqua shows an increase. The incomplete calendar blocks publication.',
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

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  throw new Error('SHA-256 requires HTTPS or localhost.')
}

interface VerifiableCertPayload {
  schema_version: string
  benchmark_sha256: string
  case_id: string
  method: MethodKey
  hidden_block_ids: string[]
  days_observed: number
  claimed_rate: number | null
  claimed_effect: number | null
  claimed_gate: number
  claimed_verdict: string
  production_complete: boolean
}

interface VerificationReport {
  status: 'verified' | 'mismatch' | 'invalid'
  headline: string
  details: string[]
}

function shortBlockDates(b: { kind: string; date_label: string; days_with_file: number; days_in_period: number; start_date: string; end_date: string; is_contiguous: boolean }) {
  if (b.kind === 'boundary_remainder') {
    const compact = b.date_label.replaceAll(/\d{4}-/g, '').replaceAll(' to ', '–')
    return b.days_with_file === b.days_in_period ? compact : `${compact} · ${b.days_with_file}/${b.days_in_period}d`
  }
  return `${b.start_date.slice(5)} to ${b.end_date.slice(5)}`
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
  const initialMonth = evidence.months.find((m) => m.case_id === activeCaseId)?.case_id ?? 'GAUL-826:2022-09'
  const [missionId, setMissionId] = useState<MissionId>(() =>
    MISSIONS.find((m) => m.tab === 'blocks_month' && m.caseId === initialMonth)?.id ?? 'sandbox',
  )
  const [completed, setCompleted] = useState<Record<string, boolean>>(loadCompleted)
  const [simTab, setSimTab] = useState<SimTab>('blocks_month')
  const [monthId, setMonthId] = useState(initialMonth)
  const [hiddenBlocks, setHiddenBlocks] = useState<Record<string, boolean>>({})
  const [method, setMethod] = useState<MethodKey>('residual_ai')
  const [replayId, setReplayId] = useState(evidence.three_day_replays[0].replay_id)
  const [restoredBlocks, setRestoredBlocks] = useState<[boolean, boolean, boolean]>([false, false, false])
  const [hoveredShardId, setHoveredShardId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  useLayoutEffect(() => {
    if (expanded) document.querySelector('.mission .ms__scroll')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [expanded])
  useEffect(() => {
    if (!expanded) return
    const leave = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.stour, dialog[open]')) setExpanded(false)
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [expanded])
  const [paused3d, setPaused3d] = useState(false)
  const [showOrez3d, setShowOrez3d] = useState(false)
  const [verifyReport, setVerifyReport] = useState<VerificationReport | null>(null)
  const [inspected, setInspected] = useState<string[]>([])
  const [missionMet, setMissionMet] = useState(false)
  const [shields, setShields] = useState(3)
  const [feedbackEvent, setFeedbackEvent] = useState<OrbitalFeedbackEvent | null>(null)
  const [lastActionWrong, setLastActionWrong] = useState(false)
  const [masteryTier, setMasteryTier] = useState<string | null>(null)
  const [shieldDamaged, setShieldDamaged] = useState(false)
  const feedbackSeqRef = useRef(0)

  const emitFeedback = (kind: OrbitalFeedbackKind, targetId?: string | null) => {
    feedbackSeqRef.current += 1
    setFeedbackEvent({ kind, seq: feedbackSeqRef.current, targetId })
  }

  useEffect(() => {
    if (!shieldDamaged) return
    const timer = window.setTimeout(() => setShieldDamaged(false), 520)
    return () => window.clearTimeout(timer)
  }, [shieldDamaged])

  useEffect(() => { preloadSfx() }, [])
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(completed)) } catch { /* ignore */ }
  }, [completed])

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
    setMissionMet(false)
    setInspected([])
    setMissionId(id)
    setHoveredShardId(null)
    setShields(3)
    setLastActionWrong(false)
    setMasteryTier(null)
    setShieldDamaged(false)
    if (id === 'sandbox') return
    const def = MISSIONS.find((m) => m.id === id)
    if (!def) return
    setSimTab(def.tab)
    setMethod(def.defaultMethod)
    setMonthId(def.caseId)
    setHiddenBlocks({})
    if (def.replayId) {
      setReplayId(def.replayId)
      setRestoredBlocks([false, false, false])
    }
  }

  const ready = useMemo(() => {
    if (!activeMission) return false
    switch (activeMission.id) {
      case 'cp1':
        return (
          simTab === 'blocks_month' &&
          activeMonth.case_id === 'GAUL-826:2022-09' &&
          method === 'residual_ai' &&
          monthEval.hiddenList.length === 1 &&
          monthEval.live.methods.residual_ai.label === 'insufficient_evidence'
        )
      case 'cp2':
        return (
          simTab === 'blocks_month' &&
          activeMonth.case_id === 'GAUL-826:2023-09' &&
          method === 'residual_ai' &&
          monthEval.hiddenList.length === 2 &&
          activeMonth.days_in_month - monthEval.daysObs >= 14 &&
          activeMonth.days_in_month - monthEval.daysObs <= 16 &&
          monthEval.keptCount >= 1 &&
          monthEval.live.methods.residual_ai.label === 'increase'
        )
      case 'cp3':
        return (
          simTab === 'three_day' &&
          activeReplay.replay_id === 'GAUL-3218:2025-06__mid_month_9d' &&
          activeSubset.recovered_days === 3 &&
          activeSubset.methods.residual_ai.label === activeReplay.aqua_reference_direction &&
          activeSubset.matches_aqua_direction === true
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
  }, [activeMission, simTab, activeMonth, monthEval, activeReplay.replay_id, activeReplay.aqua_reference_direction, activeSubset, method, activeMethodReadout.label])

  const solve = () => {
    if (!activeMission || !ready) return
    const tierLabel = shields === 3 ? 'Flawless Lock' : shields === 2 ? 'Signal Locked' : 'Recovered'
    setCompleted(prev => ({ ...prev, [activeMission.id]: true }))
    setMissionMet(true)
    setLastActionWrong(false)
    setMasteryTier(`${tierLabel} · ${shields}/3 Shields`)
    emitFeedback('correct')
    playSfx('mode')
    playHarmonicChime('correct')
  }

  const handleWrongAnswer = () => {
    setShields(s => Math.max(0, s - 1))
    setLastActionWrong(true)
    setShieldDamaged(true)
    emitFeedback('wrong')
    playSfx('wrong')
  }

  const recalibrateShields = () => {
    setShields(3)
    setLastActionWrong(false)
    setShieldDamaged(false)
    playSfx('skip')
    emitFeedback('scan')
  }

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
    setHiddenBlocks((prev) => ({ ...prev, [blockId]: !prev[blockId] }))
  }

  const toggleReplayBlock = (idx: number) => {
    playSfx('skip')
    setRestoredBlocks((prev) => {
      const next: [boolean, boolean, boolean] = [...prev]
      next[idx] = !next[idx]
      return next
    })
  }

  const missionFeedback = ready && !missionMet ? 'Read the experiment result and choose the conclusion it supports.' : null

  const stageShards: OrbitalShard[] = useMemo(() => {
    if (simTab === 'blocks_month') {
      const isSelectable = (status: string) => status === 'recorded' || status === 'partially_recorded'
      return activeMonth.blocks.map((b) => {
        const isUnavail = b.status === 'genuinely_unavailable'
        const isPartial = b.status === 'partially_recorded'
        const isHidden = !isUnavail && !!hiddenBlocks[b.block_id]
        let impactPreview: string | undefined
        if (!isUnavail && !activeMission) {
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
          dates: shortBlockDates(b),
          weight: b.days_in_period,
          status: isUnavail ? 'genuinely_unavailable' : isHidden ? 'intentionally_hidden' : isPartial ? 'partially_recorded' : 'recorded',
          rate: b.viirs_rate,
          interactive: !isUnavail,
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
          weight: 3,
          status: (restoredBlocks[idx] ? 'recorded' : 'intentionally_hidden') as OrbitalShard['status'],
          rate: activeMission?.id === 'cp3' && !restoredBlocks[idx] ? null : bl.viirs_rate,
          interactive: true,

          impactPreview: activeMission ? undefined : `${verb} → Δ ${effStr} (${VERDICT_LABELS[nextSub.label] ?? nextSub.label})`,
        }
      }),
    ]
  }, [simTab, activeMonth, hiddenBlocks, method, activeReplay, restoredBlocks, activeMission])

  const clues: Clue[] = simTab === 'three_day'
    ? activeReplay.blocks.map((b, i) => {
        const trial = activeReplay.subsets[(['100', '010', '001'] as const)[i]].methods.residual_ai
        return { id: `replay-${i}`, name: b.label, dates: 'Rate hidden', files: 0, days: 3, effect: trial.effect, gate: trial.gate }
      })
    : activeMonth.blocks.map(b => ({
        id: b.block_id, name: b.kind === 'boundary_remainder' ? 'Edges' : b.block_id,
        dates: shortBlockDates(b), files: b.days_with_file, days: b.days_in_period, rate: b.viirs_rate, observations: b.viirs_o,
      }))
  const runExperiment = () => {
    const selected = inspected.at(-1)
    if (!selected || ready) return

    let willBeReady = false
    const isSelectable = (status: string) => status === 'recorded' || status === 'partially_recorded'

    if (missionId === 'cp4') {
      willBeReady =
        simTab === 'blocks_month' &&
        activeMonth.case_id === 'GAUL-3218:2024-07' &&
        monthEval.hiddenList.length === 0 &&
        monthEval.live.methods.raw.label === 'decrease'
      setMethod('raw')
    } else if (missionId === 'cp3') {
      const nextRestored: [boolean, boolean, boolean] = [selected === 'replay-0', selected === 'replay-1', selected === 'replay-2']
      const nextMask = nextRestored.map((b) => (b ? '1' : '0')).join('') as keyof typeof activeReplay.subsets
      const nextSubset = activeReplay.subsets[nextMask]
      willBeReady =
        simTab === 'three_day' &&
        activeReplay.replay_id === 'GAUL-3218:2025-06__mid_month_9d' &&
        nextSubset.recovered_days === 3 &&
        nextSubset.methods.residual_ai.label === activeReplay.aqua_reference_direction &&
        nextSubset.matches_aqua_direction === true
      setRestoredBlocks(nextRestored)
    } else {
      const nextHiddenIds = inspected.slice(missionId === 'cp2' ? -2 : -1)
      const nextHiddenMap = Object.fromEntries(nextHiddenIds.map(key => [key, true]))
      const kept = activeMonth.blocks.filter((b) => isSelectable(b.status) && !nextHiddenMap[b.block_id])
      const hiddenCount = activeMonth.blocks.filter((b) => isSelectable(b.status) && nextHiddenMap[b.block_id]).length
      const daysObs = kept.reduce((s, b) => s + b.days_with_file, 0)
      const nextLive = predictLive(
        activeMonth.region_id as RegionId,
        kept.reduce((s, b) => s + b.viirs_d, 0),
        kept.reduce((s, b) => s + b.viirs_o, 0),
        daysObs,
        activeMonth.month,
        activeMonth.aqua_baseline_rate,
        activeMonth.practical_margin_tau,
        activeMonth.seasonal_factor,
      )
      if (missionId === 'cp1') {
        willBeReady =
          simTab === 'blocks_month' &&
          activeMonth.case_id === 'GAUL-826:2022-09' &&
          method === 'residual_ai' &&
          hiddenCount === 1 &&
          nextLive.methods.residual_ai.label === 'insufficient_evidence'
      } else if (missionId === 'cp2') {
        willBeReady =
          simTab === 'blocks_month' &&
          activeMonth.case_id === 'GAUL-826:2023-09' &&
          method === 'residual_ai' &&
          hiddenCount === 2 &&
          activeMonth.days_in_month - daysObs >= 14 &&
          activeMonth.days_in_month - daysObs <= 16 &&
          kept.length >= 1 &&
          nextLive.methods.residual_ai.label === 'increase'
      }
      setHiddenBlocks(nextHiddenMap)
    }

    if (willBeReady) {
      setLastActionWrong(false)
      emitFeedback('discovery', selected)
      playHarmonicChime('discovery')
    } else {
      setShields(s => Math.max(0, s - 1))
      setLastActionWrong(true)
      setShieldDamaged(true)
      emitFeedback('miss', selected)
      playSfx('wrong')
    }
  }

  const handleStageToggle = (id: string) => {
    if (activeMission) {
      if (ready || !clues.some(c => c.id === id)) return
      setInspected(prev => [...prev.filter(key => key !== id), id])
      playSfx('skip')
      emitFeedback('scan', id)
      return
    }
    if (simTab === 'blocks_month') {
      toggleBlock(id)
      emitFeedback('scan', id)
    } else if (id.startsWith('replay-')) {
      const idx = Number(id.slice('replay-'.length))
      if (!Number.isNaN(idx)) {
        toggleReplayBlock(idx)
        emitFeedback('scan', id)
      }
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
    if (activeMission && missionMet) return 'correct'
    if (activeMission && lastActionWrong && !missionMet) return 'wrong'
    if (verdictState === 'false_alarm') return 'reveal'
    if (activeMission) return 'thinking'
    return 'explaining'
  }, [activeMission, missionMet, lastActionWrong, verdictState])

  const orezSpeech = useMemo(() => {
    if (missionFeedback) return missionFeedback
    if (activeMission) return missionMet ? activeMission.successCopy : activeMission.objective
    if (verdictState === 'false_alarm') {
      return `Alert: ${METHOD_LABELS[simTab === 'three_day' ? 'residual_ai' : method]} calls ${VERDICT_LABELS[currentLabel]}, contradicting same-sensor Aqua (${VERDICT_LABELS[aquaRefLabel]}).`
    }
    const focusLabel = simTab === 'three_day'
      ? `${activeReplay.region_name} · ${activeReplay.period_label}`
      : `${activeMonth.region_name} · ${activeMonth.period_label}`
    return `Free Sandbox (${focusLabel}). Select a block to remove or restore observations.`
  }, [missionFeedback, activeMission, missionMet, verdictState, method, currentLabel, aquaRefLabel, simTab, activeReplay.region_name, activeReplay.period_label, activeMonth.region_name, activeMonth.period_label])

  const trialNames = simTab === 'three_day'
    ? activeReplay.blocks.filter((_, index) => restoredBlocks[index]).map(b => b.label)
    : monthEval.hiddenList.map(b => b.block_id)
  const trialResult = missionId === 'cp4' && method === 'raw'
    ? `VIIRS ${monthEval.daysObs}/${activeMonth.days_in_month} days · ${VERDICT_LABELS[currentLabel]}. Aqua ${activeMonth.aqua_days_with_file}/${activeMonth.days_in_month} days · ${VERDICT_LABELS[activeMonth.aqua_reference_label]}.`
    : trialNames.length
      ? `${simTab === 'three_day' ? 'Restored' : 'Removed'} ${trialNames.join(' + ')}. Δ ${currentEffect?.toFixed(5)} vs ±${currentGate.toFixed(5)} · ${VERDICT_LABELS[currentLabel]}. ${simTab === 'three_day' ? activeSubset.days_observed : monthEval.daysObs}/${activeMonth.days_in_month} days.${ready ? '' : ' Try another block.'}`
      : null

  const witnessLabel = useMemo(() => {
    const ids = activeMonth.d_star_block_ids ?? []
    if (!ids.length) return ''
    return ids.map((id) => {
      const blk = activeMonth.blocks.find((b) => b.block_id === id)
      return blk ? `${blk.block_id} (${blk.date_label})` : id
    }).join(', ')
  }, [activeMonth])

  const buildVerifiablePayload = (): VerifiableCertPayload => ({
    schema_version: 'the-third-eye.counterfactual-certificate.v1',
    benchmark_sha256: FACTS.benchmark.sha256,
    case_id: activeMonth.case_id,
    method,
    hidden_block_ids: monthEval.hiddenList.map((b) => b.block_id).sort(),
    days_observed: monthEval.daysObs,
    claimed_rate: activeMethodReadout.rate !== null ? Number(activeMethodReadout.rate.toFixed(6)) : null,
    claimed_effect: activeMethodReadout.effect !== null ? Number(activeMethodReadout.effect.toFixed(6)) : null,
    claimed_gate: Number(activeMethodReadout.gate.toFixed(6)),
    claimed_verdict: activeMethodReadout.label,
    production_complete: monthEval.productionComplete,
  })

  const certificateMetadata = (month: typeof activeMonth, hidden: Set<string>) => ({
      case_label: `${month.region_name} · ${month.period_label}`,
      blocks: month.blocks.map((b) => ({
        block_id: b.block_id,
        kind: b.kind,
        date_label: b.date_label,
        is_contiguous: b.is_contiguous,
        days_with_file: b.days_with_file,
        days_in_period: b.days_in_period,
        status: b.status === 'genuinely_unavailable' ? 'genuinely_unavailable' : hidden.has(b.block_id) ? 'intentionally_hidden' : b.status,
      })),
    })

  const exportVerifiableJsonCertificate = async () => {
    const payload = buildVerifiablePayload()
    const canonical = JSON.stringify(payload)
    const certificate_hash = await sha256Hex(canonical)
    const doc = {
      ...payload,
      certificate_hash,
      ...certificateMetadata(activeMonth, new Set(payload.hidden_block_ids)),
    }
    downloadBlob(`verifiable-certificate-${activeMonth.case_id.replace(':', '_')}.json`, JSON.stringify(doc, null, 2) + '\n', 'application/json')
  }

  const verifyCertificateObject = async (rawObj: unknown) => {
    if (!rawObj || typeof rawObj !== 'object') {
      setVerifyReport({ status: 'invalid', headline: 'Invalid certificate file', details: ['Expected a JSON object exported by THE THIRD EYE.'] })
      return
    }
    const obj = rawObj as Record<string, unknown>
    const cid = typeof obj.case_id === 'string' ? obj.case_id : ''
    const mKey = (typeof obj.method === 'string' && Object.hasOwn(METHOD_LABELS, obj.method) ? obj.method : '') as MethodKey | ''
    const monthRec = evidence.months.find((m) => m.case_id === cid)
    if (!monthRec || !mKey || !Array.isArray(obj.hidden_block_ids)) {
      setVerifyReport({ status: 'invalid', headline: 'Unrecognized certificate schema or case ID', details: ['Missing or unknown case_id, method, or hidden_block_ids.'] })
      return
    }

    if (obj.schema_version !== 'the-third-eye.counterfactual-certificate.v1' ||
        typeof obj.production_complete !== 'boolean' || typeof obj.claimed_verdict !== 'string' ||
        !Number.isInteger(obj.days_observed) || !Number.isFinite(obj.claimed_gate) ||
        (obj.claimed_rate !== null && !Number.isFinite(obj.claimed_rate)) ||
        (obj.claimed_effect !== null && !Number.isFinite(obj.claimed_effect)) ||
        !obj.hidden_block_ids.every((id) => typeof id === 'string')) {
      setVerifyReport({ status: 'invalid', headline: 'Invalid certificate fields', details: ['Check the format and schema version.'] })
      return
    }
    const hiddenSet = new Set(obj.hidden_block_ids.map(String))
    const isSelectable = (status: string) => status === 'recorded' || status === 'partially_recorded'
    const kept = monthRec.blocks.filter((b) => isSelectable(b.status) && !hiddenSet.has(b.block_id))
    const actualHidden = monthRec.blocks.filter((b) => isSelectable(b.status) && hiddenSet.has(b.block_id)).map((b) => b.block_id).sort()
    const daysObs = kept.reduce((s, b) => s + b.days_with_file, 0)
    const recomputed = predictLive(
      monthRec.region_id as RegionId,
      kept.reduce((s, b) => s + b.viirs_d, 0),
      kept.reduce((s, b) => s + b.viirs_o, 0),
      daysObs,
      monthRec.month,
      monthRec.aqua_baseline_rate,
      monthRec.practical_margin_tau,
      monthRec.seasonal_factor,
    ).methods[mKey]
    const actualComplete = monthRec.paired_comparison_eligible && actualHidden.length === 0

    const expectedPayload: VerifiableCertPayload = {
      schema_version: String(obj.schema_version ?? ''),
      benchmark_sha256: String(obj.benchmark_sha256 ?? ''),
      case_id: cid,
      method: mKey,
      hidden_block_ids: obj.hidden_block_ids.map(String).sort(),
      days_observed: Number(obj.days_observed),
      claimed_rate: obj.claimed_rate === null ? null : Number(obj.claimed_rate),
      claimed_effect: obj.claimed_effect === null ? null : Number(obj.claimed_effect),
      claimed_gate: Number(obj.claimed_gate),
      claimed_verdict: String(obj.claimed_verdict ?? ''),
      production_complete: Boolean(obj.production_complete),
    }
    const recomputedHash = await sha256Hex(JSON.stringify(expectedPayload))
    const mismatches: string[] = []
    if (expectedPayload.claimed_gate !== Number(recomputed.gate.toFixed(6))) mismatches.push('Decision threshold differs.')
    if (JSON.stringify(actualHidden) !== JSON.stringify(expectedPayload.hidden_block_ids)) mismatches.push('Invalid hidden blocks.')
    const metadata = certificateMetadata(monthRec, hiddenSet)
    if (obj.case_label !== metadata.case_label) mismatches.push('Case label differs.')
    const blocks = obj.blocks
    if (!Array.isArray(blocks) || blocks.length !== metadata.blocks.length ||
        metadata.blocks.some((block, i) => Object.entries(block).some(([key, value]) => blocks[i]?.[key] !== value))) {
      mismatches.push('Block details differ from the archived observations.')
    }
    if (expectedPayload.benchmark_sha256 !== FACTS.benchmark.sha256) {
      mismatches.push(`Benchmark SHA-256 differs (file: ${expectedPayload.benchmark_sha256.slice(0, 12)}…, local: ${FACTS.benchmark.sha256.slice(0, 12)}…).`)
    }
    if (obj.certificate_hash !== recomputedHash) {
      mismatches.push('Missing or incorrect SHA-256 fingerprint.')
    }
    if (expectedPayload.days_observed !== daysObs) {
      mismatches.push(`Observed days mismatch: file claims ${expectedPayload.days_observed}, recomputed ${daysObs}.`)
    }
    if (expectedPayload.claimed_verdict !== recomputed.label) {
      mismatches.push(`Verdict mismatch: file claims "${VERDICT_LABELS[expectedPayload.claimed_verdict] ?? expectedPayload.claimed_verdict}", recomputed "${VERDICT_LABELS[recomputed.label] ?? recomputed.label}".`)
    }
    const recRate = recomputed.rate !== null ? Number(recomputed.rate.toFixed(6)) : null
    if (expectedPayload.claimed_rate !== recRate) {
      mismatches.push(`Rate mismatch: file claims ${expectedPayload.claimed_rate}, recomputed ${recRate}.`)
    }
    const recEff = recomputed.effect !== null ? Number(recomputed.effect.toFixed(6)) : null
    if (expectedPayload.claimed_effect !== recEff) {
      mismatches.push(`Effect Δ mismatch: file claims ${expectedPayload.claimed_effect}, recomputed ${recEff}.`)
    }
    if (expectedPayload.production_complete !== actualComplete) {
      mismatches.push(`Publication eligibility mismatch: file claims ${expectedPayload.production_complete}, recomputed ${actualComplete}.`)
    }

    if (mismatches.length === 0) {
      setVerifyReport({
        status: 'verified',
        headline: `Verified — exact recomputation & SHA-256 match (${monthRec.region_name} · ${monthRec.period_label})`,
        details: [
          `Method: ${METHOD_LABELS[mKey]} · Active days: ${daysObs}/${monthRec.days_in_month} · Hidden blocks: ${actualHidden.join(', ') || 'none'}`,
          `Recomputed verdict: ${VERDICT_LABELS[recomputed.label] ?? recomputed.label} (rate ${recRate?.toFixed(6) ?? '—'}, Δ ${recEff !== null ? (recEff >= 0 ? '+' : '') + recEff.toFixed(6) : '—'}, gate ±${recomputed.gate.toFixed(6)})`,
          `SHA-256 fingerprint verified: ${recomputedHash.slice(0, 16)}…`,
        ],
      })
    } else {
      setVerifyReport({
        status: 'mismatch',
        headline: `Verification failed — ${mismatches.length} discrepanc${mismatches.length === 1 ? 'y' : 'ies'} detected`,
        details: mismatches,
      })
    }
  }

  const handleVerifyUpload = async (file: File | null) => {
    if (!file) return
    try {
      const text = await file.text()
      await verifyCertificateObject(JSON.parse(text))
    } catch {
      setVerifyReport({ status: 'invalid', headline: 'Could not parse JSON file', details: ['Upload a .json certificate exported from THE THIRD EYE.'] })
    }
  }

  const runTamperSelfTest = async () => {
    const payload = buildVerifiablePayload()
    const originalHash = await sha256Hex(JSON.stringify(payload))
    const tampered = {
      ...payload,
      ...certificateMetadata(activeMonth, new Set(payload.hidden_block_ids)),
      claimed_verdict: payload.claimed_verdict === 'increase' ? 'decrease' : 'increase',
      production_complete: !payload.production_complete,
      certificate_hash: originalHash,
    }
    await verifyCertificateObject(tampered)
  }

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
      `| Block | Kind | Dates | Days | Status | VIIRS D | VIIRS O | Rate |`,
      `|---|---|---|---:|---|---:|---:|---:|`,
      ...m.blocks.map((b) => {
        const st = b.status === 'genuinely_unavailable'
          ? 'Genuinely unavailable'
          : hiddenBlocks[b.block_id]
            ? 'Intentionally hidden'
            : b.status === 'partially_recorded'
              ? `Partial (${b.days_with_file}/${b.days_in_period}d; missing locked)`
              : 'Recorded'
        return `| ${b.block_id} | ${b.kind} | ${b.date_label} | ${b.days_with_file}/${b.days_in_period} | ${st} | ${b.viirs_d} | ${b.viirs_o} | ${b.viirs_rate?.toFixed(6) ?? '—'} |`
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
      return `<tr><td>${escHtml(b.block_id)}</td><td>${escHtml(b.kind.replace('_', ' '))}</td><td>${escHtml(b.date_label)}</td><td>${b.days_with_file}/${b.days_in_period}</td><td>${escHtml(st)}</td><td>${b.viirs_d}</td><td>${b.viirs_o.toLocaleString('en-US')}</td><td>${b.viirs_rate?.toFixed(6) ?? '—'}</td></tr>`
    }).join('')
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Stability Certificate · ${escHtml(m.region_name)} ${escHtml(m.period_label)}</title><style>body{font:15px/1.5 system-ui,sans-serif;color:#182429;background:#f2f4f4;margin:0;padding:24px}main{max-width:860px;margin:auto;background:#fff;padding:32px;border-top:5px solid #8c5a0a}h1{margin:.2em 0;font:600 1.8em Georgia,serif}table{width:100%;border-collapse:collapse;margin:14px 0;font-variant-numeric:tabular-nums}th,td{border-bottom:1px solid #d2dada;padding:6px;text-align:right}th:first-child,td:first-child,th:nth-child(2),td:nth-child(2),th:nth-child(3),td:nth-child(3),th:nth-child(5),td:nth-child(5){text-align:left}thead th{background:#edf3f2}code{font-size:.88em}@media print{body{background:#fff;padding:0}main{padding:0;border:none}}</style></head><body><main><b>THE THIRD EYE · COUNTERFACTUAL STABILITY CERTIFICATE</b><h1>${escHtml(m.region_name)} · ${escHtml(m.period_label)} (${escHtml(m.case_id)})</h1><p><strong>Residual AI block stability:</strong> <strong>Published verdict:</strong> ${escHtml(VERDICT_LABELS[m.published_ai_label])} · <strong>Aqua reference:</strong> ${escHtml(VERDICT_LABELS[m.aqua_reference_label])} · <strong>k* / d* tipping point:</strong> ${m.k_star_blocks === null ? (m.paired_comparison_eligible && m.published_ai_label !== 'insufficient_evidence' ? 'Survives all non-empty in-month subsets' : 'Not issued') : `k* = ${m.k_star_blocks} block(s) · d* = ${m.d_star_days} days (${escHtml(witnessLabel)})`} · <strong>1-block stability:</strong> ${m.stability_1_block_drop_pct !== null ? `${m.stability_1_block_drop_pct}%` : 'n/a'} · <strong>2-block stability:</strong> ${m.stability_2_block_drop_pct !== null ? `${m.stability_2_block_drop_pct}%` : 'n/a'}</p><p><strong>Counterfactual state (${escHtml(METHOD_LABELS[method])}):</strong> ${monthEval.daysObs}/${m.days_in_month} days active → rate ${r.rate?.toFixed(6) ?? '—'}, Δ ${r.effect !== null ? (r.effect >= 0 ? '+' : '') + r.effect.toFixed(6) : '—'}, gate ±${r.gate.toFixed(6)}, verdict <strong>${escHtml(VERDICT_LABELS[r.label])}</strong> (${monthEval.productionComplete ? 'Eligible' : 'Withheld — incomplete calendar'}).</p><table><thead><tr><th>Block</th><th>Kind</th><th>Dates</th><th>Days</th><th>Status</th><th>VIIRS D</th><th>VIIRS O</th><th>Rate</th></tr></thead><tbody>${rows}</tbody></table><p><strong>Benchmark SHA-256:</strong> <code>${escHtml(FACTS.benchmark.sha256)}</code> · Reproduce: <code>python benchmark/counterfactual_stability.py</code></p></main></body></html>`
    downloadBlob(`stability-certificate-${m.case_id.replace(':', '_')}.html`, html, 'text/html')
  }

  return (
    <section id="counterfactual-sim" className={expanded ? "cf-sim is-expanded" : "cf-sim"} aria-labelledby="cf-sim-title">
      <h2 id="cf-sim-title" className="cf-visually-hidden">Orbital calendar challenges</h2>
      <div className="cf-track">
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
              <span className="cf-mission-btn__num" aria-hidden="true">{isDone ? '✓' : m.step}</span>
              <span className="cf-visually-hidden">Checkpoint {m.step} </span>
              <span className="cf-mission-btn__label">{m.shortTitle}</span>
              {isDone && <span className="cf-visually-hidden"> completed</span>}
            </button>
          )
        })}
        <button
          type="button"
          className={`cf-mission-btn cf-mission-btn--sandbox ${missionId === 'sandbox' ? 'is-active' : ''}`}
          aria-current={missionId === 'sandbox' ? 'step' : undefined}
          onClick={() => selectMission('sandbox')}
        >
          <span className="cf-mission-btn__num" aria-hidden="true">∞</span>
          <span className="cf-mission-btn__label">Free play</span>
        </button>
      </nav>
      <button type="button" className="cf-expand" aria-label={expanded ? 'Exit focus mode' : 'Focus mode'} aria-pressed={expanded} onClick={() => {
        setExpanded((was) => !was)
      }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d={expanded ? 'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
        </svg>
        <span>{expanded ? 'Exit focus' : 'Focus mode'}</span>
      </button>
      </div>

      <div className="cf-settings" role="group" aria-label="Simulator settings" aria-describedby="cf-settings-note">
        <div className="cf-settings-mode" role="group" aria-label="Simulator mode">
          <span>Mode</span>
          {(['blocks_month', 'three_day'] as const).map(mode => (
            <button type="button" key={mode} aria-pressed={simTab === mode}
              onClick={() => {
                if (simTab === mode) return
                selectMission('sandbox')
                setSimTab(mode)
              }}>
              {mode === 'blocks_month' ? 'Monthly outages' : '3-day recovery'}
            </button>
          ))}
        </div>
        {simTab === 'blocks_month' ? <>
          <MonthPicker id="cf-month-select" label="Change month" value={activeMonth.case_id}
            options={monthOptions} onChange={id => {
              if (id === activeMonth.case_id) return
              selectMission('sandbox')
              setMonthId(id)
              setHiddenBlocks({})
            }} />
          <SimulatorChoice id="cf-method-select" label="Change lens" title="Choose a calibration lens"
            options={lensOptions} value={method} onChange={id => {
              selectMission('sandbox')
              setMethod(id as MethodKey)
            }} />
        </> : <>
          <SimulatorChoice id="cf-replay-select" label="Change replay" title="California · 9-day outages"
            options={replayOptions} value={activeReplay.replay_id} onChange={id => {
              selectMission('sandbox')
              setReplayId(id)
              setRestoredBlocks([false, false, false])
            }} />
          <div className="cf-setting"><span>Recovery lens · fixed</span><strong>{METHOD_LABELS.residual_ai}</strong></div>
        </>}
        <p id="cf-settings-note">{activeMission
          ? 'Changing settings starts free play. Completed checkpoints stay saved.'
          : 'Free play · Choose a checkpoint above to investigate.'}</p>
      </div>

      <div className="cf-flight">
      <CounterfactualStage3D
        regionId={(simTab === 'blocks_month' ? activeMonth.region_id : activeReplay.region_id) as 'GAUL-3218' | 'GAUL-826'}
        shards={stageShards}
        inspectedShardId={activeMission ? inspected.at(-1) ?? null : undefined}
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
        cleared={missionMet}
        daysObserved={simTab === 'blocks_month' ? monthEval.daysObs : activeSubset.days_observed}
        daysInMonth={simTab === 'blocks_month' ? activeMonth.days_in_month : activeReplay.days_in_month}
        complete={simTab === 'blocks_month' ? monthEval.productionComplete : activeSubset.production_calendar_complete}
        verdictBadge={VERDICT_LABELS[currentLabel] ?? currentLabel}
        feedbackEvent={feedbackEvent}
        shields={shields}
        masteryTier={masteryTier}
      />


        <aside className={`cf-commander ${missionMet ? 'is-cleared' : ''}`} aria-live="polite">
          <div className="cf-track-meter" aria-hidden="true">
            {MISSIONS.map((m) => <i key={m.id} data-state={completed[m.id] ? 'done' : missionId === m.id ? 'now' : 'pending'} />)}
          </div>
          <div className="cf-commander__top">
            {showOrez3d && (
              <div className="cf-commander__avatar" aria-hidden="true">
                <Suspense fallback={<div className="cf-commander__fallback">OR</div>}>
                  <Professor mood={orezMood} paused={paused3d} />
                </Suspense>
              </div>
            )}
            <div className="cf-commander__meta">
              <div className="cf-commander__kicker-row">
                <span className="cf-commander__kicker">
                  {activeMission
                    ? (missionMet ? `CHECKPOINT ${activeMission.step} CLEARED` : `MISSION ${activeMission.step} OF 04`)
                    : 'FREE SANDBOX MODE'}
                </span>
                {activeMission && (
                  <div
                    className={`cf-integrity${shieldDamaged ? ' is-damaged' : ''}${shields === 0 ? ' is-empty' : ''}`}
                    aria-label={`Signal integrity: ${shields} of 3 shields`}
                  >
                    <span className="cf-integrity__pips" aria-hidden="true">
                      {[0, 1, 2].map((idx) => (
                        <i key={idx} className={idx < shields ? 'is-on' : 'is-lost'} />
                      ))}
                    </span>
                    <span className="cf-integrity__label">{shields}/3 Shields</span>
                  </div>
                )}
              </div>
              <h3 className="cf-commander__title">
                {activeMission ? activeMission.title : 'Explore all 96 open NASA months'}
              </h3>
              {activeMission && missionMet && masteryTier && (
                <div className="cf-commander__mastery">{masteryTier}</div>
              )}
              <p className="cf-commander__speech">{orezSpeech}</p>
            </div>
          </div>

          {activeMission ? (
            !missionMet && <Investigation key={activeMission.id} id={activeMission.id} inspected={inspected}
              clues={clues} onInspect={handleStageToggle} run={runExperiment} result={trialResult} ready={ready} solve={solve}
              shields={shields} onWrongAnswer={handleWrongAnswer} onRecalibrate={recalibrateShields} />
          ) : simTab === 'blocks_month' ? (
          <div className="cf-sim__weeks" role="group" aria-label="Exact in-month NASA observation shards">
            {activeMonth.blocks.map((b) => {
              const isUnavail = b.status === 'genuinely_unavailable'
              const isPartial = b.status === 'partially_recorded'
              const isHidden = !isUnavail && !!hiddenBlocks[b.block_id]
              const isHovered = hoveredShardId === b.block_id
              const stateLabel = isUnavail
                ? 'Archive gap (locked)'
                : isHidden
                  ? 'Removed'
                  : isPartial
                    ? `Partial (${b.days_with_file}/${b.days_in_period}d · gap locked)`
                    : 'In orbit'
              const title = b.kind === 'boundary_remainder' ? `Edge (${b.days_in_period}d)` : b.block_id
              const dates = shortBlockDates(b)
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
          ) : (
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
                  <span className="cf-sim__wk-dates">{`VIIRS ${bl.viirs_rate.toFixed(4)}`} · spread {bl.spread_score.toFixed(4)}</span>
                  <span className="cf-sim__wk-tag">{on ? 'Restored' : 'Restore'}</span>
                </button>
              )
            })}
          </div>
          )}
          <div className="cf-commander__actions">
            {activeMission && missionMet && nextMission && (
              <button type="button" className="cf-btn-primary" onClick={() => {
                selectMission(nextMission)
                document.querySelector('.mission .ms__scroll')?.scrollTo(0, 0)
              }}>
                {nextMission === 'sandbox' ? 'Explore freely →' : 'Next checkpoint →'}
              </button>
            )}
            {!activeMission && simTab === 'blocks_month' && monthEval.hiddenList.length > 0 && (
              <button type="button" className="chip chip--quiet" onClick={() => { playSfx('skip'); setHiddenBlocks({}) }}>
                Restore all
              </button>
            )}
            {!activeMission && simTab === 'three_day' && restoredBlocks.some(Boolean) && (
              <button type="button" className="chip chip--quiet" onClick={() => { playSfx('skip'); setRestoredBlocks([false, false, false]) }}>
                Reset recovery
              </button>
            )}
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
            {showOrez3d ? 'Hide Orez' : 'Show Orez'}
          </button>
        </div>
        </aside>

      </div>
      <div className="cf-deck">
        <div className="cf-controls-col">
          <DecisionGateGauge
            effect={currentEffect}
            gate={currentGate}
            aquaEffect={aquaEffect}
            verdictLabel={VERDICT_LABELS[currentLabel] ?? currentLabel}
            verdictState={verdictState}
          />

        </div>
      </div>

          <div className="cf-commander__bench" aria-label="Open benchmark fragility totals">
            <div><span>Issued</span><strong>{summary.n_issued_open_months}</strong></div>
            <div><span>k* = 1 fragile</span><strong>{summary.k_star_1_block_fragile}/{summary.n_issued_open_months}</strong></div>
            <div><span>1-blk stability</span><strong>{summary.mean_1_block_drop_stability_pct}%</strong></div>
            <div><span>All subsets hold</span><strong>{summary.survives_all_nonempty_block_subsets}/{summary.n_issued_open_months}</strong></div>
          </div>
      {/* SYNCED ORBITAL SHARD KEYS + HAIRLINE TELEMETRY READOUT */}
      {simTab === 'blocks_month' ? (
        <div className="cf-sim__panel">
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

          {(!activeMission || missionMet) && <div className="cf-sim__cert">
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
          </div>}

          <details className="res-drawer cf-verify-drawer">
            <summary>Independent Certificate Verification (export SHA-256 .json or audit a colleague’s certificate)</summary>
            <div className="cf-verify">
              <p className="cf-sim__note" style={{ marginTop: 0 }}>
                Export a canonical SHA-256 JSON certificate of the current counterfactual state, or load a colleague’s exported file to independently recompute its rate, Δ, verdict, and integrity hash against the frozen benchmark bundle locally. This checks consistency and does not authenticate the author.
              </p>
              {!globalThis.crypto?.subtle ? <p>Open this tool over HTTPS or localhost to use SHA-256.</p> : (
              <div className="cf-verify__actions">
                <button type="button" className="chip chip--quiet" onClick={() => void exportVerifiableJsonCertificate()}>
                  Export Verifiable Certificate (.json)
                </button>
                <label className="chip chip--quiet cf-verify__upload">
                  Verify Colleague’s Certificate (.json)
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => {
                      void handleVerifyUpload(e.target.files?.[0] ?? null)
                      e.currentTarget.value = ''
                    }}
                  />
                </label>
                <button type="button" className="chip chip--quiet" onClick={() => void runTamperSelfTest()}>
                  Simulate Tamper Check
                </button>
              </div>)}
              {verifyReport && (
                <div className={`cf-verify__result is-${verifyReport.status}`} role="status" aria-live="polite">
                  <strong>{verifyReport.headline}</strong>
                  <ul>
                    {verifyReport.details.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                </div>
              )}
            </div>
          </details>
        </div>
      ) : (
        <div className="cf-sim__panel">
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
                  : `Withheld — incomplete calendar (|err| ${activeSubset.abs_error_ai_vs_aqua?.toFixed(4)})`}
              </strong>
            </div>
          </div>

          {(!activeMission || missionMet) && <>
          <p className="cf-sim__note">
            Pooled across five constructed 9-day outages in two selected California months (June and September 2025); pre-retrieval selectors never inspect hidden counts. Notice the non-monotonic recovery behavior: restoring 3 days reaches 5/5 directional agreement, while restoring 6 or 9 days lowers agreement to 3/5 as California June 2025 returns to its complete-month abstention (−0.0196 inside ±0.0220).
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
                    <th scope="col">Hindsight min-σ comparator</th>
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
              Pre-retrieval selectors use only visible observations and never inspect hidden detections. The hindsight min-σ comparator enumerates subsets after reveal to minimize estimated uncertainty σ — a distinct objective from minimizing absolute rate error, though both align at 3 days (5/5, MAE 0.0244) on these five examples. Restoring all 9 days reduces MAE monotonically (0.0336 → 0.0156) while returning California June 2025 to complete-month abstention (3/5).
            </p>
          </details>
          </>}
        </div>
      )}
    </section>
  )
}
