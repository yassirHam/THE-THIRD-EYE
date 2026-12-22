import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import rawMultiscaleData from '../content/multiscaleSpatialAudit.json'
import { prefersReducedMotion } from '../lib/random'
import './multiscaleExplorer.css'

type ScaleKey = '0km' | '25km' | '50km'
type CaseCategory =
  | 'ai_corrects_raw'
  | 'ai_introduces_error'
  | 'expansion_helps'
  | 'expansion_hurts'
  | 'all_must_abstain'

interface MethodScore {
  n: number
  issued: number
  withheld: number
  coverage: number | null
  correct: number
  false: number
  opposite_reversals: number
  unsupported_claims: number
  missed_changes: number
  accuracy: number | null
  accuracy_ci95_wilson: [number, number] | null
}

interface CityScaleEntry {
  city_id: string
  name: string
  country: string
  lat: number
  lon: number
  bbox_wsen: [number, number, number, number]
  n_fp: number
  status: string
  n_matched_months: number
  rate_mae: {
    raw_handover: number | null
    stage_a_point: number | null
    seasonal_ratio: number | null
    residual_ai: number | null
  }
  training_allowance_80pct: number | null
  direction_summary: Record<string, MethodScore> | null
}

interface AdaptiveVariant {
  own_scale_reference: MethodScore
  local_0km_reference: MethodScore
  escalated_only_own_scale: MethodScore
  escalated_only_local_0km: MethodScore
  scale_selection_counts: { '0km': number; '25km': number; '50km': number; abstain: number }
}

interface OverlapPair {
  city_a: string
  city_b: string
  name_a: string
  name_b: string
  overlap_of_smaller: number
  iou: number
}

interface CaseScaleSnap {
  n_fp: number
  r_aqua: number
  r_viirs: number
  r_stage_a: number
  r_ai: number
  baseline_aqua: number
  allowance_80: number | null
  ref_dir: number
  raw_dir: number
  stage_a_dir: number
  ai_dir: number
  allow_ai_dir: number
}

interface DiagnosticCase {
  category: CaseCategory
  city_id: string
  city_name: string
  country: string
  ym: string
  summary: string
  scales: Record<ScaleKey, CaseScaleSnap>
}

interface MultiscaleFullData {
  cohort_label: string
  matched_panel: { n_matched_cities: number; n_matched_city_months: number }
  scales: Record<ScaleKey, {
    median_n_fp: number
    mean_rate_mae: { raw_handover: number | null; stage_a_point: number | null; residual_ai: number | null }
    ungated_direction: { raw_handover: MethodScore; stage_a_point: MethodScore; residual_ai: MethodScore }
    ai_raw_consensus: MethodScore
    training_allowance_80pct_ai: MethodScore
    ai_raw_consensus_plus_allowance: MethodScore
    cities: CityScaleEntry[]
  }>
  adaptive_spatial_resolution: {
    rule_description: string
    fixed_scales_local_0km_reference: Record<'25km' | '50km', MethodScore>
    variants: {
      allowance_ai: AdaptiveVariant
      consensus_plus_allowance: AdaptiveVariant
    }
  }
  spatial_dependence: {
    overlap_by_scale: Record<ScaleKey, {
      n_overlapping_pairs: number
      n_cities_with_overlap: number
      max_overlap_of_smaller: number
      all_pairs: OverlapPair[]
      top_pairs: OverlapPair[]
    }>
    cross_cohort_overlap_50km: {
      note: string
      n_pairs: number
      pairs: { priority_city: string; extension_city: string; priority_name: string; extension_name: string; overlap_of_smaller: number }[]
      extension_cities_overlapping_priority: string[]
    }
    spatial_clusters_50km: {
      label: string
      dependence_note: string
      n_clusters: number
      clusters: string[][]
      bootstrap_50km_minus_0km: {
        n_resamples: number
        deltas: Record<string, { point_delta: number | null; ci95: [number, number] | null; ci_excludes_zero: boolean }>
      }
    }
    non_overlapping_sensitivity_50km: {
      selection_method: string
      n_cities: number
      city_ids: string[]
      scales: Record<ScaleKey, {
        n_cities: number
        n_matched_city_months: number
        mean_rate_mae: { raw_handover: number | null; residual_ai: number | null }
        methods: Record<string, MethodScore>
      }>
    }
    country_breakdown: Record<string, {
      n_cities: number
      scales: Record<ScaleKey, {
        n_matched_city_months: number
        mean_rate_mae: { raw_handover: number | null; stage_a_point: number | null; residual_ai: number | null }
        methods: Record<string, MethodScore>
      }>
    }>
  }
  diagnostic_cases: Record<CaseCategory, DiagnosticCase[]>
}

const MS = rawMultiscaleData as unknown as MultiscaleFullData

const SCALE_ORDER: ScaleKey[] = ['0km', '25km', '50km']
const SCALE_TITLES: Record<ScaleKey, string> = {
  '0km': '0 km (City Box)',
  '25km': '+25 km Expanded Footprint',
  '50km': '+50 km Expanded Footprint',
}

const CASE_TABS: { id: CaseCategory; label: string }[] = [
  { id: 'ai_corrects_raw', label: 'AI corrects Raw' },
  { id: 'ai_introduces_error', label: 'AI introduces error' },
  { id: 'expansion_helps', label: 'Expansion helps' },
  { id: 'expansion_hurts', label: 'Expansion hurts' },
  { id: 'all_must_abstain', label: 'All must abstain' },
]

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return `${(v * 100).toFixed(digits)}%`
}

function fmtSignedPp(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  const sign = v >= 0 ? '+' : '−'
  return `${sign}${(Math.abs(v) * 100).toFixed(digits)} pp`
}

function fmtNum(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return v.toFixed(digits)
}

const CMP_EPS = 1e-6

function cmpLowerPhrase(a: number | null | undefined, b: number | null | undefined): string {
  if (a === null || a === undefined || b === null || b === undefined) return 'compared with'
  if (a < b - CMP_EPS) return 'beats'
  if (a > b + CMP_EPS) return 'trails'
  return 'ties'
}

function cmpDeltaPhrase(from: number | null | undefined, to: number | null | undefined): string {
  if (from === null || from === undefined || to === null || to === undefined) return 'moves to'
  if (to < from - CMP_EPS) return 'drops to'
  if (to > from + CMP_EPS) return 'rises to'
  return 'holds at'
}

