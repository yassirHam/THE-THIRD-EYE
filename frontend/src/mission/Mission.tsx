import MonthPicker from './MonthPicker'
import { benchmarkMonth } from './monthOptions'
import { coverageSummary, dateReplay } from './benchmarkLoader'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { markScienceBriefingSeen, wantsScienceBriefing } from '../lib/firstVisit'
import Hud from '../components/Hud'
import PlainWords from '../components/PlainWords'
import { useT, useTextDir } from '../i18n'
import { EnglishOnly } from '../i18n/LangSelect'
import SiteNav from '../components/SiteNav'
import { ModeSwitch, arrivedFromStory, useExperienceMode } from '../components/OrezGuide'
import SpotlightTour, { type TourStep } from '../components/SpotlightTour'
import AreaMap from '../lab/AreaMap'
import GuidedFireCases from './GuidedFireCases'
import RiskCoverageCard from './RiskCoverageCard'
import EnvironmentalComparison from './EnvironmentalComparison'
import AIContributionPanel from './AIContributionPanel'
const CounterfactualSimulator = lazy(() => import('./CounterfactualSimulator'))
import type { AreaView } from '../lab/model'
import {
  evaluateBriefingClaim,
  loadBenchmark,
  loadEqualBudgetRepair,
  loadRiskCoverage,
  type BenchmarkCase,
  type ClaimParseResult,
  type DirectionLabel,
  type EqualBudgetRepairArtifact,
  type RiskCoverageArtifact,
  type SensorSwitchBenchmark,
} from './benchmarkLoader'
import './mission.css'
import { FACTS } from '../content/facts'
import { setPageTitle } from '../content/pageTitles'

type TabView = 'case' | 'results' | 'failures' | 'reproduce'
type JudgeCall = 'increase' | 'decrease' | 'insufficient_evidence' | null
type DeepTab = 'none' | 'matched' | 'reversal' | 'repair' | 'numbers'

const LABEL_PLAIN: Record<DirectionLabel, string> = {
  increase: 'Increase',
  decrease: 'Decrease',
  within_margin: 'Within margin',
  insufficient_evidence: 'Insufficient evidence',
  unavailable: 'Unavailable',
}

const METHOD_NAMES: Record<string, string> = {
  baseline_a_raw_handover: 'Raw handover (VIIRS − Aqua)',
  baseline_b_point_a_h: 'Simple correction (single factor a_H)',
  baseline_seasonal_ratio: 'Seasonal-factor competitor (per-month)',
  baseline_d_stage_a_finite_audit: 'Simple correction, all tested factors (Stage A)',
  baseline_e_residual_ai: 'Residual AI (seasonal + coverage)',
  baseline_e_residual_ablation: 'Residual AI ablation (no residual)',
}

const SELECTOR_NAMES: Record<string, string> = {
  no_extra_check: 'No extra check',
  uncertainty_aware: 'Raw scenario spread (strongest MAE)',
  highest_activity: 'Highest pre-reveal VIIRS activity',
  ai_evidence_repair: 'AI Evidence Repair (obs-aware)',
  least_covered: 'Least usable coverage',
  random_mean_25_seeds: 'Random week (25-seed mean)',
}

const EXAMPLE_CLAIMS = [
  'British Columbia fire activity rose in September 2022.',
  'California fire activity decreased in July 2024.',
  'California fire activity increased in August 2020.',
]

const CALL_OPTIONS: Array<{ value: Exclude<JudgeCall, null>; title: string; detail: string }> = [
  { value: 'increase', title: 'Fire rose', detail: 'Higher than earlier years' },
  { value: 'decrease', title: 'Fire fell', detail: 'Lower than earlier years' },
  { value: 'insufficient_evidence', title: 'Not enough proof', detail: 'Too uncertain or missing days' },
]