function cmpHigherVerb(from: number | null | undefined, to: number | null | undefined): string {
  if (from === null || from === undefined || to === null || to === undefined) return 'sets'
  if (to > from + CMP_EPS) return 'raises'
  if (to < from - CMP_EPS) return 'lowers'
  return 'maintains'
}

function fmtDir(v: number): string {
  if (v > 0) return '↑ Increase'
  if (v < 0) return '↓ Decrease'
  return '— Withheld / Flat'
}

function dirClass(pred: number, ref: number): string {
  if (pred === 0) return 'is-flat'
  if (pred === ref) return 'is-ok'
  return 'is-bad'
}

function bboxKmDims(bbox: [number, number, number, number]): { wKm: number; hKm: number } {
  const [w, s, e, n] = bbox
  const midLat = ((s + n) / 2) * (Math.PI / 180)
  return {
    wKm: Math.round((e - w) * 111.32 * Math.cos(midLat)),
    hKm: Math.round((n - s) * 111.32),
  }
}

export default function MultiscaleExplorer() {
  const cities0 = MS.scales['0km'].cities
  const defaultCityId = cities0.some((c) => c.city_id === 'MA-CASABLANCA')
    ? 'MA-CASABLANCA'
    : (cities0[0]?.city_id ?? '')

  // Enhancement D: 90-Second Judge Briefing stepper
  const [judgeStep, setJudgeStep] = useState<number>(0)

  // Pillar B: Interactive Spatial Explorer
  const [cityId, setCityId] = useState<string>(defaultCityId)
  const [activeScale, setActiveScale] = useState<ScaleKey>('50km')
  const [animating, setAnimating] = useState<boolean>(false)

  // Pillar C + Enhancement B: Interactive Evidence Investigation
  const [caseCat, setCaseCat] = useState<CaseCategory>('expansion_helps')
  const [caseIdx, setCaseIdx] = useState<number>(0)
  const [challengeMode, setChallengeMode] = useState<boolean>(true)
  const [guessScale, setGuessScale] = useState<'0km' | '25km' | '50km' | 'abstain'>('50km')
  const [guessDir, setGuessDir] = useState<-1 | 0 | 1>(1)
  const [revealedKey, setRevealedKey] = useState<string | null>(null)

  // Enhancement C: Decision-Cost Simulator sliders + reference mode switch
  const [costRefMode, setCostRefMode] = useState<'own_scale' | 'local_0km'>('own_scale')
  const [costRev, setCostRev] = useState<number>(5.0)
  const [costFalseAlarm, setCostFalseAlarm] = useState<number>(2.5)
  const [costMiss, setCostMiss] = useState<number>(1.0)
  const [costScopeBroad, setCostScopeBroad] = useState<number>(0.4)

  useEffect(() => {
    if (!animating) return
    const stepMs = prefersReducedMotion() ? 250 : 900
    const order: ScaleKey[] = ['0km', '25km', '50km']
    let i = 0
    setActiveScale(order[0])
    const id = window.setInterval(() => {
      i += 1
      if (i >= order.length) {
        setAnimating(false)
        window.clearInterval(id)
        return
      }
      setActiveScale(order[i])
    }, stepMs)
    return () => window.clearInterval(id)
  }, [animating])

  const cityByScale = useMemo(() => {
    const get = (sk: ScaleKey) =>
      MS.scales[sk].cities.find((c) => c.city_id === cityId) ?? MS.scales[sk].cities[0]
    return { '0km': get('0km'), '25km': get('25km'), '50km': get('50km') }
  }, [cityId])

  const activeCity = cityByScale[activeScale]
  const c0 = cityByScale['0km']
  const c25 = cityByScale['25km']
  const c50 = cityByScale['50km']

  // Project nested 0km / +25km / +50km bboxes + ALL overlapping neighbor city boxes from complete overlap graph
  const mapView = useMemo(() => {
    const [w50, s50, e50, n50] = c50.bbox_wsen
    const padLon = (e50 - w50) * 0.28
    const padLat = (n50 - s50) * 0.28
    const minLon = w50 - padLon
    const maxLon = e50 + padLon
    const minLat = s50 - padLat
    const maxLat = n50 + padLat
    const W = 380
    const H = 240
    const px = (lon: number) => 22 + ((lon - minLon) / (maxLon - minLon)) * (W - 44)
    const py = (lat: number) => 18 + ((maxLat - lat) / (maxLat - minLat)) * (H - 36)
    const rectOf = (b: [number, number, number, number]) => ({
      x: px(b[0]),
      y: py(b[3]),
      w: Math.max(2, px(b[2]) - px(b[0])),
      h: Math.max(2, py(b[3]) - py(b[1])),
    })

    const allPairs = MS.spatial_dependence.overlap_by_scale[activeScale].all_pairs
      ?? MS.spatial_dependence.overlap_by_scale[activeScale].top_pairs
    const overlappingNeighbors = allPairs
      .filter((p) => p.city_a === cityId || p.city_b === cityId)
      .map((p) => {
        const nbId = p.city_a === cityId ? p.city_b : p.city_a
        const nbObj = MS.scales[activeScale].cities.find((x) => x.city_id === nbId)
        return nbObj ? { id: nbId, name: nbObj.name, frac: p.overlap_of_smaller, rect: rectOf(nbObj.bbox_wsen) } : null
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)

    return {
      W,
      H,
      r0: rectOf(c0.bbox_wsen),
      r25: rectOf(c25.bbox_wsen),
      r50: rectOf(c50.bbox_wsen),
      center: { x: px(c0.lon), y: py(c0.lat) },
      overlappingNeighbors,
    }
  }, [c0, c25, c50, activeScale, cityId])

  const dims = bboxKmDims(activeCity.bbox_wsen)
  const expansionRatio = c0.n_fp > 0 ? (activeCity.n_fp / c0.n_fp).toFixed(2) : '1.00'
  const extraCells = activeCity.n_fp - c0.n_fp

  const casesInCat = MS.diagnostic_cases[caseCat] ?? []
  const activeCase = casesInCat[Math.min(caseIdx, Math.max(0, casesInCat.length - 1))] ?? null
  const activeCaseKey = activeCase ? `${activeCase.category}:${activeCase.city_id}:${activeCase.ym}` : ''
  const isRevealed = !challengeMode || revealedKey === activeCaseKey

  const adAllow = MS.adaptive_spatial_resolution.variants.allowance_ai
  const adCons = MS.adaptive_spatial_resolution.variants.consensus_plus_allowance
  const sd = MS.spatial_dependence
  const noOv = sd.non_overlapping_sensitivity_50km

  // Dynamic coverage gain vs fixed 0 km (no hardcoded percentage points)
  const fixed0Allow = MS.scales['0km'].training_allowance_80pct_ai
  const fixed0Cons = MS.scales['0km'].ai_raw_consensus_plus_allowance
  const covDeltaAllow =
    adAllow.own_scale_reference.coverage !== null && fixed0Allow.coverage !== null
      ? adAllow.own_scale_reference.coverage - fixed0Allow.coverage
      : null
  const covDeltaCons =
    adCons.own_scale_reference.coverage !== null && fixed0Cons.coverage !== null
      ? adCons.own_scale_reference.coverage - fixed0Cons.coverage
      : null

  // Enhancement C: Live Decision-Cost Simulator across all 5 strategies (Selected footprint vs Original city)
  const costRows = useMemo(() => {
    const calc = (
      name: string,
      sc: MethodScore,
      broadCount: number
    ) => {
      const total =
        sc.opposite_reversals * costRev +
        sc.unsupported_claims * costFalseAlarm +
        sc.missed_changes * costMiss +
        broadCount * costScopeBroad
      const per100 = sc.n > 0 ? (total / sc.n) * 100 : 0
      return { name, sc, broadCount, per100 }
    }
    const s0 = MS.scales['0km'].training_allowance_80pct_ai
    const s25 =
      costRefMode === 'own_scale'
        ? MS.scales['25km'].training_allowance_80pct_ai
        : MS.adaptive_spatial_resolution.fixed_scales_local_0km_reference['25km']
    const s50 =
      costRefMode === 'own_scale'
        ? MS.scales['50km'].training_allowance_80pct_ai
        : MS.adaptive_spatial_resolution.fixed_scales_local_0km_reference['50km']
    const adAllowSc =
      costRefMode === 'own_scale' ? adAllow.own_scale_reference : adAllow.local_0km_reference
    const adConsSc =
      costRefMode === 'own_scale' ? adCons.own_scale_reference : adCons.local_0km_reference

    const rows = [
      calc('Fixed 0 km (80% Allowance AI)', s0, 0),
      calc('Fixed +25 km (80% Allowance AI)', s25, s25.issued),
      calc('Fixed +50 km (80% Allowance AI)', s50, s50.issued),
      calc(
        'Adaptive Scale (80% Allowance AI)',
        adAllowSc,
        adAllow.scale_selection_counts['25km'] + adAllow.scale_selection_counts['50km']
      ),
      calc(
        'Adaptive Scale (Consensus + Allowance)',
        adConsSc,
        adCons.scale_selection_counts['25km'] + adCons.scale_selection_counts['50km']
      ),
    ]
    return rows.sort((a, b) => a.per100 - b.per100)
  }, [costRefMode, costRev, costFalseAlarm, costMiss, costScopeBroad, adAllow, adCons])

  // Enhancement D: 90-Second Judge Briefing steps (100% dynamic wording + numbers)
  const judgeSteps = useMemo(() => {
    const raw0Mae = MS.scales['0km'].mean_rate_mae.raw_handover
    const ai0Mae = MS.scales['0km'].mean_rate_mae.residual_ai
    const raw50Mae = MS.scales['50km'].mean_rate_mae.raw_handover
    const ai50Mae = MS.scales['50km'].mean_rate_mae.residual_ai
    const ungated0Acc = MS.scales['0km'].ungated_direction.residual_ai.accuracy
    const allow0Acc = fixed0Allow.accuracy
    const allow50Acc = MS.scales['50km'].training_allowance_80pct_ai.accuracy
    const escOwn = adCons.escalated_only_own_scale
    const escLoc = adCons.escalated_only_local_0km
    return [
      {
        title: '1. Satellite Transition Trap',
        body: 'NASA is transitioning wildfire monitoring from MODIS Aqua to VIIRS. Comparing raw VIIRS against historical Aqua baselines produces spurious trend jumps and false reversals even when real fire activity did not change.',
      },
      {
        title: '2. Why Small City Boxes Are Hard',
        body: `At 0 km city scale (median ${MS.scales['0km'].median_n_fp.toLocaleString('en-US')} 1 km cells across ${MS.matched_panel.n_matched_cities} evaluated cities), fire detections are sparse: ungated Residual AI achieves ${fmtPct(ungated0Acc)} accuracy and Raw VIIRS MAE (${fmtNum(raw0Mae)}) ${cmpLowerPhrase(raw0Mae, ai0Mae)} Residual AI (${fmtNum(ai0Mae)}).`,
      },
      {
        title: '3. Uncertainty Filtering Trade-Off',
        body: `Applying a training-only 80% Aqua–VIIRS discrepancy allowance ${cmpHigherVerb(ungated0Acc, allow0Acc)} 0 km accuracy to ${fmtPct(allow0Acc)} (${fixed0Allow.opposite_reversals} opposite reversals in ${fixed0Allow.n} city-months), with coverage at ${fmtPct(fixed0Allow.coverage)} because many small-box months lack sufficient signal.`,
      },
      {
        title: '4. Expanded Footprints & Adaptive Escalation',
        body: `At +50 km (median ${MS.scales['50km'].median_n_fp.toLocaleString('en-US')} cells), Residual AI MAE ${cmpDeltaPhrase(ai0Mae, ai50Mae)} ${fmtNum(ai50Mae)} (${cmpLowerPhrase(ai50Mae, raw50Mae)} Raw ${fmtNum(raw50Mae)}) and 80%-allowance accuracy ${cmpDeltaPhrase(allow0Acc, allow50Acc)} ${fmtPct(allow50Acc)}. Target-free adaptive escalation (0 → 25 → 50 km → Abstain) shifts coverage by ${fmtSignedPp(covDeltaAllow)} to ${fmtPct(adAllow.own_scale_reference.coverage)} at ${fmtPct(adAllow.own_scale_reference.accuracy)} own-scale accuracy.`,
      },
      {
        title: '5. Attribution Boundary (Why Scale Must Be Disclosed)',
        body: `Across the ${escOwn.issued} additional wider-area calls under Adaptive Consensus + Allowance, ${escOwn.correct}/${escOwn.issued} (${fmtPct(escOwn.accuracy)}) matched the wider geographical area, whereas ${escLoc.correct}/${escLoc.issued} (${fmtPct(escLoc.accuracy)}) agreed with the original 0 km city interior (overall local-0 km accuracy: ${fmtPct(adCons.local_0km_reference.accuracy)} vs ${fmtPct(adCons.own_scale_reference.accuracy)} own-scale). Broader footprints recover genuine regional evidence—never a silent substitute for city-interior claims.`,
      },
    ]
  }, [adAllow, adCons, covDeltaAllow, fixed0Allow])

  // Check if active case triggers Enhancement A (Geographical Relevance Warning)
  const caseHasBroaderEscalation = Boolean(
    activeCase &&
      activeCase.scales['0km'].allow_ai_dir === 0 &&
      (activeCase.scales['25km'].allow_ai_dir !== 0 || activeCase.scales['50km'].allow_ai_dir !== 0)
  )
  const escalatedCaseScale: ScaleKey | null =
    activeCase && activeCase.scales['25km'].allow_ai_dir !== 0
      ? '25km'
      : activeCase && activeCase.scales['50km'].allow_ai_dir !== 0
        ? '50km'
        : null

  return (
    <div className="msexp">
      {/* ENHANCEMENT D: 90-SECOND JUDGE SCIENTIFIC SUMMARY */}
      <div className="msexp__block msexp__judge">
        <div className="msexp__head">
          <div>
            <span className="rlab__badge">90-Second Judge Briefing</span>
            <h4>Core Scientific Story in 5 Steps ({MS.cohort_label})</h4>
          </div>
          <div className="rlab__pills" role="tablist" aria-label="90-second scientific summary steps">
            {judgeSteps.map((st, idx) => (
              <button
                key={st.title}
                type="button"
                role="tab"
                className={`rlab__pill ${judgeStep === idx ? 'is-active' : ''}`}
                aria-selected={judgeStep === idx}
                onClick={() => setJudgeStep(idx)}
              >
                Step {idx + 1}
              </button>
            ))}
          </div>
        </div>
        <div className="msexp__judgecard" role="tabpanel" aria-live="polite">
          <strong>{judgeSteps[judgeStep].title}</strong>
          <p>{judgeSteps[judgeStep].body}</p>
        </div>
      </div>

      {/* PILLAR B + ENHANCEMENT A: INTERACTIVE SPATIAL FOOTPRINT EXPLORER */}
      <div className="msexp__block">
        <div className="msexp__head">
          <div>
            <span className="rlab__badge">Interactive Spatial Explorer</span>
            <h4>Compare Nested Footprints &amp; Satellite Agreement ({MS.cohort_label})</h4>
            <p className="rlab__sub">
              Pick any evaluated city to inspect how expanding its study footprint from 0 km to +25 km and +50 km changes territory, neighbor overlap (complete overlap graph), MAE, and directional reliability.
            </p>
          </div>
          <div className="msexp__toolbar">
            <label className="msexp__selectlabel">
              <span>City</span>
              <select
                className="msexp__select"
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
                aria-label="Select city for spatial footprint comparison"
              >
                {cities0.map((c) => (
                  <option key={c.city_id} value={c.city_id}>
                    {c.name} ({c.country})
                  </option>
                ))}
              </select>
            </label>
            <div className="rlab__pills" role="group" aria-label="Active spatial footprint scale">
              {SCALE_ORDER.map((sk) => (
                <button
                  key={sk}
                  type="button"
                  className={`rlab__pill ${activeScale === sk ? 'is-active' : ''}`}
                  aria-pressed={activeScale === sk}
                  onClick={() => {
                    setAnimating(false)
                    setActiveScale(sk)
                  }}
                >
                  {sk === '0km' ? '0 km' : `+${sk}`}
                </button>
              ))}
              <button
                type="button"
                className="rlab__pill msexp__play"
                onClick={() => setAnimating(true)}
                disabled={animating}
              >
                {animating ? 'Playing…' : '▶ Animate 0→50 km'}
              </button>
            </div>
          </div>
        </div>

        {/* ENHANCEMENT A: GEOGRAPHICAL RELEVANCE WARNING WHEN VIEWING EXPANDED SCALE */}
        {activeScale !== '0km' && (
          <div className="msexp__geowarn" role="note" aria-label="Geographical relevance warning">
            <strong>Broader-area scope active ({SCALE_TITLES[activeScale]})</strong>
            <p>
              This footprint includes the original {c0.name.split(',')[0]} box ({c0.n_fp.toLocaleString('en-US')} cells) plus{' '}
              {extraCells.toLocaleString('en-US')} surrounding 1 km cells ({expansionRatio}× area). Any directional trend supported at +{activeScale} applies to the broader +{activeScale} area and{' '}
              <strong>cannot be attributed specifically to the 0 km city interior</strong> (cohort-wide adaptive local-0 km agreement is {fmtPct(adAllow.local_0km_reference.accuracy)} vs {fmtPct(adAllow.own_scale_reference.accuracy)} own-scale).
            </p>
          </div>
        )}

        <div className="msexp__grid">
          <div className="msexp__mapcard">
            <div className="msexp__mapmeta">
              <strong>{activeCity.name}</strong> · {SCALE_TITLES[activeScale]} ({dims.wKm} × {dims.hKm} km · {activeCity.n_fp.toLocaleString('en-US')} 1 km cells)
            </div>
            <svg
              className="msexp__svg"
              viewBox={`0 0 ${mapView.W} ${mapView.H}`}
              role="img"
              aria-label={`Nested 0 km, +25 km, and +50 km bounding boxes for ${activeCity.name}`}
            >
              <rect
                x={mapView.r50.x}
                y={mapView.r50.y}
                width={mapView.r50.w}
                height={mapView.r50.h}
                className={`msexp__box msexp__box--50 ${activeScale === '50km' ? 'is-focus' : ''}`}
              />
              <rect
                x={mapView.r25.x}
                y={mapView.r25.y}
                width={mapView.r25.w}
                height={mapView.r25.h}
                className={`msexp__box msexp__box--25 ${activeScale === '25km' ? 'is-focus' : ''}`}
              />
              {mapView.overlappingNeighbors.map((nb) => (
                <g key={nb.id}>
                  <rect
                    x={nb.rect.x}
                    y={nb.rect.y}
                    width={nb.rect.w}
                    height={nb.rect.h}
                    className="msexp__neighbor"
                  >
                    <title>{`Overlaps ${nb.name} (${(nb.frac * 100).toFixed(1)}% of smaller box at ${activeScale})`}</title>
                  </rect>
                </g>
              ))}
              <rect
                x={mapView.r0.x}
                y={mapView.r0.y}
                width={mapView.r0.w}
                height={mapView.r0.h}
                className={`msexp__box msexp__box--0 ${activeScale === '0km' ? 'is-focus' : ''}`}
              />
              <circle cx={mapView.center.x} cy={mapView.center.y} r="3.5" fill="#fff" />
              <text x={mapView.r0.x + 4} y={mapView.r0.y + 11} fill="#e5a43b" fontSize="9" fontWeight="600">0 km</text>
              <text x={mapView.r25.x + 4} y={mapView.r25.y + 11} fill="#8ed8ff" fontSize="9">+25 km</text>
              <text x={mapView.r50.x + 4} y={mapView.r50.y + 11} fill="#6be09a" fontSize="9">+50 km</text>
            </svg>
            <p className="msexp__territory">
              {activeScale === '0km'
                ? `Original urban/peri-urban bounding box (${c0.n_fp.toLocaleString('en-US')} 1 km cells).`
                : `Includes the original 0 km city box plus ${extraCells.toLocaleString('en-US')} additional surrounding 1 km cells (${expansionRatio}× footprint) covering adjacent wildland, agricultural, or coastal-inland buffer territory.`}
              {mapView.overlappingNeighbors.length > 0
                ? ` Overlaps ${mapView.overlappingNeighbors.length} neighboring study box${mapView.overlappingNeighbors.length > 1 ? 'es' : ''} at ${activeScale} (${mapView.overlappingNeighbors.map((n) => `${n.name.split(',')[0]} ${(n.frac * 100).toFixed(0)}%`).join(', ')}).`
                : ` Zero bounding-box overlap with other evaluated cities at ${activeScale}.`}
            </p>
          </div>

          <div className="msexp__stats">
            <div className="msexp__kpis">
              <div>
                <span>Raw VIIRS MAE</span>
                <strong>{fmtNum(activeCity.rate_mae.raw_handover)}</strong>
                <small>0 km: {fmtNum(c0.rate_mae.raw_handover)}</small>
              </div>
              <div>
                <span>Stage A MAE</span>
                <strong>{fmtNum(activeCity.rate_mae.stage_a_point)}</strong>
                <small>0 km: {fmtNum(c0.rate_mae.stage_a_point)}</small>
              </div>
              <div>
                <span>Residual AI MAE</span>
                <strong>{fmtNum(activeCity.rate_mae.residual_ai)}</strong>
                <small>0 km: {fmtNum(c0.rate_mae.residual_ai)}</small>
              </div>
              <div>
                <span>80% Training Allowance</span>
                <strong>{fmtNum(activeCity.training_allowance_80pct, 4)}</strong>
                <small>2016–18 Aqua–VIIRS gap</small>
              </div>
            </div>

            {activeCity.direction_summary && (
              <div className="rlab__tablewrap" tabIndex={0} role="region" aria-label={`Per-method metrics for ${activeCity.name} at ${activeScale}`}>
                <table className="rlab__table rlab__mstable">
                  <thead>
                    <tr>
                      <th scope="col">Method ({activeScale})</th>
                      <th scope="col">Acc</th>
                      <th scope="col">Cov</th>
                      <th scope="col">Correct / False</th>
                      <th scope="col">Withheld</th>
                    </tr>
                  </thead>
                  <tbody>
                    {([
                      ['Raw VIIRS', 'raw_handover'],
                      ['Residual AI', 'residual_ai'],
                      ['AI + Raw Consensus', 'ai_raw_consensus'],
                      ['80% Allowance AI', 'training_allowance_80pct_ai'],
                      ['Consensus + Allow', 'ai_raw_consensus_plus_allowance'],
                    ] as const).map(([label, key]) => {
                      const m = activeCity.direction_summary?.[key]
                      if (!m) return null
                      return (
                        <tr key={key}>
                          <th scope="row">{label}</th>
                          <td className="rlab__num">{fmtPct(m.accuracy)}</td>
                          <td className="rlab__num">{fmtPct(m.coverage)}</td>
                          <td className="rlab__num">{m.correct} / {m.false}</td>
                          <td className="rlab__num">{m.withheld}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* PILLAR A: ADAPTIVE SPATIAL RESOLUTION */}
      <div className="msexp__block">
        <div className="msexp__head">
          <div>
            <span className="rlab__badge">Pillar A · Adaptive Spatial Resolution</span>
            <h4>Target-Free Hierarchical Scale Escalation (0 km → +25 km → +50 km → Abstain)</h4>
            <p className="rlab__sub">{MS.adaptive_spatial_resolution.rule_description}</p>
          </div>
        </div>
        <div className="rlab__tablewrap" tabIndex={0} role="region" aria-label="Adaptive spatial resolution versus fixed-scale baselines">
          <table className="rlab__table rlab__mstable">
            <thead>
              <tr>
                <th scope="col">Strategy ({MS.matched_panel.n_matched_city_months} matched city-months)</th>
                <th scope="col">Own-Scale Acc</th>
                <th scope="col">Local 0 km Acc</th>
                <th scope="col">Coverage (Issued / N)</th>
                <th scope="col">False (Rev)</th>
                <th scope="col">Scale Split (0 / 25 / 50 / Abstain)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Fixed 0 km (80% Allowance AI)</th>
                <td className="rlab__num">{fmtPct(fixed0Allow.accuracy)}</td>
                <td className="rlab__num">{fmtPct(fixed0Allow.accuracy)}</td>
                <td className="rlab__num">{fmtPct(fixed0Allow.coverage)} ({fixed0Allow.issued}/{fixed0Allow.n})</td>
                <td className="rlab__num">{fixed0Allow.false} ({fixed0Allow.opposite_reversals})</td>
                <td className="rlab__num">{fixed0Allow.issued} / 0 / 0 / {fixed0Allow.withheld}</td>
              </tr>
              <tr>
                <th scope="row">Fixed +50 km (80% Allowance AI)</th>
                <td className="rlab__num">{fmtPct(MS.scales['50km'].training_allowance_80pct_ai.accuracy)}</td>
                <td className="rlab__num">— (wider scope)</td>
                <td className="rlab__num">{fmtPct(MS.scales['50km'].training_allowance_80pct_ai.coverage)} ({MS.scales['50km'].training_allowance_80pct_ai.issued}/{MS.scales['50km'].training_allowance_80pct_ai.n})</td>
                <td className="rlab__num">{MS.scales['50km'].training_allowance_80pct_ai.false} ({MS.scales['50km'].training_allowance_80pct_ai.opposite_reversals})</td>
                <td className="rlab__num">0 / 0 / {MS.scales['50km'].training_allowance_80pct_ai.issued} / {MS.scales['50km'].training_allowance_80pct_ai.withheld}</td>
              </tr>
              <tr className="msexp__highlight">
                <th scope="row">Adaptive Scale (80% Allowance AI)</th>
                <td className="rlab__num"><strong>{fmtPct(adAllow.own_scale_reference.accuracy)}</strong></td>
                <td className="rlab__num">{fmtPct(adAllow.local_0km_reference.accuracy)}</td>
                <td className="rlab__num"><strong>{fmtPct(adAllow.own_scale_reference.coverage)}</strong> ({adAllow.own_scale_reference.issued}/{adAllow.own_scale_reference.n})</td>
                <td className="rlab__num">{adAllow.own_scale_reference.false} ({adAllow.own_scale_reference.opposite_reversals})</td>
                <td className="rlab__num">{adAllow.scale_selection_counts['0km']} / {adAllow.scale_selection_counts['25km']} / {adAllow.scale_selection_counts['50km']} / {adAllow.scale_selection_counts.abstain}</td>
              </tr>
              <tr className="msexp__highlight">
                <th scope="row">Adaptive Scale (Consensus + Allowance)</th>
                <td className="rlab__num"><strong>{fmtPct(adCons.own_scale_reference.accuracy)}</strong></td>
                <td className="rlab__num">{fmtPct(adCons.local_0km_reference.accuracy)}</td>
                <td className="rlab__num"><strong>{fmtPct(adCons.own_scale_reference.coverage)}</strong> ({adCons.own_scale_reference.issued}/{adCons.own_scale_reference.n})</td>
                <td className="rlab__num">{adCons.own_scale_reference.false} ({adCons.own_scale_reference.opposite_reversals})</td>
                <td className="rlab__num">{adCons.scale_selection_counts['0km']} / {adCons.scale_selection_counts['25km']} / {adCons.scale_selection_counts['50km']} / {adCons.scale_selection_counts.abstain}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="rlab__scalenote">
          <strong>Cohort-computed finding ({MS.cohort_label}):</strong> Target-free adaptive escalation shifts coverage by {fmtSignedPp(covDeltaAllow)} (Allowance AI) and {fmtSignedPp(covDeltaCons)} (Consensus + Allowance) relative to fixed 0 km, achieving {fmtPct(adAllow.own_scale_reference.accuracy)}–{fmtPct(adCons.own_scale_reference.accuracy)} own-scale accuracy vs {fmtPct(adAllow.local_0km_reference.accuracy)}–{fmtPct(adCons.local_0km_reference.accuracy)} against the original 0 km city interior. Specifically, across the{' '}
          <strong>{adCons.escalated_only_own_scale.issued} additional wider-area calls</strong> under Adaptive Consensus + Allowance,{' '}
          <strong>{adCons.escalated_only_own_scale.correct}/{adCons.escalated_only_own_scale.issued} ({fmtPct(adCons.escalated_only_own_scale.accuracy)})</strong> matched the wider geographical area while{' '}
          <strong>{adCons.escalated_only_local_0km.correct}/{adCons.escalated_only_local_0km.issued} ({fmtPct(adCons.escalated_only_local_0km.accuracy)})</strong> agreed with the original city — demonstrating why broader-area answers must always disclose their footprint.
        </p>
      </div>

      {/* ENHANCEMENT C: MULTISCALE DECISION-COST SIMULATOR */}
      <div className="msexp__block">
        <div className="msexp__head">
          <div>
            <span className="rlab__badge">Decision-Cost Simulator</span>
            <h4>When Does Adaptive Resolution Win Under Your Operational Risk Profile?</h4>
            <p className="rlab__sub">
              Toggle between evaluating answers against their selected broader footprint versus against the original 0 km city, and adjust relative penalties.
            </p>
          </div>
          <div className="rlab__pills" role="group" aria-label="Decision-cost evaluation reference">
            <button
              type="button"
              className={`rlab__pill ${costRefMode === 'own_scale' ? 'is-active' : ''}`}
              aria-pressed={costRefMode === 'own_scale'}
              onClick={() => setCostRefMode('own_scale')}
            >
              Selected footprint
            </button>
            <button
              type="button"
              className={`rlab__pill ${costRefMode === 'local_0km' ? 'is-active' : ''}`}
              aria-pressed={costRefMode === 'local_0km'}
              onClick={() => setCostRefMode('local_0km')}
            >
              Original city (0 km)
            </button>
          </div>
        </div>
        <div className="msexp__costsliders">
          <label>
            <span>Opposite reversal cost: <b>{costRev.toFixed(1)}</b></span>
            <input type="range" min={1} max={15} step={0.5} value={costRev} onChange={(e) => setCostRev(Number(e.target.value))} />
          </label>
          <label>
            <span>False alarm cost: <b>{costFalseAlarm.toFixed(1)}</b></span>
            <input type="range" min={0.5} max={10} step={0.5} value={costFalseAlarm} onChange={(e) => setCostFalseAlarm(Number(e.target.value))} />
          </label>
          <label>
            <span>Missed change cost: <b>{costMiss.toFixed(1)}</b></span>
            <input type="range" min={0.5} max={5} step={0.25} value={costMiss} onChange={(e) => setCostMiss(Number(e.target.value))} />
          </label>
          <label>
            <span>Broader-scale penalty: <b>{costScopeBroad.toFixed(2)}</b></span>
            <input type="range" min={0} max={3} step={0.1} value={costScopeBroad} onChange={(e) => setCostScopeBroad(Number(e.target.value))} />
          </label>
        </div>
        <div className="rlab__tablewrap" tabIndex={0} role="region" aria-label="Decision-cost ranking across spatial strategies">
          <table className="rlab__table rlab__mstable">
            <thead>
              <tr>
                <th scope="col">Rank &amp; Strategy</th>
                <th scope="col">Cost / 100 Months ↓</th>
                <th scope="col">Rev</th>
                <th scope="col">False Alarms</th>
                <th scope="col">Missed</th>
                <th scope="col">Broader-Scale Calls</th>
              </tr>
            </thead>
            <tbody>
              {costRows.map((row, i) => (
                <tr key={row.name} className={i === 0 ? 'msexp__highlight' : undefined}>
                  <th scope="row">#{i + 1} · {row.name}</th>
                  <td className="rlab__num"><strong>{row.per100.toFixed(1)}</strong></td>
                  <td className="rlab__num">{row.sc.opposite_reversals}</td>
                  <td className="rlab__num">{row.sc.unsupported_claims}</td>
                  <td className="rlab__num">{row.sc.missed_changes}</td>
                  <td className="rlab__num">{row.broadCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* PILLAR D: SPATIAL DEPENDENCE & OVERLAP SENSITIVITY */}
      <div className="msexp__block">
        <div className="msexp__head">
          <div>
            <span className="rlab__badge">Pillar D · Spatial Dependence &amp; Overlap Sensitivity</span>
            <h4>Geometric Overlap Clusters, Cross-Cohort Overlap &amp; Mutually Non-Overlapping Subset</h4>
            <p className="rlab__sub">
              At +50 km, {sd.overlap_by_scale['50km'].n_cities_with_overlap} of {MS.matched_panel.n_matched_cities} cities intersect at least one neighboring box ({sd.overlap_by_scale['50km'].n_overlapping_pairs} pairs, max {(sd.overlap_by_scale['50km'].max_overlap_of_smaller * 100).toFixed(1)}% of smaller box), forming {sd.spatial_clusters_50km.n_clusters} connected geometric-overlap clusters. {sd.spatial_clusters_50km.dependence_note}
            </p>
          </div>
        </div>
        <div className="msexp__depgrid">
          <div className="msexp__depcard">
            <h5>Mutually Non-Overlapping Subset ({noOv.n_cities} cities at +50 km)</h5>
            <p className="msexp__depsub">
              {noOv.selection_method} ({noOv.scales['50km'].n_matched_city_months} matched city-months).
            </p>
            <ul className="msexp__deplist">
              {SCALE_ORDER.map((sk) => {
                const sc = noOv.scales[sk]
                const al = sc.methods.training_allowance_80pct_ai
                return (
                  <li key={sk}>
                    <strong>{sk === '0km' ? '0 km' : `+${sk}`}</strong>: AI MAE {fmtNum(sc.mean_rate_mae.residual_ai)} (Raw {fmtNum(sc.mean_rate_mae.raw_handover)}) · 80% Allow AI <b>{fmtPct(al.accuracy)}</b> ({al.correct}/{al.issued}, {al.opposite_reversals} rev)
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="msexp__depcard">
            <h5>Country-Specific Scaling &amp; Cross-Cohort Disclosure</h5>
            <ul className="msexp__deplist">
              {Object.entries(sd.country_breakdown).map(([country, cblk]) => {
                const s0 = cblk.scales['0km']
                const s50 = cblk.scales['50km']
                return (
                  <li key={country}>
                    <strong>{country} ({cblk.n_cities} cities)</strong>: AI MAE {fmtNum(s0.mean_rate_mae.residual_ai)} → <b>{fmtNum(s50.mean_rate_mae.residual_ai)}</b> (Raw {fmtNum(s50.mean_rate_mae.raw_handover)}) · 80% Allow AI {fmtPct(s0.methods.training_allowance_80pct_ai.accuracy)} → <b>{fmtPct(s50.methods.training_allowance_80pct_ai.accuracy)}</b>
                  </li>
                )
              })}
            </ul>
            {sd.cross_cohort_overlap_50km && (
              <p className="msexp__depsub">
                <strong>Cross-cohort +50 km overlap:</strong> {sd.cross_cohort_overlap_50km.note}{' '}
                {sd.cross_cohort_overlap_50km.pairs.length > 0 &&
                  `Detected ${sd.cross_cohort_overlap_50km.n_pairs} pair(s): ${sd.cross_cohort_overlap_50km.pairs
                    .map((p) => `${p.priority_name.split(',')[0]} ↔ ${p.extension_name.split(',')[0]} (${(p.overlap_of_smaller * 100).toFixed(0)}%)`)
                    .join(', ')}.`}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* PILLAR C + ENHANCEMENT B: INTERACTIVE CASE FAILURE & SUCCESS INVESTIGATION */}
      <div className="msexp__block">
        <div className="msexp__head">
          <div>
            <span className="rlab__badge">Pillar C · Interactive Evidence Investigation</span>
            <h4>Investigate Verified Cases — Choose Scale, Predict &amp; Reveal</h4>
            <p className="rlab__sub">
              Inspect pre-target sensor evidence, pick a geographical scale and direction, then reveal the Aqua satellite reference across 0 km, +25 km, and +50 km.{' '}
              <Link to="/mission?view=results&mode=expert#counterfactual-sim" className="msexp__link">
                Open 3D Orbital Game →
              </Link>
            </p>
          </div>
          <div className="rlab__pills" role="group" aria-label="Investigation mode">
            <button
              type="button"
              className={`rlab__pill ${challengeMode ? 'is-active' : ''}`}
              aria-pressed={challengeMode}
              onClick={() => {
                setChallengeMode(true)
                setRevealedKey(null)
              }}
            >
              Detective Challenge
            </button>
            <button
              type="button"
              className={`rlab__pill ${!challengeMode ? 'is-active' : ''}`}
              aria-pressed={!challengeMode}
              onClick={() => setChallengeMode(false)}
            >
              Show All Evidence
            </button>
          </div>
        </div>

        <div className="rlab__pills" role="group" aria-label="Diagnostic case category">
          {CASE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`rlab__pill ${caseCat === t.id ? 'is-active' : ''}`}
              aria-pressed={caseCat === t.id}
              onClick={() => {
                setCaseCat(t.id)
                setCaseIdx(0)
                setRevealedKey(null)
              }}
            >
              {t.label} ({(MS.diagnostic_cases[t.id] ?? []).length})
            </button>
          ))}
        </div>

        {casesInCat.length > 0 && activeCase && (
          <div className="msexp__casewrap">
            <div className="rlab__pills" role="group" aria-label="Select verified case">
              {casesInCat.map((cs, i) => (
                <button
                  key={`${cs.city_id}-${cs.ym}`}
                  type="button"
                  className={`rlab__pill ${i === caseIdx ? 'is-active' : ''}`}
                  aria-pressed={i === caseIdx}
                  onClick={() => {
                    setCaseIdx(i)
                    setRevealedKey(null)
                  }}
                >
                  {cs.city_name.split(',')[0]} · {cs.ym}
                </button>
              ))}
            </div>

            {!isRevealed ? (
              <div className="msexp__challenge">
                <p className="msexp__challengesub">
                  <strong>Case Dossier — {activeCase.city_name} ({activeCase.ym}):</strong> Aqua reference is hidden. Inspect VIIRS, Residual AI, and 80%-allowance signals across scales below, then lock your call:
                </p>
                <div className="msexp__casegrid">
                  {SCALE_ORDER.map((sk) => {
                    const snap = activeCase.scales[sk]
                    return (
                      <article key={sk} className="msexp__casecard">
                        <span className="msexp__casescale">{SCALE_TITLES[sk]} · {snap.n_fp.toLocaleString('en-US')} cells</span>
                        <dl className="msexp__casedl">
                          <div><dt>2016–18 Baseline</dt><dd>{fmtNum(snap.baseline_aqua, 4)}</dd></div>
                          <div><dt>Raw VIIRS</dt><dd>{fmtNum(snap.r_viirs, 4)} · {fmtDir(snap.raw_dir)}</dd></div>
                          <div><dt>Residual AI</dt><dd>{fmtNum(snap.r_ai, 4)} · {fmtDir(snap.ai_dir)}</dd></div>
                          <div><dt>80% Allowance AI</dt><dd>{fmtDir(snap.allow_ai_dir)}</dd></div>
                        </dl>
                      </article>
                    )
                  })}
                </div>
                <div className="msexp__guessbar">
                  <label className="msexp__selectlabel">
                    <span>Your scale</span>
                    <select className="msexp__select" value={guessScale} onChange={(e) => setGuessScale(e.target.value as '0km' | '25km' | '50km' | 'abstain')}>
                      <option value="0km">0 km (City)</option>
                      <option value="25km">+25 km Expanded</option>
                      <option value="50km">+50 km Expanded</option>
                      <option value="abstain">Abstain (Insufficient evidence)</option>
                    </select>
                  </label>
                  {guessScale !== 'abstain' && (
                    <label className="msexp__selectlabel">
                      <span>Your verdict</span>
                      <select className="msexp__select" value={guessDir} onChange={(e) => setGuessDir(Number(e.target.value) as -1 | 0 | 1)}>
                        <option value={1}>↑ Increase</option>
                        <option value={-1}>↓ Decrease</option>
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    className="rlab__pill is-active"
                    onClick={() => setRevealedKey(activeCaseKey)}
                  >
                    Reveal Aqua Reference
                  </button>
                </div>
              </div>
            ) : (
              <>
                {challengeMode && revealedKey === activeCaseKey && (
                  <div className="msexp__verdict" aria-live="polite">
                    {(() => {
                      if (guessScale === 'abstain') {
                        const bothFlat = activeCase.scales['0km'].ref_dir === 0 && activeCase.scales['50km'].ref_dir === 0
                        return bothFlat
                          ? 'Your call: Abstain — Matches Aqua (within ±0.01 margin at both 0 km and +50 km).'
                          : `Your call: Abstain — Conservative choice (Aqua 0 km: ${fmtDir(activeCase.scales['0km'].ref_dir)}, +50 km: ${fmtDir(activeCase.scales['50km'].ref_dir)}).`
                      }
                      const targetRef = activeCase.scales[guessScale].ref_dir
                      const matched = guessDir === targetRef
                      return matched
                        ? `Your call: ${fmtDir(guessDir)} at ${guessScale} — Matched Aqua own-scale reference.`
                        : `Your call: ${fmtDir(guessDir)} at ${guessScale} — Did not match Aqua (${fmtDir(targetRef)} at ${guessScale}).`
                    })()}
                  </div>
                )}

                {caseHasBroaderEscalation && escalatedCaseScale && (
                  <div className="msexp__geowarn" role="note">
                    <strong>Broader-area evidence available (+{escalatedCaseScale})</strong>
                    <p>
                      Local 0 km evidence is insufficient (80% allowance withheld). The expanded +{escalatedCaseScale} footprint supports{' '}
                      {fmtDir(activeCase.scales[escalatedCaseScale].allow_ai_dir)}. This conclusion cannot be attributed specifically to the 0 km city interior.
                    </p>
                  </div>
                )}

                <div className="msexp__casesummary" aria-live="polite">
                  <strong>{activeCase.city_name} ({activeCase.ym}):</strong> {activeCase.summary}
                </div>

                <div className="msexp__casegrid">
                  {SCALE_ORDER.map((sk) => {
                    const snap = activeCase.scales[sk]
                    return (
                      <article key={sk} className="msexp__casecard">
                        <span className="msexp__casescale">{SCALE_TITLES[sk]} · {snap.n_fp.toLocaleString('en-US')} cells</span>
                        <dl className="msexp__casedl">
                          <div>
                            <dt>Aqua Reference</dt>
                            <dd>{fmtNum(snap.r_aqua, 4)} · <b>{fmtDir(snap.ref_dir)}</b></dd>
                          </div>
                          <div>
                            <dt>Raw VIIRS</dt>
                            <dd className={dirClass(snap.raw_dir, snap.ref_dir)}>{fmtNum(snap.r_viirs, 4)} · {fmtDir(snap.raw_dir)}</dd>
                          </div>
                          <div>
                            <dt>Residual AI (ungated)</dt>
                            <dd className={dirClass(snap.ai_dir, snap.ref_dir)}>{fmtNum(snap.r_ai, 4)} · {fmtDir(snap.ai_dir)}</dd>
                          </div>
                          <div>
                            <dt>80% Allowance AI</dt>
                            <dd className={dirClass(snap.allow_ai_dir, snap.ref_dir)}>{fmtDir(snap.allow_ai_dir)}</dd>
                          </div>
                        </dl>
                      </article>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