function fmtRate(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

function fmtSigned(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function buildBriefingPair(c: BenchmarkCase): {
  proposed: string
  proposedSupported: boolean
  defensible: string
  evidenceLines: string[]
} {
  const raw = c.predictions.raw_handover
  const ai = c.predictions.residual_ai
  const md = c.matched_date_diagnostic
  const rawVerb = raw.label === 'decrease' ? 'decreased' : raw.label === 'increase' ? 'increased' : 'stayed flat'
  const proposed = `${c.region_name} fire activity ${rawVerb} in ${c.period_label}.`

  if (!c.paired_comparison_eligible) {
    return {
      proposed,
      proposedSupported: false,
      defensible: `Coverage is incomplete for ${c.region_name} in ${c.period_label}. ${coverageSummary(c)} We cannot report a direction.`,
      evidenceLines: [
        `Case: ${c.case_id} vs. ${c.baseline_label}`,
        coverageSummary(c),
        dateReplay(c),
        `Missing Aqua UTC dates: ${md?.missing_aqua_dates.join(', ') || 'none listed'}`,
        `Missing VIIRS UTC dates: ${md?.missing_viirs_dates.join(', ') || 'none listed'}`,
      ].filter(Boolean),
    }
  }

  if (ai.is_abstention || ai.label === 'insufficient_evidence') {
    return {
      proposed,
      proposedSupported: false,
      defensible: `Satellite observations for ${c.region_name} in ${c.period_label} fall within the cross-sensor uncertainty margin (Residual AI ${fmtSigned(ai.effect)}, OOF σ = ±${fmtRate(ai.sigma_hat)}), so this comparison does not support publishing an unqualified fire-trend headline.`,
      evidenceLines: [
        `Case: ${c.case_id} (${c.region_name}, ${c.period_label}) vs. ${c.baseline_label}`,
        `Complete coverage: ${c.coverage_check.viirs_days_with_file}/${c.coverage_check.days_in_period} days (both sensors)`,
        `Residual AI Aqua-scale estimate: ${fmtRate(ai.target_rate)} (${fmtSigned(ai.effect)} vs. baseline ${fmtRate(c.observations.aqua_baseline_rate)}); withheld by 2016–2018 OOF error gate`,
      ],
    }
  }

  const aiVerb = ai.label === 'increase' ? 'increased' : 'decreased'
  const supported = raw.label === ai.label
  return {
    proposed,
    proposedSupported: supported,
    defensible: `${c.region_name} estimated fire detection rate ${aiVerb} in ${c.period_label} relative to the ${c.baseline_label} across complete ${c.coverage_check.viirs_days_with_file}/${c.coverage_check.days_in_period}-day observations (Residual AI estimate ${fmtSigned(ai.effect)} per 1,000 usable cell-days; consistent with same-sensor Aqua check ${fmtSigned(c.reference_aqua_to_aqua.effect)}).`,
    evidenceLines: [
      `Case: ${c.case_id} (${c.region_name}, ${c.period_label}) vs. ${c.baseline_label}`,
      `Complete coverage: ${c.coverage_check.viirs_days_with_file}/${c.coverage_check.days_in_period} days (Aqua & VIIRS)`,
      `Raw VIIRS handover: ${fmtSigned(raw.effect)} (${LABEL_PLAIN[raw.label]}) · Residual AI (Aqua scale): ${fmtSigned(ai.effect)} (${LABEL_PLAIN[ai.label]}) · Aqua reference: ${fmtSigned(c.reference_aqua_to_aqua.effect)}`,
    ],
  }
}

const CALL_SHORT: Record<Exclude<JudgeCall, null>, string> = {
  increase: 'Fire rose',
  decrease: 'Fire fell',
  insufficient_evidence: 'Not enough proof',
}

/** Choice-reactive synthesis ("Parallel Universe" feedback) based directly on what the user chose. */
function buildCaseSynthesis(
  c: BenchmarkCase,
  judgeCall: JudgeCall,
): {
  tone: 'ok' | 'warn' | 'fail' | 'parallel'
  badge: string
  headline: string
  body: string
  consequence?: string
  recommendedCall?: Exclude<JudgeCall, null>
} {
  const raw = c.predictions.raw_handover
  const ai = c.predictions.residual_ai
  const stg = c.predictions.stage_a_point
  const ref = c.reference_aqua_to_aqua
  const gate = (c.practical_margin_tau + (ai.sigma_hat ?? 0)).toFixed(4)
  if (!c.paired_comparison_eligible) {
    const held = judgeCall === 'insufficient_evidence'
    return {
      tone: held ? 'ok' : judgeCall ? 'parallel' : 'warn',
      badge: 'Coverage check',
      headline: held ? 'You withheld the claim because coverage was incomplete.' : 'Coverage cannot support a direction.',
      body: `${coverageSummary(c)} ${dateReplay(c)}`,
      consequence: 'A comparison requires daily files from both sensors and complete processing across the study area.',
      recommendedCall: 'insufficient_evidence',
    }
  }

  // 2. Complete month where Residual AI withholds (uncertainty gate / model limit)
  if (ai.is_abstention || ai.label === 'insufficient_evidence') {
    if (judgeCall === 'insufficient_evidence') {
      return {
        tone: 'ok',
        badge: 'Defensible universe · Matched the error gate',
        headline: 'Safe call: you held back where cross-sensor error could flip the headline.',
        body: c.flags.stage_a_wrong_direction
          ? `You chose "Not enough proof" — and avoided a real trap. Single-factor calibration flipped direction to "${LABEL_PLAIN[stg.label]}" while same-sensor Aqua moved "${LABEL_PLAIN[ref.label]}" (${fmtSigned(ref.effect)}).`
          : `You chose "Not enough proof." Even though raw VIIRS shifted ${fmtSigned(raw.effect)}, the calibrated shift (${fmtSigned(ai.effect)}) stays inside the ±${gate} sensor-switch error band.`,
        consequence: 'By holding back here, your briefing keeps 0 unsupported directional claims across the benchmark.',
      }
    }
    if (judgeCall === 'increase' || judgeCall === 'decrease') {
      const picked = CALL_SHORT[judgeCall]
      const matchesAqua = judgeCall === ref.label
      if (!matchesAqua) {
        return {
          tone: 'parallel',
          badge: 'Parallel universe · Reversed headline',
          headline: `You published "${picked}" — and the same-sensor Aqua check disagrees.`,
          body: `In this parallel universe, your report announces "${picked}", while same-sensor MODIS Aqua actually observed "${LABEL_PLAIN[ref.label]}" (${fmtSigned(ref.effect)}). With only VIIRS available, the calibrated shift (${fmtSigned(ai.effect)}) stays inside the ±${gate} uncertainty band.`,
          consequence: 'Publishing inside the sensor-switch error band announces a false change. Switch to "Not enough proof" to see the safe call.',
          recommendedCall: 'insufficient_evidence',
        }
      }
      return {
        tone: 'parallel',
        badge: 'Parallel universe · Lucky guess without safety margin',
        headline: `You chose "${picked}" — it happened to match Aqua here, but without enough proof from VIIRS.`,
        body: `Same-sensor MODIS Aqua did move "${LABEL_PLAIN[ref.label]}" (${fmtSigned(ref.effect)}), so your guess landed on the right side this month. However, using VIIRS alone, the calibrated change (${fmtSigned(ai.effect)}) sits inside the ±${gate} calibration error band — meaning noise could have reversed your headline.`,
        consequence: 'The Third Eye holds back here so practitioners never gamble inside the error margin. Try "Not enough proof" to compare.',
        recommendedCall: 'insufficient_evidence',
      }
    }
    return {
      tone: 'warn',
      badge: 'Uncertainty gate holdback',
      headline: 'Residual AI withheld this month inside the ±' + gate + ' error band.',
      body: `Same-sensor Aqua moved "${LABEL_PLAIN[ref.label]}" (${fmtSigned(ref.effect)}), while Residual AI stayed inside the out-of-fold error margin. Pick one of the 3 calls above to see what your choice does.`,
    }
  }

  // 3. Complete month where Residual AI issues a clear directional verdict (increase / decrease)
  const expectedCall = (ai.label === 'increase' || ai.label === 'decrease' ? ai.label : 'insufficient_evidence') as Exclude<JudgeCall, null>

  if (judgeCall === ai.label && ai.label === ref.label) {
    return {
      tone: 'ok',
      badge: 'Defensible universe · Survives the satellite switch',
      headline: `Spot on: your call ("${CALL_SHORT[judgeCall]}") is backed by both Residual AI and MODIS Aqua.`,
      body: raw.label !== ref.label
        ? `Raw VIIRS falsely pointed to "${LABEL_PLAIN[raw.label]}" (${fmtSigned(raw.effect)}), but you didn’t fall for it! Residual AI estimates ${fmtSigned(ai.effect)} and same-sensor MODIS Aqua confirms ${fmtSigned(ref.effect)}.`
        : `Both Residual AI (${fmtSigned(ai.effect)}) and same-sensor MODIS Aqua (${fmtSigned(ref.effect)}) clear the ±${gate} gate in the same direction.`,
      consequence: 'This briefing sentence is ready to publish with full satellite evidence attached.',
    }
  }

  if (judgeCall && judgeCall !== 'insufficient_evidence' && judgeCall !== ref.label) {
    const picked = CALL_SHORT[judgeCall]
    return {
      tone: 'parallel',
      badge: 'Parallel universe · Fooled by the satellite switch',
      headline: `You published "${picked}" — the exact opposite of what MODIS Aqua observed!`,
      body: `In this parallel universe, your briefing reports "${picked}"${raw.label === judgeCall ? ` (trusting raw VIIRS at ${fmtSigned(raw.effect)})` : ''}. Meanwhile, same-sensor MODIS Aqua actually recorded "${LABEL_PLAIN[ref.label]}" (${fmtSigned(ref.effect)}), and Residual AI recovered that true direction (${fmtSigned(ai.effect)}).`,
      consequence: `Readers get the opposite of what happened. Try clicking "${CALL_SHORT[expectedCall]}" above to see the supported universe.`,
      recommendedCall: expectedCall,
    }
  }

  if (judgeCall === 'insufficient_evidence') {
    return {
      tone: 'warn',
      badge: 'Cautious universe · Safe, but missed an Aqua change',
      headline: `You held back ("Not enough proof") — safe from errors, though this real ${ref.label} was publishable.`,
      body: `Holding back never publishes a false claim. Still, here Residual AI (${fmtSigned(ai.effect)}) cleared the ±${gate} gate and matched same-sensor MODIS Aqua (${fmtSigned(ref.effect)}).`,
      consequence: `Try clicking "${CALL_SHORT[expectedCall]}" above to see the publishable briefing sentence.`,
      recommendedCall: expectedCall,
    }
  }

  return {
    tone: 'ok',
    badge: 'Calibrated verdict',
    headline: `Calibrated verdict agrees with same-sensor Aqua (${LABEL_PLAIN[ref.label]}).`,
    body: `Residual AI estimates ${fmtSigned(ai.effect)} on the Aqua scale (Aqua observed ${fmtSigned(ref.effect)}). Pick one of the 3 calls above to test your own decision.`,
  }
}

function ReversalScale({ c }: { c: BenchmarkCase }) {
  const sc = c.reversal_analysis.scalar_reversal
  const ai = c.reversal_analysis.ai_reversal
  if (!c.reversal_analysis.available || !sc || !sc.reversal_possible || sc.equality_factor === null || sc.increase_boundary_factor === null) {
    return <p className="ms__sub">{sc?.reason ?? c.reversal_analysis.reason ?? 'Reversal analysis unavailable.'}</p>
  }

  const allVals = [
    sc.equality_factor,
    sc.increase_boundary_factor,
    ...(sc.decrease_boundary_factor !== null ? [sc.decrease_boundary_factor] : []),
    ...sc.stage_a_variants.map((v) => v.factor),
    ...(ai?.effective_factor ? [ai.effective_factor] : []),
  ]
  const rawMin = Math.min(...allVals)
  const rawMax = Math.max(...allVals)
  const span = Math.max(0.25, rawMax - rawMin)
  const lo = Math.max(0, rawMin - span * 0.22)
  const hi = rawMax + span * 0.22
  const pos = (val: number) => `${Math.max(2, Math.min(98, ((val - lo) / (hi - lo)) * 100)).toFixed(2)}%`
  const dnPos = sc.decrease_boundary_factor !== null ? ((sc.decrease_boundary_factor - lo) / (hi - lo)) * 100 : 0
  const upPos = ((sc.increase_boundary_factor - lo) / (hi - lo)) * 100

  return (
    <div className="ms__rev">
      <p className="ms__deep-lead">
        <strong>What this scale tests:</strong> how much the VIIRS-to-Aqua correction factor would have to shift before the change reverses sign.
      </p>
      <p className="ms__sub">{sc.plain_explanation}</p>
      <div className="ms__scale" aria-label="Correction factor reversal scale">
        <div className="ms__scale-zones">
          {sc.decrease_possible && (
            <div className="ms__zone ms__zone--dec" style={{ left: '0%', width: `${Math.max(0, Math.min(100, dnPos))}%` }}>Decrease</div>
          )}
          <div
            className="ms__zone ms__zone--margin"
            style={{
              left: `${Math.max(0, Math.min(100, dnPos))}%`,
              width: `${Math.max(2, Math.min(100, upPos) - Math.max(0, Math.min(100, dnPos)))}%`,
            }}
          >
            Margin
          </div>
          <div className="ms__zone ms__zone--inc" style={{ left: `${Math.max(0, Math.min(100, upPos))}%`, right: '0%' }}>Increase</div>
        </div>
        <div className="ms__tick" style={{ left: pos(sc.equality_factor) }}><span>equal at {sc.equality_factor.toFixed(2)}×</span></div>
        {sc.stage_a_variants.map((v) => (
          <div
            key={v.variant_id}
            className={`ms__dot ${v.variant_id === 'full_training' ? 'ms__dot--full' : 'ms__dot--loyo'}`}
            style={{ left: pos(v.factor) }}
            title={`${v.variant_id}: ${v.factor.toFixed(3)}×`}
          />
        ))}
        {ai?.effective_factor && (
          <div className="ms__dot ms__dot--ai" style={{ left: pos(ai.effective_factor) }} title={`AI effective factor: ${ai.effective_factor.toFixed(3)}×`} />
        )}
      </div>
      <div className="ms__rev-foot">
        <span><i className="ms__sw ms__sw--full" /> Fitted 2016–2018 factor ({sc.stage_a_variants.find((v) => v.variant_id === 'full_training')?.factor.toFixed(2)}×)</span>
        <span><i className="ms__sw ms__sw--loyo" /> Leave-one-year-out range ({sc.stage_a_envelope ? `${sc.stage_a_envelope[0].toFixed(2)}–${sc.stage_a_envelope[1].toFixed(2)}×` : '—'})</span>
        {ai?.effective_factor && <span><i className="ms__sw ms__sw--ai" /> Residual AI ({ai.effective_factor.toFixed(2)}×)</span>}
      </div>
      <p className="ms__note">
        {sc.envelope_label}.{ai ? ` AI error needed to flip sign: ${fmtRate(ai.rate_error_to_flip_sign)} (${ai.error_to_flip_in_sigma ?? '—'}σ).` : ''}
      </p>
    </div>
  )
}

export default function Mission() {
  const t = useT()
  const text = useTextDir()
  const location = useLocation()
  const navigate = useNavigate()
  const chapter = location.hash === '#replay-3day-gap' ? '#res-risk' :
    ['#res-ground', '#counterfactual-sim', '#res-risk'].includes(location.hash) ? location.hash : '#res-scores'
  const resultLink = (hash: string) => {
    const p = new URLSearchParams(params)
    p.delete('check')
    p.set('view', 'results')
    p.set('mode', 'expert')
    return { search: '?' + p.toString(), hash }
  }
  const [params, setParams] = useSearchParams()

  // The Science Film is optional: a dismissible banner invites first-time visitors instead of a forced redirect.
  const [showFilmBanner, setShowFilmBanner] = useState(() => wantsScienceBriefing(location.search) && !arrivedFromStory(location.search))
  const dismissFilmBanner = () => {
    markScienceBriefingSeen()
    setShowFilmBanner(false)
  }
  const [mode, setMode] = useExperienceMode(location.search)
  const [fromStory] = useState(() => arrivedFromStory(location.search))
  const [guideStep, setGuideStep] = useState(1)
  const [guidePaused, setGuidePaused] = useState(false)
  const [tourNonce, setTourNonce] = useState(0)
  const [selectedReplayId, setSelectedReplayId] = useState<string>('GAUL-3218:2025-06__mid_month_9d')
  const [revealedBlockIdx, setRevealedBlockIdx] = useState<number | null>(null)

  const initialTab = (['case', 'results', 'failures', 'reproduce'].includes(params.get('view') ?? '')
    ? params.get('view')
    : 'case') as TabView

  const [tab, setTab] = useState<TabView>(initialTab)
  const [bench, setBench] = useState<SensorSwitchBenchmark | null>(null)
  const [riskCov, setRiskCov] = useState<RiskCoverageArtifact | null>(null)
  const [eqRepair, setEqRepair] = useState<EqualBudgetRepairArtifact | null>(null)
  const [loading, setLoading] = useState(true)
  const [caseId, setCaseId] = useState<string>(params.get('case') ?? '')
  const [regionFilter, setRegionFilter] = useState<string>('GAUL-3218')

  // Progressive audit flow state
  const [judgeCall, setJudgeCall] = useState<JudgeCall>(null)
  const [targetSensor, setTargetSensor] = useState<'VIIRS' | 'MODIS'>('VIIRS')
  const [revealed, setRevealed] = useState(false)
  const [revealStep, setRevealStep] = useState<1 | 2 | 3>(1)
  const [copiedSentence, setCopiedSentence] = useState(false)
  const [, setSwitchedSensor] = useState(false)
  const [deepTab, setDeepTab] = useState<DeepTab>('none')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickedCandidateId, setPickedCandidateId] = useState<string | null>(null)
  const [reviewedCases, setReviewedCases] = useState<string[]>([])

  // Claim checker inside picker drawer
  const [claimInput, setClaimInput] = useState('')
  const [claimResult, setClaimResult] = useState<ClaimParseResult | null>(null)

  // Results tab state
  const [resultsScope, setResultsScope] = useState<'eligible72' | 'all96'>('eligible72')
  const [resultsLens, setResultsLens] = useState<'mae' | 'stress' | 'decisions' | 'ai_vs_cal'>('mae')
  const [showExtraTables, setShowExtraTables] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null)

  useEffect(() => {
    setPageTitle('/mission')
    const base = `${import.meta.env.BASE_URL}artifacts/`
    loadRiskCoverage(base).then(setRiskCov).catch(() => {})
    loadEqualBudgetRepair(base).then(setEqRepair).catch(() => {})
    loadBenchmark(base).then((loaded) => {
      setBench(loaded)
      if (loaded) {
        const req = params.get('case')
        // Suggested opening case: British Columbia, September 2022. Raw VIIRS calls it flat, while Aqua and
        // Residual AI both see a rise in Aqua detections, so raw alone would have missed it. ?case= links are respected.
        const defaultOpening = 'GAUL-826:2022-09'
        const startId = req && loaded.cases.some((c) => c.case_id === req)
          ? req
          : (loaded.cases.some((c) => c.case_id === defaultOpening)
            ? defaultOpening
            : (loaded.featured_incomplete_case_id ?? loaded.featured_demo_case_id))
        setCaseId(startId)
        const found = loaded.cases.find((c) => c.case_id === startId)
        if (found) setRegionFilter(found.region_id)
      }
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const v = params.get('view') as TabView | null
    if (v && ['case', 'results', 'failures', 'reproduce'].includes(v)) setTab(v)
    const c = params.get('case')
    if (c && c !== caseId && bench?.cases.some((item) => item.case_id === c)) selectCase(c)
    if (bench && params.get('check') === '1') {
      setMode('expert')
      setTab('case')
      setPickerOpen(true)
      const claim = params.get('claim')
      if (claim) handleCheckClaim(claim)
    }
    if (['#counterfactual-sim', '#res-risk', '#res-ground', '#res-scores', '#replay-3day-gap'].includes(location.hash)) {
      setMode('expert')
      setTab('results')

    }
  }, [params, bench, location.hash])

  useEffect(() => {
    if (tab !== 'results') return
    const scroller = document.querySelector('.mission .ms__scroll')
    if (scroller) scroller.scrollTop = 0
    if (location.hash === '#replay-3day-gap') document.getElementById('replay-3day-gap')?.scrollIntoView()
  }, [tab, location.hash, bench])

  const markReviewed = (id: string) => {
    setReviewedCases((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }

  const selectCase = (id: string) => {
    setCaseId(id)
    setJudgeCall(null)
    setTargetSensor('VIIRS')
    setRevealed(false)
    setRevealStep(1)
    setCopiedSentence(false)
    setSwitchedSensor(false)
    setDeepTab('none')
    setPickedCandidateId(null)
    const found = bench?.cases.find((c) => c.case_id === id)
    if (found) setRegionFilter(found.region_id)
    // Keep the open case in the URL so any view can be shared as a link.
    if (params.get('case') !== id) {
      setParams((prev) => {
        const p = new URLSearchParams(prev)
        p.set('case', id)
        p.delete('claim')
        p.delete('check')
        return p
      }, { replace: true })
    }
    // Sync replay selection if the chosen case has 3-day replay data
    const caseReplay = eqRepair?.replay_examples_2024_2025?.find((r) => r.case_id === id)
    if (caseReplay) {
      setSelectedReplayId(caseReplay.replay_id)
      setRevealedBlockIdx(null)
    }
  }

  const switchTab = (next: TabView) => {
    setTab(next)
    if (next !== 'case' && mode === 'guided') {
      setMode('expert')
    }
    setParams((prev) => {
      const p = new URLSearchParams(prev)
      p.set('view', next)
      return p
    })
  }

  const handleModeChange = (next: 'guided' | 'expert') => {
    setMode(next)
    if (next === 'guided') {
      setTab('case')
      setParams((prev) => {
        const p = new URLSearchParams(prev)
        p.set('view', 'case')
        return p
      })
    }
  }

  const openInExpert = (targetTab: 'case' | 'results' = 'case') => {
    setMode('expert')
    if (targetTab === 'results') return navigate(resultLink('#replay-3day-gap'))
    setTab(targetTab)
    setParams((prev) => {
      const p = new URLSearchParams(prev)
      p.set('view', targetTab)
      return p
    })

  }

  // Respect direct links to ?view=results / ?view=failures / ?view=reproduce as Expert views
  const effectiveMode = tab !== 'case' ? 'expert' : mode

  const activeCase = useMemo(
    () => bench?.cases.find((c) => c.case_id === caseId) ?? bench?.cases[0],
    [bench, caseId],
  )
  const mapAreas: AreaView[] = useMemo(() => {
    if (!bench) return []
    return bench.geographic_scope.regions.map((r) => ({
      id: r.region_id,
      name: r.region_name,
      rawOnly: false,
      role: r.role as AreaView['role'],
      entries: [],
      limitation: 'Evaluated on 2016–2018 overlap; 2020–2021 sealed.',
      access: 'evaluated',
    }))
  }, [bench])

  const handleSelectRegion = (rid: string) => {
    setRegionFilter(rid)
    if (!bench) return
    const inReg = bench.cases.filter((c) => c.region_id === rid && c.split === 'open_applicability_2022_2025')
    const pick = inReg.find((c) => c.paired_comparison_eligible && c.flags.raw_wrong_direction) ?? inReg[0]
    if (pick) selectCase(pick.case_id)
  }

  const handleCheckClaim = (sentence?: string) => {
    if (!bench) return
    const q = sentence ?? claimInput
    if (sentence !== undefined) setClaimInput(sentence)
    const res = evaluateBriefingClaim(q, bench)
    setClaimResult(res)
    if (res.status === 'matched' && res.matchedCase) {
      selectCase(res.matchedCase.case_id)
      if (res.claimedDirection === 'increase' || res.claimedDirection === 'decrease') {
        setJudgeCall(res.claimedDirection)
        setRevealed(true)
        markReviewed(res.matchedCase.case_id)
      }
      // The drawer stays open so the verdict message stays visible; the case below has already loaded.
    }
  }

  const openHeadlineChecker = () => {
    openInExpert('case')
    setPickerOpen(true)
    window.setTimeout(() => document.getElementById('claim-input')?.focus(), 120)
  }

  const handleMakeCall = (call: Exclude<JudgeCall, null>) => {
    setJudgeCall(call)
    setRevealStep(1)
    // The verdict appears below the fold: bring it into view so the user sees what changed.
    window.setTimeout(() => document.getElementById('expert-reveal-block')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
    setRevealed(true)
    if (activeCase) markReviewed(activeCase.case_id)
  }

  const handleSwitchSensor = (sensor: 'VIIRS' | 'MODIS') => {
    setTargetSensor(sensor)
    if (sensor === 'MODIS') {
      setSwitchedSensor(true)
      setRevealed(true)
      if (activeCase) markReviewed(activeCase.case_id)
    }
  }

  const copyCommand = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {})
    setCopiedCmd(cmd)
    window.setTimeout(() => setCopiedCmd(null), 1500)
  }

  const activeRegionModel = activeCase && bench ? bench.residual_ai_models.by_region[activeCase.region_id] : undefined
  const pickedCand = activeCase?.evidence_repair?.interactive_candidates.find((c) => c.candidate_id === pickedCandidateId)
  const aiCand = activeCase?.evidence_repair?.interactive_candidates.find((c) => c.selected_by.includes('ai_evidence_repair'))

  const scoreBlock = bench
    ? (resultsScope === 'eligible72'
      ? (bench.scores_eligible_paired_2022_2025 ?? bench.scores_open_applicability_2022_2025)
      : bench.scores_open_applicability_2022_2025)
    : null
  const erBlock = bench
    ? (bench.evidence_repair_experiment_eligible ?? bench.evidence_repair_experiment)
    : null

  const storyCases = bench ? [
    {
      id: bench.featured_incomplete_case_id ?? 'GAUL-3218:2024-07',
      num: 'Case 1 · Start here',
      title: '11 days missing',
      sub: 'California · Jul 2024',
      lesson: '59.3% of the VIIRS–Aqua gap is 11 missing days',
    },
    {
      id: bench.featured_demo_case_id,
      num: 'Case 2 · Supported',
      title: 'A rise in Aqua detections',
      sub: 'British Columbia · Sep 2022',
      lesson: 'Aqua rise survives the satellite switch',
    },
    {
      id: bench.featured_failure_case_id,
      num: 'Case 3 · Honest limit',
      title: 'A simple fix fails',
      sub: 'British Columbia · Nov 2022',
      lesson: 'Single factor reverses. AI stays inside ±0.01.',
    },
  ] : []

  const currentStoryIdx = activeCase ? storyCases.findIndex((s) => s.id === activeCase.case_id) : -1
  const nextStory = currentStoryIdx >= 0 && currentStoryIdx < storyCases.length - 1 ? storyCases[currentStoryIdx + 1] : null

  const recommendedDeep: DeepTab = activeCase?.matched_date_diagnostic ? 'matched' : 'reversal'

  const primaryAiSummary = bench?.scores_eligible_paired_2022_2025?.methods?.baseline_e_residual_ai
  const [rateScope, setRateScope] = useState('eligible')
  const regionScores = bench?.regional_competitor_comparison?.by_method
  const rates = (rateScope === 'all' ? bench?.scores_open_applicability_2022_2025 : bench?.scores_eligible_paired_2022_2025)?.all_predictions_mae_table
  const region = rateScope === 'GAUL-3218' || rateScope === 'GAUL-826' ? rateScope : null
  const rateRows = [
    { name: 'Raw VIIRS', value: region ? regionScores?.raw_handover[region] : rates?.baseline_a_raw_handover?.mae },
    { name: 'Single factor', value: region ? regionScores?.stage_a_point[region] : rates?.baseline_b_point_a_h?.mae },
    { name: 'Seasonal ratio', value: region ? regionScores?.seasonal_ratio[region] : rates?.baseline_seasonal_ratio?.mae },
    { name: 'Residual AI', value: region ? regionScores?.residual_ai[region] : rates?.baseline_e_residual_ai?.mae },
  ]
  const rateValues = rateRows.flatMap(({ value }) => typeof value === 'number' ? [value] : [])
  const primaryConf = primaryAiSummary?.confusion_breakdown

  const missionTourKey = tab === 'case' ? (effectiveMode === 'guided' ? 'mission' : 'mission-expert')
    : tab === 'results' ? chapter.slice(1) : 'mission-' + tab
  const missionTourSteps: TourStep[] = useMemo(() => {
    if (tab === 'failures') return [
      { id: 'failure', selector: '.ms__stack .ms__title', title: 'Where the methods disagree', body: 'Start with the featured month. Compare each method with Aqua to see which reversed the direction and which withheld a call.' },
      { id: 'inspect', selector: '.ms__stack .ms__btnrow', title: 'Trace a decision', body: 'Open the case to inspect the observation calendar. Open the list below to find other months worth checking.' },
    ]
    if (tab === 'reproduce') return [
      { id: 'version', selector: '.ms__kv', title: 'Check the benchmark version', body: 'Compare this fingerprint with the file you downloaded before comparing results.' },
      { id: 'commands', selector: '.ms__cmd', title: 'Run the open benchmark first', body: 'Copy the commands in order. The separate sealed evaluation requires access to the offline data.' },
    ]
    if (tab === 'results') {
      if (chapter === '#counterfactual-sim') return [
        { id: 'levels', selector: '.cf-missions', title: 'Choose a case', body: 'Each checkpoint asks a different question about one month. A check mark saves your progress on this device.' },
        { id: 'goal', selector: '.cf-commander__top', title: 'Read your objective', body: 'Read the question and compare the evidence. Open a hint if you get stuck.' },
        { id: 'move', selector: '.cf-sim__weeks', title: 'Inspect the evidence', body: 'Choose a block here or tap its arc around Earth. Compare the requested blocks before running the experiment. In free play, tapping changes the observations directly.' },
        { id: 'result', selector: '.cf-stage__top-right', title: 'Watch the decision change', body: 'The model can still suggest a direction when observations are missing. “Withheld” means the result cannot be published. Choose the explanation that fits the evidence to solve the case.' },
        { id: 'settings', selector: '.cf-settings', title: 'Try another month', body: 'Changing the mode, month or lens starts free play. Return to a checkpoint to continue the investigation.' },
      ]
      if (chapter === '#res-ground') return [
        { id: 'reference', selector: '#environment-title', title: 'Compare with local records', body: 'Fire reports and burned area measure different things from satellite detections. Use these records to check whether they tell a similar story.' },
        { id: 'region', selector: '.env-check__colhead', title: 'Check each region separately', body: 'Read the dates and units first. Compare methods within one region before moving to the next.' },
      ]
      if (chapter === '#res-risk') return [
        { id: 'risk', selector: '#res-risk-title', title: 'How many calls can we trust?', body: 'Coverage counts how often a method answers. Risk measures how often those answers disagree with the reference.' },
        { id: 'archive', selector: '#replay-3day-gap', title: 'Try a limited recovery budget', body: 'Choose which missing dates to retrieve and compare the outcome with other choices. These are constructed outages.' },
      ]
      return [
        { id: 'summary', selector: '.res-outcomes', title: 'What happened in 72 months?', body: 'Each mark represents one eligible month. Green shows agreement with Aqua. Amber marks a clear Aqua change where the model withheld its call. Grey marks changes too small to call.' },
        { id: 'metric', selector: '#res-scores .res-seg', title: 'Choose your question', body: 'Start with rate error to compare estimates. Try Missing days to see what incomplete records change, or AI contribution to see where simpler methods win.' },
        { id: 'explore', selector: '.res-chapternav', title: 'Test a conclusion yourself', body: 'Open Orbital game to remove a week of observations. Ground records compares the results with local reports. Risk & archive explores the cost of making more calls.' },
      ]
    }
    if (effectiveMode === 'guided') {
      return [
        {
          id: 'mission-mode',
          selector: '[data-tour="mission-mode"]',
          title: 'Switch Guided or Expert anytime',
          body: 'Guided walks you step-by-step with Professor Orez. Switch to Expert whenever you want full tables, diagnostics, and claim testing.',
          actionHint: 'Your selected month stays intact when you switch.',
        },
        {
          id: 'mission-places',
          selector: '[data-tour="mission-places"]',
          title: 'Choose a place',
          body: 'California and British Columbia have step-by-step cases. You can also browse 62 cities in the US and Morocco, or the Northern Australia pilot.',
          actionHint: 'Start with the suggested British Columbia month.',
        },
        {
          id: 'mission-case',
          selector: '[data-tour="mission-case"]',
          title: 'Pick a month',
          body: 'Click a suggested month, or use the dropdown to open any of the 120 months.',
          actionHint: 'Months marked "Includes the missing-days test" have all five steps.',
        },
        {
          id: 'mission-next',
          selector: '[data-tour="mission-next"]',
          title: 'This is the only button you need',
          body: 'The amber button under Professor Orez always takes you to the next step. The step bar above the chart shows where you are; click a finished step to go back.',
          actionHint: 'Click the highlighted button to continue.',
          advanceOnTargetClick: true,
        },
        {
          id: 'mission-sitenav',
          selector: '[data-tour="site-nav"]',
          title: 'Move around the site',
          body: 'This bar leads to every page. Use Feedback to tell us what was unclear.',
          actionHint: 'Click "? Tour" in the top bar to replay this walkthrough.',
        },
      ]
    }
    return [
      {
        id: 'expert-mode',
        selector: '[data-tour="mission-mode"]',
        title: 'Switch Guided or Expert anytime',
        body: 'You are in Expert mode. Switch back to Guided anytime for Professor Orez’s step-by-step walkthrough.',
      },
      {
        id: 'expert-cases',
        selector: '[data-tour="expert-cases"]',
        title: 'Pick a real NASA audit case',
        body: 'Select a featured case on this left rail — missing days trap, publishable rise in Aqua detections, or honest model failure — or click "Browse all 120 months & claim check".',
      },
      {
        id: 'expert-stepper',
        selector: '[data-tour="expert-stepper"]',
        title: 'Follow Steps 1 → 2 → 3',
        body: 'Make your briefing call first on the right, flip satellites to MODIS Aqua, then step through Verdict → Comparison → Defensible Sentence one click at a time.',
      },
      {
        id: 'expert-sitenav',
        selector: '[data-tour="site-nav"]',
        title: 'Navigate across the entire app',
        body: 'Use this bottom bar anytime to jump between Home, Story Intro, Prof. Orez, Fire Cases, Research Lab & Maps, and Blind Pilot — and click "? Tour" in the top bar to replay.',
      },
    ]
  }, [effectiveMode, tab, chapter])

  return (
    <Hud
      className="mission"
      objective={{
        title: t(tab === 'results' && effectiveMode === 'expert' ? 'Overall score' : 'Fire Cases'),
        hint: t(effectiveMode === 'guided'
          ? 'Step through one real NASA fire month with Professor Orez.'
          : tab === 'results'
            ? 'California and British Columbia · 2022–2025 · Satellite benchmark'
            : tab === 'failures'
              ? 'Where harmonization breaks — and the coverage cost of holding back.'
              : tab === 'reproduce'
                ? 'Deterministic verification commands, hashes, and sealed holdout audit.'
                : 'Audit one month in 4 steps. Overall scores are in the tabs above.'),
      }}
      top={
        <div className="orez-topbar">
          <div data-tour="mission-mode">
            <ModeSwitch mode={effectiveMode} onChange={handleModeChange} label="Fire Cases view mode" />
          </div>
          {effectiveMode === 'expert' && (
          <nav className="ms__tabs" aria-label="Mission sections" data-tour="mission-tabs">
            <button type="button" className="chip" aria-pressed={tab === 'case'} onClick={() => switchTab('case')}>Try a case</button>
            <button type="button" className="chip" aria-pressed={tab === 'results'} onClick={() => switchTab('results')}>Overall score</button>
            <button type="button" className="chip" aria-pressed={tab === 'failures'} onClick={() => switchTab('failures')}>When models fail</button>
            <button type="button" className="chip" aria-pressed={tab === 'reproduce'} onClick={() => switchTab('reproduce')}>Reproduce</button>
          </nav>
          )}
          {missionTourSteps.length > 0 && (
            <button
              type="button"
              className="stour__replaybtn"
              onClick={() => setTourNonce((n) => n + 1)}
              title="Replay interactive walkthrough"
            >
              {t('? Tour')}
            </button>
          )}
          <Link
            className="stour__replaybtn"
            to="/briefing?next=mission"
            style={{ textDecoration: 'none' }}
            title="Watch the 2-minute narrated Science Briefing film"
          >
            ▶ {t('Science Film')}
          </Link>
          {effectiveMode === 'expert' && (
          <button
            type="button"
            className="stour__replaybtn"
            title="Copy a link that opens this exact case and view"
            onClick={() => {
              const p = new URLSearchParams(window.location.search)
              if (activeCase) p.set('case', activeCase.case_id)
              p.set('view', tab)
              p.set('mode', effectiveMode)
              navigator.clipboard?.writeText(`${window.location.origin}/mission?${p.toString()}${tab === 'results' ? location.hash : ''}`).catch(() => {})
              setCopiedCmd('__link__')
              window.setTimeout(() => setCopiedCmd(null), 1500)
            }}
          >
            {copiedCmd === '__link__' ? 'Link copied' : 'Copy link'}
          </button>
          )}
        </div>
      }
      bottom={<SiteNav active="mission" />}
    >
      <SpotlightTour
        key={missionTourKey}
        tourKey={missionTourKey}
        steps={missionTourSteps}
        ready={!loading && Boolean(bench && activeCase)}
        replayNonce={tourNonce}
        translated={tab === 'case' && effectiveMode === 'guided'}
      />
      <div className="ms__scroll">
        {effectiveMode === 'expert' && <EnglishOnly />}
        <div className={`ms__container ${tab === 'case' || tab === 'results' ? 'ms__container--wide' : ''}`}>
          {loading && <section className="ms__card"><p className="ms__sub" {...text}>{t('Loading real satellite fire cases…')}</p></section>}
          {!loading && !bench && <section className="ms__card"><p className="ms__sub" {...text}>{t('Benchmark bundle not found.')}</p></section>}
          {showFilmBanner && tab !== 'results' && (
            <aside className="ms__filmbanner" {...text} aria-label={t('Science Film suggestion')}>
              <p>{t('New here? The 2-minute Science Film explains the satellite switch first.')}</p>
              <Link className="chip" to="/briefing?next=mission" onClick={() => markScienceBriefingSeen()}>▶ {t('Watch')}</Link>
              <button type="button" className="chip chip--quiet" onClick={dismissFilmBanner}>{t('Dismiss')}</button>
            </aside>
          )}

          {/* ===================== GUIDED VIEW (PROFESSOR OREZ) ===================== */}
          {bench && tab === 'case' && activeCase && effectiveMode === 'guided' && (
            <GuidedFireCases
              bench={bench}
              activeCase={activeCase}
              eqRepair={eqRepair}
              fromStory={fromStory}
              step={guideStep}
              onStepChange={setGuideStep}
              paused={guidePaused}
              onTogglePause={() => setGuidePaused((p) => !p)}
              selectedReplayId={selectedReplayId}
              onSelectReplayId={setSelectedReplayId}
              revealedBlockIdx={revealedBlockIdx}
              onRevealBlockIdx={setRevealedBlockIdx}
              onSelectCase={selectCase}
              onOpenExpert={openInExpert}
              onOpenSimulator={() => {
                navigate(resultLink('#counterfactual-sim'))
              }}
              onTestHeadline={openHeadlineChecker}
            />
          )}

          {/* ===================== TAB 1 (EXPERT): FULL-VIEWPORT 2-COLUMN AUDIT WORKBENCH ===================== */}
          {bench && tab === 'case' && activeCase && effectiveMode === 'expert' && (
            <div className="ms__expert-grid">
              {/* LEFT STICKY COMMAND RAIL: CASE PICKER + 3-STEP WORKFLOW */}
              <aside className="ms__expert-rail" aria-label="Case picker and workflow steps">
                <p className="ms__raillabel">Example months</p>
                <div className="ms__stories ms__stories--rail" role="group" aria-label="Example months" data-tour="expert-cases">
                  {storyCases.map((sc) => {
                    const isActive = activeCase.case_id === sc.id
                    const isDone = reviewedCases.includes(sc.id)
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        className={`ms__storybtn ${isActive ? 'is-active' : ''} ${isDone ? 'is-done' : ''}`}
                        aria-current={isActive ? 'step' : undefined}
                        onClick={() => selectCase(sc.id)}
                      >
                        <div className="ms__storyhead">
                          <strong>{sc.title}</strong>
                          {isDone && <span className="ms__storydone" aria-label="reviewed">✓</span>}
                        </div>
                        <span className="ms__storysub">{sc.sub}</span>
                      </button>
                    )
                  })}
                </div>

                <button
                  type="button"
                  className="chip"
                  style={{ width: '100%', justifyContent: 'center' }}
                  aria-expanded={pickerOpen}
                  onClick={() => setPickerOpen((v) => !v)}
                >
                  {pickerOpen ? 'Close the month finder' : `All ${bench.cases.length} months · Test a headline`}
                </button>

                {/* ONE 4-STEP FLOW, SHARED BY THIS RAIL AND THE PROOF PANEL */}
                <ol className="ms__stepper ms__stepper--rail" aria-label="Audit steps" data-tour="expert-stepper">
                  {([
                    { n: 1, title: 'Make your call', hint: 'Would you publish the draft sentence?' },
                    { n: 2, title: 'See the verdict', hint: 'What The Third Eye concludes' },
                    { n: 3, title: 'Compare methods', hint: 'Raw satellite, AI, old satellite' },
                    { n: 4, title: 'Get the sentence', hint: 'A sentence you can defend' },
                  ] as const).map((s) => {
                    const current = revealed ? revealStep + 1 : 1
                    const state = s.n < current ? 'is-done' : s.n === current ? 'is-current' : ''
                    const locked = s.n > 1 && !revealed
                    return (
                      <li key={s.n} className={state}>
                        <button
                          type="button"
                          className="ms__stepbtn"
                          disabled={locked}
                          aria-current={s.n === current ? 'step' : undefined}
                          onClick={() => {
                            if (s.n === 1) {
                              document.getElementById('expert-call-block')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                              return
                            }
                            setRevealStep((s.n - 1) as 1 | 2 | 3)
                            window.setTimeout(() => document.getElementById('expert-reveal-block')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40)
                          }}
                        >
                          <span className="ms__stepidx">{s.n < current ? '✓' : s.n}</span>
                          <div>
                            <strong>{s.title}</strong>
                            <span>{locked ? 'Unlocks after your call' : s.hint}</span>
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </aside>

              {/* RIGHT GENEROUS WORKSPACE: CASE FINDER (IF OPEN) + MAIN AUDIT CARD AT TOP */}
              <div className="ms__expert-main">
                {/* COLLAPSIBLE DRAWER: Interactive Map + Month Selector + Deterministic Claim Checker */}
                {pickerOpen && (
                  <section className="ms__drawer" aria-label="Choose a region, month, or test a sentence">
                    <div className="ms__drawer-col">
                      <h3 className="ms__drawer-title">Pick a region</h3>
                      <AreaMap areas={mapAreas} selected={regionFilter} onSelect={handleSelectRegion} compact />
                    </div>
                    <div className="ms__drawer-col">
                      <h3 className="ms__drawer-title">Jump to any evaluated month</h3>
                      <p className="ms__note">{bench.cases.length} months in total: {bench.cases.filter((c) => c.region_id === 'GAUL-3218').length} California + {bench.cases.filter((c) => c.region_id === 'GAUL-826').length} British Columbia (2019 development and 2022–2025 open). 2020–2021 is sealed.</p>
                      <MonthPicker id="expert-month" label="Choose a month" options={bench.cases.map(c => benchmarkMonth(c, 'expert'))}
                        value={activeCase.case_id} onChange={selectCase} />

                      <h3 className="ms__drawer-title" style={{ marginTop: 12 }}>Test a briefing sentence</h3>
                      <p className="ms__note">Name California or British Columbia, a month and a year. We check whether the satellite fire detection rate rose or fell against the same calendar month in the 2016–2018 Aqua baseline. This cannot verify wildfire counts or month-to-month changes.</p>
                      <form className="ms__claimform" onSubmit={(e) => { e.preventDefault(); handleCheckClaim() }}>
                        <label className="sr-only" htmlFor="claim-input">Seasonal briefing claim</label>
                        <input
                          id="claim-input"
                          type="text"
                          value={claimInput}
                          onChange={(e) => { setClaimInput(e.target.value); setClaimResult(null) }}
                          placeholder="e.g. British Columbia fire activity rose in September 2022"
                        />
                        <button type="submit" className="chip">Check</button>
                      </form>
                      <div className="ms__presets">
                        {EXAMPLE_CLAIMS.map((ex) => (
                          <button key={ex} type="button" className="ms__preset" onClick={() => handleCheckClaim(ex)}>{ex}</button>
                        ))}
                      </div>
                      {claimResult && (
                        <div
                          className={`ms__notice ms__notice--${claimResult.status} ${claimResult.verdictOnClaim ? `is-${claimResult.verdictOnClaim}` : ''}`}
                          role="status"
                          aria-live="polite"
                        >
                          {claimResult.message}
                          {claimResult.status === 'matched' && (
                            <div className="ms__notice__actions">
                              <button type="button" className="chip chip--quiet" onClick={() => {
                                setPickerOpen(false)
                                window.setTimeout(() => document.getElementById('expert-reveal-block')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
                              }}>
                                See the evidence for this month ↓
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                )}

              {/* MAIN SINGLE-FOCUS AUDIT CARD */}
              <section className="ms__card ms__card--main">
                <p className="ms__casefacts" title={activeCase.case_id}>
                  {activeCase.region_name} · {activeCase.period_label} ·{' '}
                  <span className={activeCase.paired_comparison_eligible ? 'is-ok' : 'is-warn'}>
                    {activeCase.paired_comparison_eligible
                      ? `all ${activeCase.coverage_check.days_in_period} days recorded`
                      : coverageSummary(activeCase)}
                  </span>
                </p>

                <h2 className="ms__title">
                  {activeCase.case_id === 'GAUL-3218:2024-07'
                    ? 'You’re preparing California’s July 2024 fire briefing. Would you publish that fire fell?'
                    : `Did fire in ${activeCase.region_name} rise or fall in ${activeCase.period_label}?`}
                </h2>
                {(() => {
                  const bp = buildBriefingPair(activeCase)
                  return (
                    <div className="ms__sentence-box" role="note">
                      <span className="ms__vlabel">The raw new-satellite data suggests this sentence</span>
                      <p className="ms__sentence-quote">&ldquo;{bp.proposed}&rdquo;</p>
                    </div>
                  )
                })()}
                <p className="ms__sub">
                  Look at the bars, then choose below. Changes smaller than ±{activeCase.practical_margin_tau} count as flat.
                </p>

                {/* VISUAL COMPARISON BARS + LIVE CAUSE-AND-EFFECT READOUT */}
                {(() => {
                  const baseRate = activeCase.observations.aqua_baseline_rate
                  const shownTarget = targetSensor === 'VIIRS'
                    ? activeCase.observations.viirs_target_rate
                    : (activeCase.observations.aqua_target_rate ?? 0)
                  const aiRate = activeCase.predictions.residual_ai.target_rate ?? 0
                  const rawDelta = shownTarget - baseRate
                  const maxVal = Math.max(baseRate, activeCase.observations.viirs_target_rate, activeCase.observations.aqua_target_rate ?? 0, aiRate, 0.02) * 1.15
                  const pct = (v: number) => `${Math.max(3, (v / maxVal) * 100).toFixed(1)}%`

                  return (
                    <div className="ms__chart">
                      <div className="ms__switchrow">
                        <div className="ms__switchprompt">
                          <strong>Show {activeCase.period_label} from:</strong>
                          {targetSensor === 'MODIS' && <span>The old satellite on both bars: this is the answer we check against.</span>}
                        </div>
                        <div className="ms__toggle" role="group" aria-label="Which satellite to show for this month">
                          <button
                            type="button"
                            className={`ms__tbtn ${targetSensor === 'VIIRS' ? 'is-viirs' : ''}`}
                            aria-pressed={targetSensor === 'VIIRS'}
                            onClick={() => handleSwitchSensor('VIIRS')}
                          >
                            New satellite (VIIRS, raw)
                          </button>
                          <button
                            type="button"
                            className={`ms__tbtn ${targetSensor === 'MODIS' ? 'is-modis' : ''}`}
                            aria-pressed={targetSensor === 'MODIS'}
                            onClick={() => handleSwitchSensor('MODIS')}
                          >
                            Old satellite (MODIS Aqua)
                          </button>
                        </div>
                      </div>

                      <div className="ms__barlist">
                        <div className="ms__baritem">
                          <div className="ms__barlbl">
                            <strong>Usual level</strong>
                            <span>{activeCase.baseline_label} · old satellite</span>
                          </div>
                          <div className="ms__track"><div className="ms__fill ms__fill--aqua" style={{ width: pct(baseRate) }} /></div>
                          <span className="ms__num">{fmtRate(baseRate)}</span>
                        </div>
                        <div className="ms__baritem">
                          <div className="ms__barlbl">
                            <strong>{activeCase.period_label}</strong>
                            <span>{targetSensor === 'VIIRS' ? 'New satellite, raw' : 'Old satellite (the check)'}</span>
                          </div>
                          <div className="ms__track">
                            <div className={`ms__fill ${targetSensor === 'VIIRS' ? 'ms__fill--viirs' : 'ms__fill--aqua'}`} style={{ width: pct(shownTarget) }} />
                          </div>
                          <span className="ms__num">{fmtRate(shownTarget)}</span>
                        </div>
                        {revealed && (
                          <div className="ms__baritem ms__baritem--ai">
                            <div className="ms__barlbl">
                              <strong>Residual AI estimate</strong>
                              <span>New satellite, rescaled to the old one</span>
                            </div>
                            <div className="ms__track"><div className="ms__fill ms__fill--ai" style={{ width: pct(aiRate) }} /></div>
                            <span className="ms__num">{fmtRate(aiRate)}</span>
                          </div>
                        )}
                      </div>

                      <div className="ms__livebar" aria-live="polite">
                        <span>
                          Change from the usual level: <strong>{fmtSigned(rawDelta)}</strong> fire cell-days per 1,000 clear land cell-days
                        </span>
                        {revealed && targetSensor === 'VIIRS' && (
                          <button type="button" className="ms__inlinebtn" onClick={() => handleSwitchSensor('MODIS')}>
                            Check with the old satellite →
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })()}

                {/* STEP 1 ACTION: STRUCTURED DECISION CARDS */}
                <div className="ms__callblock" id="expert-call-block">
                  <div className="ms__callhead">
                    <div>
                      <h3 className="ms__call-title">
                        {revealed ? 'Step 1 · Your call' : 'Step 1 · Your call: what would you publish?'}
                      </h3>
                      <p className="ms__note">
                        {revealed
                          ? 'You can change it at any time. The verdict below updates with your choice.'
                          : 'Choose before you see the answer. The verdict appears right below.'}
                      </p>
                    </div>
                    {!revealed && (
                      <button type="button" className="ms__linkbtn" onClick={() => handleMakeCall('insufficient_evidence')}>
                        Not sure? Show me the answer
                      </button>
                    )}
                  </div>
                  <div className="ms__callgrid" role="group" aria-label="Choose briefing verdict">
                    {CALL_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`ms__callcard ${judgeCall === opt.value ? 'is-selected' : ''}`}
                        aria-pressed={judgeCall === opt.value}
                        onClick={() => handleMakeCall(opt.value)}
                      >
                        <strong>{opt.title}</strong>
                        <span>{opt.detail}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* STEP 2: 3-CLICK BRIEFING DECISION SUPPORT REVEAL */}
                {revealed && (() => {
                  const syn = buildCaseSynthesis(activeCase, judgeCall)
                  const bp = buildBriefingPair(activeCase)
                  const md = activeCase.matched_date_diagnostic
                  const briefMarkdown = [
                    `# THE THIRD EYE — Defensible Fire Briefing Note`,
                    ``,
                    `- **Region & Period:** ${activeCase.region_name} · ${activeCase.period_label} (\`${activeCase.case_id}\`)`,
                    `- **Proposed raw sentence:** "${bp.proposed}" (${bp.proposedSupported ? 'Supported' : 'Not supported'})`,
                    `- **Defensible briefing sentence:** "${bp.defensible}"`,
                    ``,
                    `## Underlying Evidence & Sources`,
                    ...bp.evidenceLines.map((l) => `- ${l}`),
                    `- **Benchmark SHA-256:** \`${bench?._manifest?.sha256 ?? 'unverified'}\``,
                    `- **Caveat:** MODIS Aqua is a same-sensor satellite reference, not ground-truth fire count. NASA FIRMS points are excluded.`,
                    ``,
                  ].join('\n')

                  return (
                    <div className="ms__reveal" id="expert-reveal-block">
                      {/* TRUE 1-STEP-AT-A-TIME PROGRESSIVE REVEAL (NO WALL OF BOXES) */}
                      <div className="ms__walk">
                        {/* REVEAL STEP 1: CHOICE-REACTIVE PARALLEL-UNIVERSE VERDICT */}
                        {revealStep === 1 && (
                          <div className="ms__revealstep">
                            <div className={`ms__synthesis ms__synthesis--${syn.tone}`} role="status">
                              <span className={`ms__dotmark ms__dotmark--${syn.tone}`} aria-hidden="true" />
                              <div>
                                <h3>{syn.headline}</h3>
                                <p>{syn.body}</p>
                                {syn.consequence && (
                                  <p className="ms__synconseq">{syn.consequence}</p>
                                )}
                                {syn.recommendedCall && (
                                  <button
                                    type="button"
                                    className="ms__synretry"
                                    onClick={() => handleMakeCall(syn.recommendedCall!)}
                                  >
                                    Try &ldquo;{CALL_SHORT[syn.recommendedCall]}&rdquo; instead →
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="orez-stepfooter">
                              <div className="orez-stepfooter__meta">

                                <span>
                                  {md && !activeCase.paired_comparison_eligible
                                    ? `Next: why the missing ${md.days_in_month - md.shared_dates_count} days matter, and what each method says`
                                    : 'Next: what each method says about this month'}
                                </span>
                              </div>
                              <button type="button" className="orez-stepfooter__next" onClick={() => setRevealStep(2)}>
                                {md && !activeCase.paired_comparison_eligible
                                  ? 'Next: Compare methods →'
                                  : 'Next: Compare methods →'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* REVEAL STEP 2: MATCHED-DATE REPLAY + 3-METHOD COMPARISON */}
                        {revealStep === 2 && (
                          <div className="ms__revealstep">
                            {md && !activeCase.paired_comparison_eligible && (
                              <div className="ms__banner ms__banner--warn" role="status">
                                <div>
                                  <strong>Incomplete coverage</strong>
                                  <p style={{ margin: '4px 0 0' }}>{coverageSummary(activeCase)} {dateReplay(activeCase)}</p>
                                </div>
                              </div>
                            )}

                            <div className="ms__verdicts" aria-label="Comparison of three methods">
                              <div className="ms__vbox">
                                <span className="ms__vlabel">New satellite, raw</span>
                                <strong>{LABEL_PLAIN[activeCase.predictions.raw_handover.label]}</strong>
                                <p>Change {fmtSigned(activeCase.predictions.raw_handover.effect)} from the usual level.</p>
                              </div>

                              <div className="ms__vbox ms__vbox--ai">
                                <span className="ms__vlabel">The Third Eye</span>
                                <strong>{LABEL_PLAIN[activeCase.predictions.residual_ai.label]}</strong>
                                <p>
                                  {activeCase.predictions.residual_ai.label === 'insufficient_evidence'
                                    ? !activeCase.paired_comparison_eligible
                                      ? coverageSummary(activeCase)
                                      : `Stays silent: the adjusted change (${fmtSigned(activeCase.predictions.residual_ai.effect)}) is too small to tell apart from calibration error.`
                                    : `Adjusted change ${fmtSigned(activeCase.predictions.residual_ai.effect)}, large enough to survive the satellite switch.`}
                                </p>
                              </div>

                              <div className="ms__vbox">
                                <span className="ms__vlabel">Old satellite (the check)</span>
                                <strong>{LABEL_PLAIN[activeCase.reference_aqua_to_aqua.label]}</strong>
                                <p>
                                  Change {fmtSigned(activeCase.reference_aqua_to_aqua.effect)} on the same satellite as the usual level.
                                  {judgeCall && (
                                    <> Your call ({LABEL_PLAIN[judgeCall]}): <b>{judgeCall === activeCase.reference_aqua_to_aqua.label ? 'matched' : judgeCall === 'insufficient_evidence' ? 'held back' : 'disagreed'}</b>.</>
                                  )}
                                </p>
                              </div>
                            </div>

                            <div className="orez-stepfooter">
                              <div className="orez-stepfooter__meta">

                                <span>Next: a sentence you could publish</span>
                              </div>
                              <div className="orez-stepfooter__actions">
                                <button type="button" className="orez-btn orez-btn--ghost" onClick={() => setRevealStep(1)}>
                                  ← Back
                                </button>
                                <button type="button" className="orez-stepfooter__next" onClick={() => setRevealStep(3)}>
                                  Next: Get the sentence →
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* REVEAL STEP 3: DEFENSIBLE BRIEFING SENTENCE & EXPORT */}
                        {revealStep === 3 && (
                          <div className="ms__revealstep">
                            <div className={`ms__briefcard ms__briefcard--${bp.proposedSupported ? 'ok' : 'warn'}`}>
                              <div className="ms__briefcol">
                                <span className="ms__vlabel">The raw-data sentence</span>
                                <p className={bp.proposedSupported ? 'ms__prop--ok' : 'ms__prop--no'}>&ldquo;{bp.proposed}&rdquo;</p>
                                <span className={`ms__tag ${bp.proposedSupported ? 'ms__tag--ok' : 'ms__tag--warn'}`}>
                                  {bp.proposedSupported ? 'Supported' : 'Not supported'}
                                </span>
                              </div>
                              <div className="ms__briefcol ms__briefcol--def">
                                <span className="ms__vlabel">A sentence you can defend</span>
                                <p className="ms__defquote">&ldquo;{bp.defensible}&rdquo;</p>
                                <div className="ms__btnrow">
                                  <button
                                    type="button"
                                    className="chip"
                                    onClick={() => {
                                      navigator.clipboard?.writeText(bp.defensible).catch(() => {})
                                      setCopiedSentence(true)
                                      window.setTimeout(() => setCopiedSentence(false), 1600)
                                    }}
                                  >
                                    {copiedSentence ? 'Copied ✓' : 'Copy sentence'}
                                  </button>
                                  <button
                                    type="button"
                                    className="chip chip--quiet"
                                    onClick={() => downloadFile(`briefing_${activeCase.case_id.replace(':', '_')}.md`, briefMarkdown, 'text/markdown')}
                                  >
                                    Download evidence note (.md)
                                  </button>
                                </div>
                              </div>
                            </div>

                            <div className="orez-stepfooter">
                              <div className="orez-stepfooter__meta">

                                <span>
                                  {nextStory ? `Next example: ${nextStory.title} (${nextStory.sub})` : 'You have finished the example months.'}
                                </span>
                              </div>
                              <div className="orez-stepfooter__actions">
                                <button type="button" className="orez-btn orez-btn--ghost" onClick={() => setRevealStep(2)}>
                                  ← Back
                                </button>
                                {nextStory && (
                                  <button type="button" className="orez-stepfooter__next" onClick={() => selectCase(nextStory.id)}>
                                    Next case: {nextStory.sub} →
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })()}

                {/* OPTIONAL COLLAPSED DEEP DIAGNOSTICS (2019 CALIBRATION WEEK, REVERSAL, RAW COUNTS) */}
                {revealed && (
                  <details className="ms__more-diag">
                    <summary className="ms__more-summary">
                      More detail for experts
                    </summary>
                    <div className="ms__deep">
                    <div className="ms__deep-tabs" role="group" aria-label="Inspect deeper evidence">
                      {activeCase.matched_date_diagnostic && (
                        <button
                          type="button"
                          className={`chip ${recommendedDeep === 'matched' ? '' : 'chip--quiet'}`}
                          aria-pressed={deepTab === 'matched'}
                          onClick={() => setDeepTab(deepTab === 'matched' ? 'none' : 'matched')}
                        >
                          Check dates and coverage
                        </button>
                      )}
                      <button
                        type="button"
                        className={`chip ${recommendedDeep === 'reversal' ? '' : 'chip--quiet'}`}
                        aria-pressed={deepTab === 'reversal'}
                        onClick={() => setDeepTab(deepTab === 'reversal' ? 'none' : 'reversal')}
                      >
                        What would flip this answer?
                      </button>
                      {activeCase.evidence_repair && (
                        <button
                          type="button"
                          className="chip chip--quiet"
                          aria-pressed={deepTab === 'repair'}
                          onClick={() => setDeepTab(deepTab === 'repair' ? 'none' : 'repair')}
                        >
                          Check one archived week
                        </button>
                      )}
                      <button
                        type="button"
                        className="chip chip--quiet"
                        aria-pressed={deepTab === 'numbers'}
                        onClick={() => setDeepTab(deepTab === 'numbers' ? 'none' : 'numbers')}
                      >
                        Exact numbers and export
                      </button>
                    </div>

                    {deepTab === 'matched' && activeCase.matched_date_diagnostic && (() => {
                      const md = activeCase.matched_date_diagnostic
                      return (
                        <div className="ms__deep-body">
                          <p className="ms__deep-lead">
                            <strong>What this 3-view check separates:</strong> the effect of matching dates on each record and the remaining difference on shared dates. Different usable pixels can still affect that difference.
                          </p>
                          <div className="ms__verdicts">
                            <div className="ms__vbox">
                              <span className="ms__vlabel">View 1 · All available days</span>
                              <strong>Gap {fmtSigned(md.total_raw_gap_viirs_minus_aqua)}</strong>
                              <p>
                                Aqua ({md.aqua_days_present}d): <b>{fmtRate(md.view_1_available_days.aqua_rate)}</b> ({LABEL_PLAIN[md.view_1_available_days.aqua_direction]}).<br />
                                VIIRS ({md.viirs_days_present}d): <b>{fmtRate(md.view_1_available_days.viirs_rate)}</b> ({LABEL_PLAIN[md.view_1_available_days.viirs_direction]}).
                              </p>
                            </div>
                            <div className="ms__vbox ms__vbox--ai">
                              <span className="ms__vlabel">View 2 · Same {md.shared_dates_count} dates (fixed Aqua)</span>
                              <strong>{dateReplay(activeCase) || 'Both calendars cover the full month.'}</strong>
                              <p>
                                Restricting Aqua to {md.shared_dates_count} shared dates changes the rate from {fmtRate(md.view_1_available_days.aqua_rate)} to <b>{fmtRate(md.view_2_matched_dates_fixed_aqua.aqua_matched_rate)}</b> ({fmtSigned(md.view_2_matched_dates_fixed_aqua.date_selection_shift)} shift before switching sensors).
                              </p>
                            </div>
                            <div className="ms__vbox">
                              <span className="ms__vlabel">View 3 · Same dates &amp; common pixels</span>
                              <strong>VIIRS minus Aqua on shared dates</strong>
                              <p>
                                Shared-date gap before matching pixels: {fmtSigned(md.view_3_same_date_sensor_and_common_pixel.sensor_shift_on_shared_dates)}. On {md.view_3_same_date_sensor_and_common_pixel.common_pixel_o_total.toLocaleString('en-US')} mutually usable cell-days: Aqua {fmtRate(md.view_3_same_date_sensor_and_common_pixel.common_pixel_aqua_rate)} vs VIIRS {fmtRate(md.view_3_same_date_sensor_and_common_pixel.common_pixel_viirs_rate)} (ratio {md.view_3_same_date_sensor_and_common_pixel.common_pixel_ratio_aqua_over_viirs?.toFixed(2) ?? '—'}×).
                              </p>
                            </div>
                          </div>
                          {md.viirs_days_present > md.shared_dates_count && (
                            <p className="ms__note">Returning from shared dates to all available VIIRS dates adds {fmtSigned(md.view_3_same_date_sensor_and_common_pixel.viirs_calendar_shift)} to the gap.</p>
                          )}
                          {md.missing_aqua_dates.length > 0 && <p className="ms__note">Missing Aqua UTC dates: {md.missing_aqua_dates.join(', ')}.</p>}
                          {md.missing_viirs_dates.length > 0 && (
                            <p className="ms__note">
                              Missing VIIRS UTC dates ({md.missing_viirs_dates.length}): {md.missing_viirs_dates.join(', ')}.
                            </p>
                          )}
                        </div>
                      )
                    })()}

                    {deepTab === 'reversal' && (
                      <div className="ms__deep-body">
                        <ReversalScale c={activeCase} />
                      </div>
                    )}

                    {deepTab === 'repair' && activeCase.evidence_repair && (
                      <div className="ms__deep-body">
                        <p className="ms__deep-lead">
                          <strong>Open development experiment (1 archived 2019 week):</strong> pick one week from the previously inspected 2019 development pool using only pre-reveal VIIRS rate and coverage to see how revealing its Aqua rate updates the estimate.
                        </p>
                        <div className="ms__candgrid">
                          {activeCase.evidence_repair.interactive_candidates.slice(0, 4).map((cand) => (
                            <button
                              key={cand.candidate_id}
                              type="button"
                              className={`ms__cand ${pickedCandidateId === cand.candidate_id ? 'is-picked' : ''}`}
                              onClick={() => setPickedCandidateId(cand.candidate_id)}
                            >
                              <strong>{cand.period_label}</strong>
                              <span>VIIRS {fmtRate(cand.viirs_r)} · {(cand.viirs_usable_fraction * 100).toFixed(0)}% cov</span>
                              {cand.selected_by.length > 0 && (
                                <em>{cand.selected_by.map((s) => (s === 'ai_evidence_repair' ? 'AI choice' : s.replace(/_/g, ' '))).join(' · ')}</em>
                              )}
                            </button>
                          ))}
                        </div>
                        {pickedCand && (
                          <div className="ms__er-out">
                            <div>
                              <span className="ms__vlabel">Your choice ({pickedCand.period_label})</span>
                              <p>Revealed Aqua: <b>{fmtRate(pickedCand.reveal.revealed_aqua_r)}</b> → Updated estimate <b>{fmtRate(pickedCand.reveal.updated_target_rate)}</b> ({pickedCand.reveal.after_reveal_status.replace(/_/g, ' ')}).</p>
                            </div>
                            {aiCand && (
                              <div>
                                <span className="ms__vlabel">AI choice ({aiCand.period_label})</span>
                                <p>Revealed Aqua: <b>{fmtRate(aiCand.reveal.revealed_aqua_r)}</b> → Updated estimate <b>{fmtRate(aiCand.reveal.updated_target_rate)}</b> ({aiCand.reveal.after_reveal_status.replace(/_/g, ' ')}).</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {deepTab === 'numbers' && (
                      <div className="ms__deep-body">
                        <p className="ms__deep-lead">
                          <strong>Audit ledger:</strong> exact fire cell-days (D), usable land cell-days (O), and 2016–2018 out-of-fold error scale for {activeCase.case_id}.
                        </p>
                        <dl className="ms__kv">
                          <div><dt>Aqua baseline (D / O)</dt><dd>{activeCase.observations.aqua_baseline_d.toLocaleString('en-US')} / {activeCase.observations.aqua_baseline_o.toLocaleString('en-US')}</dd></div>
                          <div><dt>VIIRS target (D / O)</dt><dd>{activeCase.observations.viirs_target_d.toLocaleString('en-US')} / {activeCase.observations.viirs_target_o.toLocaleString('en-US')}</dd></div>
                          <div><dt>Aqua target (D / O)</dt><dd>{activeCase.observations.aqua_target_d?.toLocaleString('en-US') ?? '—'} / {activeCase.observations.aqua_target_o?.toLocaleString('en-US') ?? '—'}</dd></div>
                          <div><dt>2016–2018 LOYO OOF σ_hat</dt><dd>{fmtRate(activeCase.predictions.residual_ai.sigma_hat)}</dd></div>
                        </dl>
                        {activeRegionModel && (
                          <p className="ms__note">
                            Top learned Ridge features (trained strictly on 2016–2018):{' '}
                            {activeRegionModel.top_learned_effects.slice(0, 3).map((f) => `${f.feature} (${fmtSigned(f.standardized_weight, 4)})`).join(', ')}.
                          </p>
                        )}
                        <div className="ms__btnrow">
                          <button type="button" className="chip chip--quiet" onClick={() => downloadFile(`${activeCase.case_id.replace(':', '_')}.json`, JSON.stringify(activeCase, null, 2), 'application/json')}>Download JSON</button>
                          <button type="button" className="chip chip--quiet" onClick={() => downloadFile(`${activeCase.case_id.replace(':', '_')}.csv`, `case_id,region,period,eligible,aqua_base,viirs_r,ai_rate,aqua_ref\n${activeCase.case_id},${activeCase.region_name},${activeCase.period_label},${activeCase.paired_comparison_eligible},${activeCase.observations.aqua_baseline_rate},${activeCase.observations.viirs_target_rate},${activeCase.predictions.residual_ai.target_rate},${activeCase.observations.aqua_target_rate ?? ''}\n`, 'text/csv')}>Download CSV</button>
                        </div>
                      </div>
                    )}

                    </div>
                  </details>
                )}

                {/* Leaving the case stays secondary: the step footer above holds the single amber Next. */}
                {revealed && (
                  <div className="ms__nextbar">
                    <button type="button" className="chip chip--quiet" onClick={() => { setPickerOpen(true); window.setTimeout(() => document.getElementById('claim-input')?.focus(), 80) }}>
                      Test another month or a headline
                    </button>
                    {activeCase.split === 'open_applicability_2022_2025' && (
                      <button
                        type="button"
                        className="chip chip--quiet"
                        onClick={() => {
                          navigate(resultLink('#counterfactual-sim'))
                        }}
                      >
                        Simulate outages &amp; k* stability →
                      </button>
                    )}
                    {nextStory ? (
                      <button type="button" className="chip chip--quiet" onClick={() => selectCase(nextStory.id)}>
                        Next case: {nextStory.title} ({nextStory.sub}) →
                      </button>
                    ) : (
                      <button type="button" className="chip chip--quiet" onClick={() => switchTab('results')}>
                        See the results for all 72 months →
                      </button>
                    )}
                  </div>
                )}
              </section>

                <p className="ms__note">
                  Aqua MODIS is a same-sensor satellite reference, not ground-truth fire count. 2020–2021 remains sealed and excluded. FIRMS points never enter rates or verdicts.
                </p>
              </div>
            </div>
          )}

          {/* ===================== TAB 2: RESULTS ===================== */}
          {bench && tab === 'results' && scoreBlock && (
            <div className="res-deck">
              <nav className="res-chapternav" aria-label="Results chapters">
                {[
                  ['#res-scores', 'Benchmark'],
                  ['#counterfactual-sim', 'Orbital game'],
                  ['#res-ground', 'Ground records'],
                  ['#res-risk', 'Risk & archive'],
                ].map(([id, text]) => (
                  <Link key={id} to={resultLink(id)} aria-current={chapter === id ? 'page' : undefined}>
                    {id === '#counterfactual-sim' && <span aria-hidden="true">◎</span>}{text}
                  </Link>
                ))}
              </nav>

              {chapter === '#counterfactual-sim' && (
              <Suspense fallback={<section id="counterfactual-sim" className="res-chapter"><p className="ms__sub">Initializing 3D orbital arena…</p></section>}>
                <CounterfactualSimulator key={activeCase?.case_id} activeCaseId={activeCase?.case_id} />
              </Suspense>
              )}

              {/* CHAPTER 02: CONSOLIDATED BENCHMARK LEDGER (1 FOCUSED TABLE AT A TIME) */}
              {chapter === '#res-scores' && (
              <section id="res-scores" className="res-chapter" aria-labelledby="res-scores-title">
                {primaryAiSummary && primaryConf && (
                  <div className="res-outcomes">
                    <div>
                      <h2 id="res-scores-title" className="res-chapter__title">
                        {primaryAiSummary.n_answered_directional} calls agreed with Aqua
                      </h2>
                      <p className="res-chapter__lead">Across {primaryAiSummary.n_total_cases} eligible months, the model withheld {primaryAiSummary.abstention_count} calls. Aqua is a satellite reference, not ground truth.</p>
                      <PlainWords />
                      <Link to={resultLink('#counterfactual-sim')}>Try removing a week of observations →</Link>
                    </div>
                    <div className="res-strip" aria-label="Eligible months grouped by decision">
                      {[
                        { count: primaryAiSummary.n_answered_directional, label: 'Agreed with Aqua' },
                        { count: primaryConf.abstentions_on_decisive_ref, label: 'Aqua changed, call withheld' },
                        { count: primaryConf.abstentions_on_within_margin_ref, label: 'Within ±0.01, withheld' },
                      ].map(({ count, label }) => (
                        <div key={label} style={{ flexGrow: count }}>
                          <div aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} />)}</div>
                          <strong>{count}</strong> {label}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="res-chapter__head">
                  <div className="res-seg" role="group" aria-label="Benchmark table lens">
                    <button
                      type="button"
                      aria-pressed={resultsLens === 'mae'}
                      className={`res-seg__btn ${resultsLens === 'mae' ? 'is-active' : ''}`}
                      onClick={() => setResultsLens('mae')}
                    >
                      Rate error
                    </button>
                    {bench.matched_date_experiment && (
                      <button
                        type="button"
                        aria-pressed={resultsLens === 'stress'}
                        className={`res-seg__btn ${resultsLens === 'stress' ? 'is-active' : ''}`}
                        onClick={() => setResultsLens('stress')}
                      >
                        Missing days
                      </button>
                    )}
                    <button
                      type="button"
                      aria-pressed={resultsLens === 'decisions'}
                      className={`res-seg__btn ${resultsLens === 'decisions' ? 'is-active' : ''}`}
                      onClick={() => setResultsLens('decisions')}
                    >
                      Decisions
                    </button>
                    <button
                      type="button"
                      aria-pressed={resultsLens === 'ai_vs_cal'}
                      className={`res-seg__btn ${resultsLens === 'ai_vs_cal' ? 'is-active' : ''}`}
                      onClick={() => setResultsLens('ai_vs_cal')}
                    >
                      AI contribution
                    </button>
                  </div>
                </div>

                {resultsLens === 'mae' && (
                  <div className="res-panel">
                    <div className="res-rates">
                      <div>
                        <h3 className="res-subblock__title">Mean absolute error</h3>
                        <p>Shorter bars mean closer agreement with Aqua. Rates count fire cell-days per 1,000 usable land cell-days, including months with no issued call.</p>
                        <select aria-label="Rate comparison scope" value={rateScope} onChange={(e) => setRateScope(e.target.value)}>
                          <option value="eligible">Both regions · 72 eligible months</option>
                          {regionScores && <>
                            <option value="GAUL-3218">California · {bench.regional_competitor_comparison?.n_ca} months</option>
                            <option value="GAUL-826">British Columbia · {bench.regional_competitor_comparison?.n_bc} months</option>
                          </>}
                          <option value="all">Sensitivity · all 96 months</option>
                        </select>
                      </div>
                      <div aria-live="polite">
                        {rateRows.map(({ name, value }) => (
                          <div className="res-rate" key={name} data-best={value === Math.min(...rateValues)}>
                            <span>{name}</span>
                            <i aria-hidden="true"><b style={{ width: `${100 * (value ?? 0) / (Math.max(...rateValues) || 1)}%` }} /></i>
                            <strong>{fmtRate(value, 5)}</strong>
                          </div>
                        ))}
                      </div>
                    </div>
                    <details className="res-drawer">
                      <summary>Compare all regions and sample sizes</summary>
                    <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Continuous numeric accuracy table">
                      <table className="ms__table">
                        <thead>
                          <tr>
                            <th>Open-data scope (2022–2025)</th>
                            <th>Raw VIIRS</th>
                            <th>Single-factor a_H</th>
                            <th>Seasonal ratio</th>
                            <th>Residual AI</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="is-hi">
                            <td><strong>72 paired-eligible (Primary pooled)</strong></td>
                            <td>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_a_raw_handover?.mae, 5)}</td>
                            <td>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_b_point_a_h?.mae, 5)}</td>
                            <td>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_seasonal_ratio?.mae, 5)}</td>
                            <td><strong>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_e_residual_ai?.mae, 5)}</strong></td>
                          </tr>
                          {bench.regional_competitor_comparison && (
                            <>
                              <tr>
                                <td>California ({bench.regional_competitor_comparison.n_ca} eligible months)</td>
                                <td>{fmtRate(bench.regional_competitor_comparison.by_method.raw_handover['GAUL-3218'], 5)}</td>
                                <td>{fmtRate(bench.regional_competitor_comparison.by_method.stage_a_point['GAUL-3218'], 5)}</td>
                                <td><strong>{fmtRate(bench.regional_competitor_comparison.by_method.seasonal_ratio['GAUL-3218'], 5)}</strong></td>
                                <td>{fmtRate(bench.regional_competitor_comparison.by_method.residual_ai['GAUL-3218'], 5)}</td>
                              </tr>
                              <tr>
                                <td>British Columbia ({bench.regional_competitor_comparison.n_bc} eligible months)</td>
                                <td>{fmtRate(bench.regional_competitor_comparison.by_method.raw_handover['GAUL-826'], 5)}</td>
                                <td>{fmtRate(bench.regional_competitor_comparison.by_method.stage_a_point['GAUL-826'], 5)}</td>
                                <td className="is-bad">{fmtRate(bench.regional_competitor_comparison.by_method.seasonal_ratio['GAUL-826'], 5)}</td>
                                <td><strong>{fmtRate(bench.regional_competitor_comparison.by_method.residual_ai['GAUL-826'], 5)}</strong></td>
                              </tr>
                            </>
                          )}
                          <tr>
                            <td>All 96 months incl. 24 partial (Sensitivity)</td>
                            <td>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_a_raw_handover?.mae, 5)}</td>
                            <td>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_b_point_a_h?.mae, 5)}</td>
                            <td>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_seasonal_ratio?.mae, 5)}</td>
                            <td><strong>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_e_residual_ai?.mae, 5)}</strong></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    {bench.regional_competitor_comparison && (
                      <p className="ms__note">{bench.regional_competitor_comparison.honest_finding}</p>
                    )}
                    </details>
                  </div>
                )}

                {resultsLens === 'stress' && bench.matched_date_experiment && (
                  <div className="res-panel">
                    <p className="ms__sub">
                      In California July 2024 (20/31 VIIRS days), matching dates on Aqua accounts for <strong>{bench.matched_date_experiment.featured_diagnostic.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent}%</strong> of the apparent drop before any sensor switch. Applying frozen missing-day masks across all 72 complete months shows how often unguarded methods flip direction.
                    </p>
                    <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Missing-day stress test table">
                      <table className="ms__table">
                        <thead>
                          <tr>
                            <th>Frozen mask (n = 72)</th>
                            <th>Aqua flips</th>
                            <th>Stage A flips</th>
                            <th>Stage A MAE (full → masked)</th>
                            <th>Unguarded AI</th>
                            <th>The Third Eye</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.entries(bench.matched_date_experiment.stress_test.by_pattern).map(([pid, row]) => (
                            <tr key={pid}>
                              <td><strong>{row.label}</strong></td>
                              <td className="is-bad">{row.aqua_same_sensor_direction_changed_by_dates_alone} / {row.n_complete_months_tested}</td>
                              <td className="is-bad">{row.stage_a_direction_changed} / {row.n_complete_months_tested}</td>
                              <td>{fmtRate(row.stage_a_mae_complete, 5)} → <strong className="is-bad">{fmtRate(row.stage_a_mae_under_mask, 5)}</strong></td>
                              <td className="is-bad">{row.ai_unguarded_direction_changed} / {row.n_complete_months_tested}</td>
                              <td>{row.third_eye_coverage_gate_withheld} / {row.n_complete_months_tested} withheld</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="ms__note">The Third Eye withholds every incomplete month by rule, so it issues no direction under these masks. This shows the rule working. It is not an accuracy score.</p>
                  </div>
                )}

                {resultsLens === 'decisions' && (
                  <div className="res-panel">
                    <div className="ms__headrow">
                      <p className="ms__sub" style={{ margin: 0 }}>
                        Reversals are opposite-sign errors; missed changes call flat when Aqua moved; unsupported claims announce a change while Aqua stayed inside ±0.01.
                      </p>
                      <div className="ms__toggle" role="group" aria-label="Select scope">
                        <button type="button" className={`ms__tbtn ${resultsScope === 'eligible72' ? 'is-viirs' : ''}`} onClick={() => setResultsScope('eligible72')}>
                          72 Paired-Eligible
                        </button>
                        <button type="button" className={`ms__tbtn ${resultsScope === 'all96' ? 'is-modis' : ''}`} onClick={() => setResultsScope('all96')}>
                          All 96 (Sensitivity)
                        </button>
                      </div>
                    </div>

                    <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Issued decisions table">
                      <table className="ms__table">
                        <thead>
                          <tr>
                            <th>Method</th>
                            <th>Correct dir.</th>
                            <th>Reversals</th>
                            <th>Missed</th>
                            <th>Unsupported</th>
                            <th>Withheld (decisive / margin)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.entries(METHOD_NAMES).map(([k, label]) => {
                            const m = scoreBlock.methods[k]
                            const c = m?.confusion_breakdown
                            if (!m || !c) return null
                            return (
                              <tr key={k} className={k === 'baseline_e_residual_ai' ? 'is-hi' : ''}>
                                <td><strong>{label}</strong></td>
                                <td>{c.correct_directional} / {m.n_decisive_reference_cases}</td>
                                <td className={c.opposite_direction_reversals > 0 ? 'is-bad' : 'is-good'}>{c.opposite_direction_reversals}</td>
                                <td className={c.missed_changes > 0 ? 'is-bad' : 'is-good'}>{c.missed_changes}</td>
                                <td className={c.unsupported_directional_claims > 0 ? 'is-bad' : 'is-good'}>{c.unsupported_directional_claims}</td>
                                <td>{c.abstentions_on_decisive_ref} / {c.abstentions_on_within_margin_ref}</td>
                              </tr>
                            )
                          })}
                          <tr>
                            <td>Block-bootstrap baseline (C)</td>
                            <td colSpan={5} className="ms__mutedcell">Unavailable at whole-region granularity (1 block/region-month &lt; minimum 2 blocks).</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <button type="button" className="chip chip--quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setShowExtraTables((v) => !v)}>
                      {showExtraTables ? 'Hide coverage-matched & Evidence Repair tables' : 'Show coverage-matched & Evidence Repair tables'}
                    </button>

                    {showExtraTables && (
                      <div className="ms__extra">
                        {scoreBlock.coverage_matched.baseline_e_residual_ai && (
                          <>
                            <h3 className="ms__drawer-title">Coverage-matched check (actual answered denominator per method)</h3>
                            <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Coverage-matched check table">
                              <table className="ms__table">
                                <thead>
                                  <tr>
                                    <th>Method on Residual AI&apos;s {scoreBlock.coverage_matched.baseline_e_residual_ai.anchor_decisive_case_count} answered cases</th>
                                    <th>Actual answered</th>
                                    <th>Reversals</th>
                                    <th>Missed</th>
                                    <th>Rate MAE</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {Object.entries(METHOD_NAMES).map(([k, label]) => {
                                    const row = scoreBlock.coverage_matched.baseline_e_residual_ai.methods_on_anchor_subset[k]
                                    if (!row) return null
                                    return (
                                      <tr key={k} className={k === 'baseline_e_residual_ai' ? 'is-hi' : ''}>
                                        <td>{label}</td>
                                        <td>{row.answered_denominator} / {row.anchor_subset_size}</td>
                                        <td>{row.opposite_direction_reversals}</td>
                                        <td>{row.missed_changes}</td>
                                        <td>{fmtRate(row.mae, 5)}</td>
                                      </tr>
                                    )
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}

                        {erBlock && (
                          <>
                            <h3 className="ms__drawer-title" style={{ marginTop: 10 }}>Open Development Experiment · 1-Week Evidence Repair</h3>
                            <p className="ms__note">
                              Honest finding: with 2019 excluded from current 2016–2018 calibration and automatic uncertainty shrinkage disabled, <strong>raw scenario spread</strong> earned the lowest MAE ({fmtRate(erBlock.strongest_mae_value, 6)}), ahead of AI Evidence Repair ({fmtRate(erBlock.summary_by_selector.ai_evidence_repair?.mean_abs_rate_error, 6)}). Algebraic non-equivalence vs highest-activity is verified ({(erBlock.algebraic_novelty_audit.top1_agreement_with_ai.highest_activity * 100).toFixed(0)}% top-1 agreement).
                            </p>
                            <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="1-week evidence repair table">
                              <table className="ms__table">
                                <thead>
                                  <tr>
                                    <th>Selector (budget = 1 week, 72 eligible cases)</th>
                                    <th>Answered / 48</th>
                                    <th>Wrong</th>
                                    <th>Mean abs rate error</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {Object.entries(SELECTOR_NAMES).map(([k, label]) => {
                                    const s = erBlock.summary_by_selector[k]
                                    if (!s) return null
                                    return (
                                      <tr key={k} className={k === erBlock.strongest_mae_selector ? 'is-hi' : ''}>
                                        <td>{label}</td>
                                        <td>{s.n_answered_on_decisive_ref ?? s.mean_answered_on_decisive_ref}</td>
                                        <td>{s.wrong_direction_count ?? s.mean_wrong_direction_count}</td>
                                        <td>{fmtRate(s.mean_abs_rate_error, 6)}</td>
                                      </tr>
                                    )
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {resultsLens === 'ai_vs_cal' && (
                  <AIContributionPanel
                    cases={bench.cases}
                    onInspectCase={(cid) => {
                      const p = new URLSearchParams(params)
                      p.set('case', cid)
                      p.set('view', 'case')
                      p.delete('check')
                      p.delete('claim')
                      setMode('expert')
                      setParams(p)
                      document.querySelector('.mission .ms__scroll')?.scrollTo(0, 0)
                    }}
                  />
                )}
                <p className="ms__note">In the historical V1 city evaluation, raw VIIRS had the lowest error in {FACTS.cities.lowestMaeWinners.raw}/{FACTS.cities.calibrated} calibrated areas. <Link to="/methods#simpler">Where simpler methods win →</Link></p>
              </section>
              )}

              {/* CHAPTER 03: INDEPENDENT GROUND FIRE RECORDS */}
              {chapter === '#res-ground' && <EnvironmentalComparison />}

              {/* CHAPTER 04: RISK–COVERAGE & 3-DAY ARCHIVE RETRIEVAL */}
              {chapter === '#res-risk' && <RiskCoverageCard key={location.hash}
                rc={riskCov}
                eq={eqRepair}
                selectedReplayId={selectedReplayId}
                onSelectReplayId={setSelectedReplayId}
                revealedBlockIdx={revealedBlockIdx}
                onRevealBlockIdx={setRevealedBlockIdx}
              />}
            </div>
          )}

          {/* ===================== TAB 3: REAL FAILURE ===================== */}
          {bench && tab === 'failures' && (
            <div className="ms__stack">
              <section className="ms__card">
                <h2 className="ms__title">Where correction still breaks — and the cost of holding back</h2>
                <p className="ms__sub">
                  {bench.featured_failure_reason} Across the 72 paired-eligible 2022–2025 months, Residual AI withheld <strong>10 clear changes</strong> (including 4 where single-factor a_H answered correctly) to avoid false directional calls.
                </p>
                <div className="ms__btnrow">
                  <button type="button" className="ms__primarybtn" onClick={() => { selectCase(bench.featured_failure_case_id); switchTab('case') }}>
                    Open British Columbia, November 2022 →
                  </button>
                  {bench.featured_incomplete_case_id && (
                    <button type="button" className="chip chip--quiet" onClick={() => { selectCase(bench.featured_incomplete_case_id!); switchTab('case') }}>
                      Open the missing-days case: California, July 2024
                    </button>
                  )}
                </div>
              </section>

              <details className="ms__card foldout">
                <summary>See every open month where a method disagreed with Aqua or withheld</summary>
                <p className="ms__sub">
                  Only complete months from 2022 to 2025. Open a row to see its evidence.
                </p>
                <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
                  <table className="ms__table">
                    <thead>
                      <tr>
                        <th>Case</th>
                        <th>Aqua ref</th>
                        <th>Raw</th>
                        <th>Stage A a_H</th>
                        <th>Residual AI</th>
                        <th>What happened</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bench.cases
                        .filter((c) => c.split === 'open_applicability_2022_2025' && c.paired_comparison_eligible && (c.flags.raw_wrong_direction || c.flags.stage_a_wrong_direction || c.flags.ai_wrong_direction || c.flags.simple_correction_beat_ai))
                        .map((c) => (
                          <tr key={c.case_id} className={c.case_id === bench.featured_failure_case_id ? 'is-hi' : ''}>
                            <td><strong>{c.region_name}</strong> · {c.period_label}</td>
                            <td>{LABEL_PLAIN[c.reference_aqua_to_aqua.label]}</td>
                            <td className={c.flags.raw_wrong_direction ? 'is-bad' : ''}>{LABEL_PLAIN[c.predictions.raw_handover.label]}</td>
                            <td className={c.flags.stage_a_wrong_direction ? 'is-bad' : ''}>{LABEL_PLAIN[c.predictions.stage_a_point.label]}</td>
                            <td className={c.flags.ai_wrong_direction ? 'is-bad' : ''}>{LABEL_PLAIN[c.predictions.residual_ai.label]}</td>
                            <td>
                              {c.case_id === bench.featured_failure_case_id
                                ? 'Stage A reversed direction. AI withheld.'
                                : c.flags.simple_correction_beat_ai
                                  ? 'AI withheld an Aqua change (coverage cost)'
                                  : c.flags.stage_a_wrong_direction
                                    ? 'Stage A unsupported/wrong'
                                    : 'Raw handover mismatch'}
                            </td>
                            <td>
                              <button type="button" className="chip chip--quiet" onClick={() => { selectCase(c.case_id); switchTab('case') }}>Open →</button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          )}

          {/* ===================== TAB 4: REPRODUCE ===================== */}
          {bench && tab === 'reproduce' && (
            <section className="ms__card">
              <h2 className="ms__title">Reproduce every table, hash, and sealed evaluation check</h2>
              <p className="ms__sub">
                Every number rendered on this site comes directly from the SHA-256 verified benchmark artifact below. Run the three commands in order to rebuild the open 72-month metrics, verify leakage tests, or score the sealed 2020–2021 holdout.
              </p>
              <dl className="ms__kv">
                <div><dt>Benchmark SHA-256</dt><dd><code>{bench._manifest?.sha256 ?? '—'}</code> {bench._manifest?.verified && <span className="ms__tag ms__tag--ok">Verified</span>}</dd></div>
                <div><dt>Stage A source replay</dt><dd><code>{bench._manifest?.replay_status ?? '—'}</code> (from <code>focus_weekly_CA_BC.parquet</code>, 2020–2021 excluded)</dd></div>
                <div><dt>Sealed 2020–2021 holdout</dt><dd>Completed one-shot (<code>eval/sealed_2020_2021/sealed_manifest.json</code> · 46 eligible months · Residual AI MAE <code>0.01910</code>, −10.3% vs <code>a_H</code>)</dd></div>
              </dl>

              <div className="ms__cmds">
                {[
                  {
                    t: '1. Reproduce the 72 paired-eligible open benchmark cases (10-min audit)',
                    why: 'Regenerates every open 2022–2025 score and table shown in Overall score.',
                    cmd: 'python benchmark/run_benchmark.py --split eligible_paired_2022_2025',
                  },
                  {
                    t: '2. Reproduce Risk-Coverage Frontier & Equal-Budget 1-Block Repair',
                    why: 'Recomputes claims-issued vs. error curves and the 216-trial equal-budget archive check.',
                    cmd: 'python benchmark/run_risk_coverage.py && python benchmark/run_equal_budget_repair.py',
                  },
                  {
                    t: '3. Run leakage, pilot-dedup, and sealed-window tests',
                    why: 'Verifies fold-recomputed calibration, pilot CSV deduplication, and zero 2020–2021 leakage.',
                    cmd: 'pytest eval/test_eval_harness.py tests/test_risk_coverage_and_equal_budget.py tests/test_aggregate_pilot_results.py -v',
                  },
                ].map((item) => (
                  <div key={item.cmd} className="ms__cmd">
                    <div className="ms__headrow">
                      <div>
                        <strong>{item.t}</strong>
                        <p className="ms__note">{item.why}</p>
                      </div>
                      <button type="button" className="chip chip--quiet" onClick={() => copyCommand(item.cmd)}>{copiedCmd === item.cmd ? 'Copied' : 'Copy'}</button>
                    </div>
                    <pre><code>{item.cmd}</code></pre>
                  </div>
                ))}
              </div>

              <div className="ms__btnrow">
                <a className="chip" href={`${import.meta.env.BASE_URL}artifacts/ieee_benchmark/sensor_switch_benchmark.json`} download>Download benchmark JSON</a>
                <a className="chip chip--quiet" href={`${import.meta.env.BASE_URL}artifacts/bundle_index.json`} download>Download bundle_index.json</a>
              </div>
            </section>
          )}
        </div>
      </div>
    </Hud>
  )
}
