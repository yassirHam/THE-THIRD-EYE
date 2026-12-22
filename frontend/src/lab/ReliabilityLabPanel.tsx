import { useEffect, useMemo, useState } from 'react'
import rawLabData from '../content/cityReliabilityLab.json'
import rawMultiscaleData from '../content/multiscaleSpatialAudit.json'
import { prefersReducedMotion } from '../lib/random'
import MultiscaleExplorer from './MultiscaleExplorer'
import './reliabilityLab.css'

interface BenchmarkPoint {
  accuracy: number | null
  correct: number
  coverage: number
  false: number
  issued: number
  missed_changes: number
  n: number
  opposite_reversals: number
  three_class_accuracy: number
  unsupported_claims: number
}

interface SweepPoint extends BenchmarkPoint {
  p_min: number
}

interface RouterSelectionCounts {
  abstain: number
  raw_handover: number
  residual_ai: number
  stage_a_point: number
}

interface RouterSweepPoint extends SweepPoint {
  method_selection_counts: RouterSelectionCounts
}

interface CalibrationQuality {
  brier_score: number | null
  n_issued_evaluated: number
  roc_auc: number | null
}

interface LearnedGateBlock {
  calibration_quality: CalibrationQuality
  threshold_sweep: SweepPoint[]
}

interface ProtocolBlock {
  n_test_box_months: number
  residual_ai_learned_gate: LearnedGateBlock
  raw_viirs_learned_gate: LearnedGateBlock
  consensus_learned_gate: LearnedGateBlock
  adaptive_method_router: {
    threshold_sweep: RouterSweepPoint[]
  }
}

interface FeatureWeight {
  feature: string
  standardized_coef: number
}

interface PerCitySummary {
  city_id: string
  name: string
  country: string
  lat: number
  lon: number
  fold_rel_spread: number
  n_paired: number
  n_fp: number
  raw_accuracy: number | null
  raw_mae: number
  ai_accuracy: number | null
  ai_mae: number
  consensus_accuracy: number | null
  consensus_coverage: number
  loco_gate_p75_accuracy: number | null
  loco_gate_p75_coverage: number
  loco_gate_p75_abstention_rate: number
  loco_gate_p75_issued: number
  dominant_abstention_reason: string
}

interface SpatialScaleRow {
  scale_tier: string
  footprint_cells: string
  n_evaluated_months: number
  raw_accuracy: number | null
  ai_accuracy: number | null
  ai_coverage: number | null
  status: string
}

interface ConformalLevel {
  ambiguous_set_count: number
  avg_set_size: number
  coverage_gap: number
  empirical_coverage: number
  empirical_coverage_iqr?: [number, number]
  empty_set_count: number
  false_directional_singletons: number
  n_repeated_splits?: number
  nominal_coverage: number
  singleton_directional_accuracy: number | null
  singleton_directional_count: number
  singleton_within_margin_accuracy: number | null
  singleton_within_margin_count: number
  splits_meeting_nominal_pct?: number
}

type ConformalAlphaKey = '0.80' | '0.85' | '0.90'

interface ConformalProtocol {
  n_repeated_splits?: number
  n_test: number
  split_description: string
  levels: Record<ConformalAlphaKey, ConformalLevel>
}

interface CityReliabilityLabData {
  schema_version: number
  scope: string
  disclaimer: string
  n_calibrated_cities: number
  n_paired_box_months: number
  tau: number
  module1_consensus_benchmark: {
    raw_handover: BenchmarkPoint
    residual_ai: BenchmarkPoint
    stage_a_point: BenchmarkPoint
    ai_raw_consensus: BenchmarkPoint
    training_allowance_ai: BenchmarkPoint
    ai_stage_a_consensus: BenchmarkPoint
    three_way_consensus: BenchmarkPoint
    ai_raw_consensus_plus_allowance: BenchmarkPoint
  }
  module2_learned_reliability_and_router: {
    classifier: string
    features: string[]
    descriptive_full_data_feature_weights: {
      intercept: number
      note: string
      weights: FeatureWeight[]
    }
    protocols: {
      loco_42_cities: ProtocolBlock
      causal_temporal_2023_2025: ProtocolBlock
      spatiotemporal_double_holdout: ProtocolBlock
      cross_country_transfer: {
        usa_to_morocco: ProtocolBlock
        morocco_to_usa: ProtocolBlock
      }
    }
    per_city_summary: PerCitySummary[]
  }
  module3_split_conformal: {
    classifier: string
    features: string[]
    nonconformity_score: string
    protocols: {
      loco_conformal: ConformalProtocol
      geographic_usa_to_morocco: ConformalProtocol
      temporal_split: ConformalProtocol
    }
  }
  module4_targets_and_spatial_scale: {
    proposed_targets: {
      accuracy_min: number
      coverage_min: number
      false_directions_max: number
    }
    spatial_scale_context: {
      table: SpatialScaleRow[]
      wider_rings_note: string
    }
    target_assessment: {
      honest_verdict: string
    }
  }
}

interface MultiscaleScore {
  accuracy: number | null
  accuracy_ci95_wilson: [number, number] | null
  correct: number
  coverage: number | null
  coverage_ci95_wilson: [number, number] | null
  false: number
  issued: number
  withheld: number
  n: number
  opposite_reversals: number
  unsupported_claims: number
}

interface MultiscaleScaleBlock {
  radius_km: number
  label: string
  n_cities: number
  n_calibrated: number
  n_matched_city_months: number
  median_n_fp: number
  mean_rate_mae: {
    raw_handover: number | null
    stage_a_point: number | null
    seasonal_ratio: number | null
    residual_ai: number | null
  }
  country_rate_mae: Record<string, { n_cities: number; mean_rate_mae: { raw_handover: number | null; stage_a_point: number | null; residual_ai: number | null } }>
  ungated_direction: {
    raw_handover: MultiscaleScore
    stage_a_point: MultiscaleScore
    residual_ai: MultiscaleScore
  }
  ai_raw_consensus: MultiscaleScore
  training_allowance_80pct_ai: MultiscaleScore
  ai_raw_consensus_plus_allowance: MultiscaleScore
}

interface CohortSubsetBlock {
  label: string
  n_matched_cities: number
  scales: Record<'0km' | '25km' | '50km', {
    n_cities: number
    n_matched_city_months: number
    mean_rate_mae: { raw_handover: number | null; stage_a_point: number | null; residual_ai: number | null }
    methods: Record<string, {
      n: number
      issued: number
      withheld: number
      correct: number
      false: number
      opposite_reversals: number
      coverage: number | null
      accuracy: number | null
      accuracy_ci95_wilson: [number, number] | null
    }>
  }>
}

interface MultiscaleAuditData {
  schema_version: number
  cohort: string
  cohort_arg: string
  cohort_label: string
  n_tiles: number
  required_tiles: string[]
  is_full_cohort: boolean
  cohort_scope_note: string
  open_years_only: number[]
  observed_checkpoint_years: number[]
  non_extracted_years: number[]
  parity_0km_report: {
    checked_cities: number
    checked_months: number
    mismatches: number
  }
  matched_panel: {
    n_planned_cities: number
    n_matched_cities: number
    n_matched_city_months: number
    all_three_scales_identical: boolean
    equal_n_across_all_methods: boolean
    ineligible_cities_excluded: string[]
  }
  scales: Record<'0km' | '25km' | '50km', MultiscaleScaleBlock>
  cohort_breakdown: { priority_15: CohortSubsetBlock; expansion_27: CohortSubsetBlock } | null
  uncertainty_intervals: {
    n_resamples: number
    scale_mae_ci95: Record<'0km' | '25km' | '50km', Record<string, [number, number] | null>>
    paired_scale_deltas: Record<'25km_minus_0km' | '50km_minus_0km', {
      rate_mae_delta: Record<string, { point_delta: number | null; ci95: [number, number] | null; ci_excludes_zero: boolean }>
      accuracy_delta: Record<string, { point_delta: number | null; ci95: [number, number] | null; ci_excludes_zero: boolean }>
    }>
  }
}

const LAB = rawLabData as unknown as CityReliabilityLabData
const MULTISCALE = rawMultiscaleData as unknown as MultiscaleAuditData

type ProtocolId =
  | 'loco_42_cities'
  | 'causal_temporal_2023_2025'
  | 'spatiotemporal_double_holdout'
  | 'usa_to_morocco'
  | 'morocco_to_usa'

type ConformalSplitId = 'loco_conformal' | 'geographic_usa_to_morocco' | 'temporal_split'
type CityFilterId = 'all' | 'morocco' | 'usa' | 'ai_wins' | 'raw_wins' | 'high_abstain'
type MapLensId = 'winner' | 'loco_acc' | 'abstain' | 'spread'

const PROTOCOL_OPTIONS: { id: ProtocolId; label: string }[] = [
  { id: 'loco_42_cities', label: 'LOCO (42 unseen cities)' },
  { id: 'causal_temporal_2023_2025', label: 'Causal Temporal (2023–25)' },
  { id: 'spatiotemporal_double_holdout', label: 'Spatiotemporal Double Holdout' },
  { id: 'usa_to_morocco', label: 'USA → Morocco' },
  { id: 'morocco_to_usa', label: 'Morocco → USA' },
]

const CONFORMAL_SPLITS: { id: ConformalSplitId; label: string }[] = [
  { id: 'loco_conformal', label: 'LOCO Conformal (1,571)' },
  { id: 'geographic_usa_to_morocco', label: 'USA → Morocco Shift (252)' },
  { id: 'temporal_split', label: 'Temporal Shift 2024–25 (735)' },
]

const CONFIDENCE_LEVELS: { key: ConformalAlphaKey; label: string }[] = [
  { key: '0.80', label: '80%' },
  { key: '0.85', label: '85%' },
  { key: '0.90', label: '90%' },
]

const CITY_FILTERS: { id: CityFilterId; label: string }[] = [
  { id: 'all', label: 'All 42' },
  { id: 'morocco', label: 'Morocco (7)' },
  { id: 'usa', label: 'USA (35)' },
  { id: 'ai_wins', label: 'AI beats Raw' },
  { id: 'raw_wins', label: 'Raw beats AI' },
  { id: 'high_abstain', label: 'High abstention' },
]

const REASON_LABELS: Record<string, string> = {
  within_tau_margin: 'Within ±0.01 margin',
  low_predicted_reliability: 'Low predicted reliability',
}

const MAP_LENSES: { id: MapLensId; label: string }[] = [
  { id: 'winner', label: 'AI vs Raw winner' },
  { id: 'loco_acc', label: 'LOCO gate accuracy (p≥0.75)' },
  { id: 'abstain', label: 'Abstention rate (p≥0.75)' },
  { id: 'spread', label: 'Calibration spread (2016–18)' },
]

interface LegendItem {
  label: string
  color: string
  hollow?: boolean
}

const LENS_LEGENDS: Record<MapLensId, LegendItem[]> = {
  winner: [
    { label: 'AI > Raw', color: '#e5a43b' },
    { label: 'Raw > AI', color: '#8ed8ff' },
    { label: 'Tie', color: '#e5d9bc' },
  ],
  loco_acc: [
    { label: '≥ 85%', color: '#6be09a' },
    { label: '70–84.9%', color: '#e5a43b' },
    { label: '< 70%', color: '#eb665b' },
    { label: '0 issued (withheld)', color: '#9aa6b5', hollow: true },
  ],
  abstain: [
    { label: '< 50%', color: '#6be09a' },
    { label: '50–84.9%', color: '#8ed8ff' },
    { label: '85–99.9%', color: '#e5a43b' },
    { label: '100% (0 issued)', color: '#eb665b' },
  ],
  spread: [
    { label: '< 0.50', color: '#6be09a' },
    { label: '0.50–1.19', color: '#e5a43b' },
    { label: '≥ 1.20', color: '#eb665b' },
  ],
}

const WIN_EPS = 1e-9

function getCityWinner(c: PerCitySummary): 'ai' | 'raw' | 'tie' | 'na' {
  if (c.ai_accuracy === null || c.raw_accuracy === null) return 'na'
  if (c.ai_accuracy > c.raw_accuracy + WIN_EPS) return 'ai'
  if (c.raw_accuracy > c.ai_accuracy + WIN_EPS) return 'raw'
  return 'tie'
}

function getMarkerStyle(c: PerCitySummary, lens: MapLensId): {
  fill: string
  stroke: string
  dash?: string
  valueText: string
} {
  if (lens === 'winner') {
    const w = getCityWinner(c)
    if (w === 'ai') return { fill: '#e5a43b', stroke: '#09111b', valueText: `AI wins (${fmtPct(c.ai_accuracy)} vs Raw ${fmtPct(c.raw_accuracy)})` }
    if (w === 'raw') return { fill: '#8ed8ff', stroke: '#09111b', valueText: `Raw wins (${fmtPct(c.raw_accuracy)} vs AI ${fmtPct(c.ai_accuracy)})` }
    return { fill: '#e5d9bc', stroke: '#09111b', valueText: `Tie (${fmtPct(c.ai_accuracy)})` }
  }
  if (lens === 'loco_acc') {
    if (c.loco_gate_p75_accuracy === null || c.loco_gate_p75_issued === 0) {
      return { fill: '#09111b', stroke: '#9aa6b5', dash: '2.5 2', valueText: 'LOCO gate: 0 issued (all withheld)' }
    }
    const acc = c.loco_gate_p75_accuracy
    if (acc >= 0.85) return { fill: '#6be09a', stroke: '#09111b', valueText: `LOCO gate accuracy ${fmtPct(acc)} (${c.loco_gate_p75_issued} issued)` }
    if (acc >= 0.70) return { fill: '#e5a43b', stroke: '#09111b', valueText: `LOCO gate accuracy ${fmtPct(acc)} (${c.loco_gate_p75_issued} issued)` }
    return { fill: '#eb665b', stroke: '#09111b', valueText: `LOCO gate accuracy ${fmtPct(acc)} (${c.loco_gate_p75_issued} issued)` }
  }
  if (lens === 'abstain') {
    const rate = c.loco_gate_p75_abstention_rate
    if (rate < 0.50) return { fill: '#6be09a', stroke: '#09111b', valueText: `Abstention rate ${fmtPct(rate)}` }
    if (rate < 0.85) return { fill: '#8ed8ff', stroke: '#09111b', valueText: `Abstention rate ${fmtPct(rate)}` }
    if (rate < 0.9999) return { fill: '#e5a43b', stroke: '#09111b', valueText: `Abstention rate ${fmtPct(rate)}` }
    return { fill: '#eb665b', stroke: '#09111b', valueText: `Abstention rate ${fmtPct(rate)} (all withheld)` }
  }
  const sp = c.fold_rel_spread
  if (sp < 0.50) return { fill: '#6be09a', stroke: '#09111b', valueText: `2016–18 LOYO fold spread ${sp.toFixed(2)}` }
  if (sp < 1.20) return { fill: '#e5a43b', stroke: '#09111b', valueText: `2016–18 LOYO fold spread ${sp.toFixed(2)}` }
  return { fill: '#eb665b', stroke: '#09111b', valueText: `2016–18 LOYO fold spread ${sp.toFixed(2)}` }
}

function getMarkerRadius(nFp: number): number {
  const t = Math.max(0, Math.min(1, (nFp - 898) / (7985 - 898)))
  return 5.5 + t * 3.0
}

function fmtCoord(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S'
  const lonDir = lon >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(2)}°${latDir}, ${Math.abs(lon).toFixed(2)}°${lonDir}`
}

// Dual-panel map projections (linear equirectangular, dependency-free)
const US_W = 460
const US_H = 270
const US_LON_MIN = -126.5
const US_LON_MAX = -67.5
const US_LAT_MIN = 24.0
const US_LAT_MAX = 49.5

function usX(lon: number): number {
  return 18 + ((lon - US_LON_MIN) / (US_LON_MAX - US_LON_MIN)) * (US_W - 36)
}

function usY(lat: number): number {
  return 18 + ((US_LAT_MAX - lat) / (US_LAT_MAX - US_LAT_MIN)) * (US_H - 36)
}

const CONUS_OUTLINE: [number, number][] = [
  [-124.7, 48.4], [-122.8, 49.0], [-95.2, 49.0], [-89.0, 48.0], [-83.5, 46.2],
  [-82.4, 42.9], [-79.0, 43.3], [-75.0, 45.0], [-71.5, 45.0], [-67.0, 47.2],
  [-67.0, 44.8], [-70.0, 41.7], [-74.0, 40.5], [-75.5, 38.0], [-75.5, 35.2],
  [-79.9, 32.8], [-81.4, 30.7], [-80.1, 25.2], [-81.8, 24.6], [-82.8, 27.9],
  [-84.9, 29.7], [-89.2, 29.1], [-93.8, 29.7], [-97.1, 25.9], [-99.5, 27.5],
  [-103.0, 29.0], [-106.5, 31.8], [-111.0, 31.3], [-114.8, 32.5], [-117.1, 32.5],
  [-120.6, 34.5], [-122.5, 37.8], [-124.3, 40.4], [-124.6, 42.8], [-124.7, 48.4],
]

const MA_W = 280
const MA_H = 270
const MA_LON_MIN = -8.3
const MA_LON_MAX = -4.3
const MA_LAT_MIN = 33.0
const MA_LAT_MAX = 36.2

function maX(lon: number): number {
  return 20 + ((lon - MA_LON_MIN) / (MA_LON_MAX - MA_LON_MIN)) * (MA_W - 40)
}

function maY(lat: number): number {
  return 22 + ((MA_LAT_MAX - lat) / (MA_LAT_MAX - MA_LAT_MIN)) * (MA_H - 44)
}

const MOROCCO_COAST: [number, number][] = [
  [-8.3, 33.1], [-7.6, 33.6], [-6.85, 34.03], [-6.58, 34.26], [-6.15, 35.19],
  [-5.93, 35.78], [-5.4, 35.9], [-5.28, 35.62], [-4.9, 35.22], [-4.3, 35.2],
]

const MOROCCO_LABEL_LAYOUT: Record<string, { label: string; dx: number; dy: number; anchor: 'start' | 'end' }> = {
  'MA-CASABLANCA': { label: 'Casablanca', dx: 10, dy: 4, anchor: 'start' },
  'MA-KENITRA': { label: 'Kenitra', dx: -10, dy: 4, anchor: 'end' },
  'MA-LARACHE': { label: 'Larache', dx: -10, dy: 4, anchor: 'end' },
  'MA-TANGIER': { label: 'Tangier', dx: -10, dy: 4, anchor: 'end' },
  'MA-TETOUAN': { label: 'Tetouan', dx: 10, dy: -1, anchor: 'start' },
  'MA-FES': { label: 'Fes', dx: 10, dy: 4, anchor: 'start' },
  'MA-MEKNES': { label: 'Meknes', dx: -10, dy: 5, anchor: 'end' },
}

function fmtCiPct(ci: [number, number] | null | undefined): string {
  if (!ci) return ''
  return `[${(ci[0] * 100).toFixed(1)}–${(ci[1] * 100).toFixed(1)}%]`
}

function fmtSignedPpCi(delta: number | null | undefined, ci: [number, number] | null | undefined): string {
  if (delta === null || delta === undefined) return '—'
  const sign = delta >= 0 ? '+' : '−'
  const core = `${sign}${(Math.abs(delta) * 100).toFixed(1)} pp`
  if (!ci) return core
  const lo = `${ci[0] >= 0 ? '+' : '−'}${(Math.abs(ci[0]) * 100).toFixed(1)}`
  const hi = `${ci[1] >= 0 ? '+' : '−'}${(Math.abs(ci[1]) * 100).toFixed(1)}`
  return `${core} (95% CI ${lo} to ${hi} pp)`
}

function getProtocolBlock(id: ProtocolId): ProtocolBlock {
  const p = LAB.module2_learned_reliability_and_router.protocols
  if (id === 'usa_to_morocco') return p.cross_country_transfer.usa_to_morocco
  if (id === 'morocco_to_usa') return p.cross_country_transfer.morocco_to_usa
  return p[id]
}

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return `${(v * 100).toFixed(digits)}%`
}

function fmtSignedPct(v: number, digits = 1): string {
  const sign = v >= 0 ? '+' : '−'
  return `${sign}${(Math.abs(v) * 100).toFixed(digits)}%`
}

function fmtMetric(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return v.toFixed(digits)
}

function fmtCount(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

function findSweepPoint<T extends SweepPoint>(sweep: T[], pMin: number): T {
  return sweep.find((pt) => Math.abs(pt.p_min - pMin) < 0.001) ?? sweep[0]
}

// SVG plot geometry for 640x280 Accuracy-vs-Coverage Pareto curve
const SVG_W = 640
const SVG_H = 280
const PAD_L = 56
const PAD_R = 24
const PAD_T = 22
const PAD_B = 46
const PLOT_W = SVG_W - PAD_L - PAD_R
const PLOT_H = SVG_H - PAD_T - PAD_B
const X_MAX = 0.60 // 60% coverage
const Y_MIN = 0.60 // 60% accuracy
const Y_MAX = 1.00 // 100% accuracy

function sx(cov: number): number {
  const clamped = Math.max(0, Math.min(X_MAX, cov))
  return PAD_L + (clamped / X_MAX) * PLOT_W
}

function sy(acc: number): number {
  const clamped = Math.max(Y_MIN, Math.min(Y_MAX, acc))
  return PAD_T + ((Y_MAX - clamped) / (Y_MAX - Y_MIN)) * PLOT_H
}

function toPolyline(sweep: SweepPoint[]): string {
  return sweep
    .filter((pt) => pt.accuracy !== null && pt.issued > 0)
    .map((pt) => `${sx(pt.coverage).toFixed(1)},${sy(pt.accuracy as number).toFixed(1)}`)
    .join(' ')
}

export default function ReliabilityLabPanel() {
  const [protocolId, setProtocolId] = useState<ProtocolId>('loco_42_cities')
  const [pMin, setPMin] = useState<number>(0.75)
  const [conformalSplit, setConformalSplit] = useState<ConformalSplitId>('loco_conformal')
  const [alphaKey, setAlphaKey] = useState<ConformalAlphaKey>('0.85')
  const [cityFilter, setCityFilter] = useState<CityFilterId>('all')
  const [mapLens, setMapLens] = useState<MapLensId>('winner')
  const [selectedCityId, setSelectedCityId] = useState<string>('US-LOSANGELES')
  const [msScaleTab, setMsScaleTab] = useState<'0km' | '25km' | '50km'>('50km')

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#reliability-lab') {
      const el = document.getElementById('reliability-lab')
      if (el) {
        el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
      }
    }
  }, [])

  const protocol = getProtocolBlock(protocolId)
  const aiGate = protocol.residual_ai_learned_gate
  const rawGate = protocol.raw_viirs_learned_gate
  const consGate = protocol.consensus_learned_gate
  const router = protocol.adaptive_method_router

  const activeAi = findSweepPoint(aiGate.threshold_sweep, pMin)
  const activeRaw = findSweepPoint(rawGate.threshold_sweep, pMin)
  const activeCons = findSweepPoint(consGate.threshold_sweep, pMin)
  const activeRouter = findSweepPoint(router.threshold_sweep, pMin)

  const m1 = LAB.module1_consensus_benchmark
  const targets = LAB.module4_targets_and_spatial_scale.proposed_targets
  const topWeights = useMemo(() => {
    return [...LAB.module2_learned_reliability_and_router.descriptive_full_data_feature_weights.weights]
      .sort((a, b) => Math.abs(b.standardized_coef) - Math.abs(a.standardized_coef))
      .slice(0, 8)
  }, [])

  const conformalProto = LAB.module3_split_conformal.protocols[conformalSplit]
  const conformalLevel = conformalProto.levels[alphaKey]

  const filteredCities = useMemo(() => {
    const all = LAB.module2_learned_reliability_and_router.per_city_summary
    if (cityFilter === 'morocco') return all.filter((c) => c.country === 'Morocco')
    if (cityFilter === 'usa') return all.filter((c) => c.country === 'USA')
    if (cityFilter === 'ai_wins') {
      return all.filter((c) => c.ai_accuracy !== null && c.raw_accuracy !== null && c.ai_accuracy > c.raw_accuracy)
    }
    if (cityFilter === 'raw_wins') {
      return all.filter((c) => c.ai_accuracy !== null && c.raw_accuracy !== null && c.raw_accuracy > c.ai_accuracy)
    }
    if (cityFilter === 'high_abstain') {
      return all.filter((c) => c.loco_gate_p75_coverage <= 0.10)
    }
    return all
  }, [cityFilter])

  const allCities = LAB.module2_learned_reliability_and_router.per_city_summary
  const filteredCityIds = useMemo(() => new Set(filteredCities.map((c) => c.city_id)), [filteredCities])
  const usCities = useMemo(() => allCities.filter((c) => c.country === 'USA' && c.city_id !== 'US-MAUI'), [allCities])
  const mauiCity = useMemo(() => allCities.find((c) => c.city_id === 'US-MAUI') ?? null, [allCities])
  const moroccoCities = useMemo(() => allCities.filter((c) => c.country === 'Morocco'), [allCities])
  const selectedCity = useMemo(
    () => allCities.find((c) => c.city_id === selectedCityId) ?? allCities[0],
    [allCities, selectedCityId]
  )
  const selectedWinner = getCityWinner(selectedCity)
  const scaleRows = LAB.module4_targets_and_spatial_scale.spatial_scale_context.table

  const conusPath = useMemo(
    () => CONUS_OUTLINE.map(([lon, lat], i) => `${i === 0 ? 'M' : 'L'}${usX(lon).toFixed(1)},${usY(lat).toFixed(1)}`).join(' ') + ' Z',
    []
  )
  const moroccoCoastPath = useMemo(
    () => MOROCCO_COAST.map(([lon, lat], i) => `${i === 0 ? 'M' : 'L'}${maX(lon).toFixed(1)},${maY(lat).toFixed(1)}`).join(' '),
    []
  )

  const handleMarkerKey = (e: React.KeyboardEvent<SVGGElement>, cityId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setSelectedCityId(cityId)
    }
  }

  const staticPoints = protocolId === 'loco_42_cities'
    ? [
        { key: 'raw', label: 'Raw VIIRS', pt: m1.raw_handover, color: '#8ed8ff' },
        { key: 'ai', label: 'Residual AI', pt: m1.residual_ai, color: '#e5a43b' },
        { key: 'cons', label: 'AI+Raw Consensus', pt: m1.ai_raw_consensus, color: '#6be09a' },
        { key: 'allow', label: 'Training allowance', pt: m1.training_allowance_ai, color: '#e5d9bc' },
      ]
    : []

  const gateCards = [
    { id: 'ai', title: 'Residual AI Gate', accent: '#e5a43b', pt: activeAi, routerCounts: null as RouterSelectionCounts | null },
    { id: 'raw', title: 'Raw VIIRS Gate', accent: '#8ed8ff', pt: activeRaw, routerCounts: null as RouterSelectionCounts | null },
    { id: 'cons', title: 'AI+Raw Consensus Gate', accent: '#6be09a', pt: activeCons, routerCounts: null as RouterSelectionCounts | null },
    { id: 'router', title: 'Adaptive Router', accent: '#e5d9bc', pt: activeRouter, routerCounts: activeRouter.method_selection_counts },
  ]

  return (
    <section id="reliability-lab" className="rlab" aria-labelledby="rlab-title">
      <header className="rlab__head">
        <p className="rlab__kicker">
          Exploratory Research Lab · {LAB.n_calibrated_cities} Calibrated City Boxes · {LAB.n_paired_box_months.toLocaleString('en-US')} Paired Box-Months (2022–2025)
        </p>
        <h2 id="rlab-title">Interactive Reliability &amp; Conformal Laboratory</h2>
        <p className="rlab__narrative">
          When does AI improve satellite observations, when are simpler methods safer, and when should the system abstain?
        </p>
        <div className="rlab__scope" role="note">
          <strong>Honest scope:</strong> {LAB.disclaimer}{' '}
          {LAB.module4_targets_and_spatial_scale.spatial_scale_context.wider_rings_note}
        </div>
      </header>

      {/* MODULE 1 & 2: PARETO CURVE + THRESHOLD SLIDER */}
      <div className="rlab__panel">
        <div className="rlab__panelhead">
          <div>
            <span className="rlab__badge">Modules 1 &amp; 2</span>
            <h3>Accuracy-vs-Coverage Pareto Curve &amp; Learned Reliability Gate</h3>
            <p className="rlab__sub">
              Sweep the predicted reliability threshold <code>p_min</code> across out-of-sample protocols ({protocol.n_test_box_months.toLocaleString('en-US')} test box-months).
            </p>
          </div>
          <div className="rlab__pills" role="group" aria-label="Validation protocol">
            {PROTOCOL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`rlab__pill ${protocolId === opt.id ? 'is-active' : ''}`}
                aria-pressed={protocolId === opt.id}
                onClick={() => setProtocolId(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rlab__chartwrap">
          <svg
            className="rlab__svg"
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            role="img"
            aria-labelledby="rlab-pareto-title rlab-pareto-desc"
          >
            <title id="rlab-pareto-title">Accuracy versus Coverage Pareto curves</title>
            <desc id="rlab-pareto-desc">
              Accuracy from 60% to 100% versus coverage from 0% to 60% for Residual AI learned gate, Raw VIIRS learned gate, AI+Raw consensus gate, and Adaptive method router under the selected protocol.
            </desc>

            {/* Horizontal gridlines (Accuracy 60%..100%) */}
            {[0.6, 0.7, 0.8, 0.9, 1.0].map((acc) => (
              <g key={acc}>
                <line x1={PAD_L} y1={sy(acc)} x2={SVG_W - PAD_R} y2={sy(acc)} stroke="rgba(229,217,188,0.10)" />
                <text x={PAD_L - 8} y={sy(acc) + 4} textAnchor="end" fill="#b8b09c" fontSize="11">
                  {Math.round(acc * 100)}%
                </text>
              </g>
            ))}

            {/* Vertical gridlines (Coverage 0%..60%) */}
            {[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((cov) => (
              <g key={cov}>
                <line x1={sx(cov)} y1={PAD_T} x2={sx(cov)} y2={SVG_H - PAD_B} stroke="rgba(229,217,188,0.08)" />
                <text x={sx(cov)} y={SVG_H - PAD_B + 16} textAnchor="middle" fill="#b8b09c" fontSize="11">
                  {Math.round(cov * 100)}%
                </text>
              </g>
            ))}

            {/* Axis labels */}
            <text x={15} y={PAD_T + PLOT_H / 2} textAnchor="middle" fill="#e5d9bc" fontSize="11" transform={`rotate(-90 15 ${PAD_T + PLOT_H / 2})`}>
              Directional accuracy
            </text>
            <text x={PAD_L + PLOT_W / 2} y={SVG_H - 8} textAnchor="middle" fill="#e5d9bc" fontSize="11">
              Coverage (issued / N)
            </text>

            {/* Target reference lines: 85% accuracy & 35% coverage */}
            <line
              x1={PAD_L}
              y1={sy(targets.accuracy_min)}
              x2={SVG_W - PAD_R}
              y2={sy(targets.accuracy_min)}
              stroke="rgba(235,102,91,0.78)"
              strokeDasharray="5 4"
              strokeWidth="1.2"
            />
            <text x={SVG_W - PAD_R - 4} y={sy(targets.accuracy_min) - 5} textAnchor="end" fill="#eb665b" fontSize="10">
              85% accuracy target
            </text>
            <line
              x1={sx(targets.coverage_min)}
              y1={PAD_T}
              x2={sx(targets.coverage_min)}
              y2={SVG_H - PAD_B}
              stroke="rgba(235,102,91,0.78)"
              strokeDasharray="5 4"
              strokeWidth="1.2"
            />
            <text x={sx(targets.coverage_min) + 5} y={PAD_T + 12} textAnchor="start" fill="#eb665b" fontSize="10">
              35% coverage target
            </text>

            {/* Curves */}
            <polyline fill="none" stroke="#e5a43b" strokeWidth="2.2" points={toPolyline(aiGate.threshold_sweep)} />
            <polyline fill="none" stroke="#8ed8ff" strokeWidth="2.2" points={toPolyline(rawGate.threshold_sweep)} />
            <polyline fill="none" stroke="#6be09a" strokeWidth="2.2" points={toPolyline(consGate.threshold_sweep)} />
            <polyline fill="none" stroke="#e5d9bc" strokeWidth="2.2" strokeDasharray="4 2" points={toPolyline(router.threshold_sweep)} />

            {/* Static ungated / baseline comparison points on LOCO */}
            {staticPoints.map(({ key, label, pt, color }) =>
              pt.accuracy !== null ? (
                <g key={key}>
                  <rect
                    x={sx(pt.coverage) - 4}
                    y={sy(pt.accuracy) - 4}
                    width="8"
                    height="8"
                    fill="#09111b"
                    stroke={color}
                    strokeWidth="1.8"
                  >
                    <title>{`${label}: ${fmtPct(pt.accuracy)} accuracy at ${fmtPct(pt.coverage)} coverage`}</title>
                  </rect>
                </g>
              ) : null
            )}

            {/* Highlighted active p_min operating dots */}
            {[
              { id: 'ai', pt: activeAi, color: '#e5a43b' },
              { id: 'raw', pt: activeRaw, color: '#8ed8ff' },
              { id: 'cons', pt: activeCons, color: '#6be09a' },
              { id: 'router', pt: activeRouter, color: '#e5d9bc' },
            ].map(({ id, pt, color }) =>
              pt.accuracy !== null && pt.issued > 0 ? (
                <g key={id}>
                  <circle cx={sx(pt.coverage)} cy={sy(pt.accuracy)} r="7" fill={color} fillOpacity="0.22" />
                  <circle cx={sx(pt.coverage)} cy={sy(pt.accuracy)} r="4.2" fill={color} stroke="#09111b" strokeWidth="1.5" />
                </g>
              ) : null
            )}
          </svg>

          <div className="rlab__legend" aria-label="Chart legend">
            <span><i style={{ background: '#e5a43b' }} /> Residual AI learned gate</span>
            <span><i style={{ background: '#8ed8ff' }} /> Raw VIIRS learned gate</span>
            <span><i style={{ background: '#6be09a' }} /> AI+Raw consensus gate</span>
            <span><i style={{ borderTop: '2px dashed #e5d9bc', background: 'transparent' }} /> Adaptive method router</span>
            {protocolId === 'loco_42_cities' && (
              <span><i className="rlab__sq" /> Non-learned baselines (Raw, AI, Consensus, Allowance)</span>
            )}
          </div>
        </div>

        {/* Threshold slider */}
        <div className="rlab__sliderbar">
          <label htmlFor="rlab-pmin" className="rlab__sliderlabel">
            Predicted reliability threshold <code>p_min</code>: <strong>{pMin.toFixed(2)}</strong>
          </label>
          <input
            id="rlab-pmin"
            className="rlab__range"
            type="range"
            min={0.5}
            max={0.9}
            step={0.05}
            value={pMin}
            onChange={(e) => setPMin(Number(e.target.value))}
          />
          <div className="rlab__ticks" aria-hidden="true">
            <span>0.50</span>
            <span>0.60</span>
            <span>0.70</span>
            <span>0.80</span>
            <span>0.90</span>
          </div>
        </div>

        {/* 4-card live comparison readout */}
        <div className="rlab__cards" aria-live="polite">
          {gateCards.map((card) => (
            <article key={card.id} className="rlab__card" style={{ borderTopColor: card.accent }}>
              <h4>{card.title}</h4>
              <dl className="rlab__metrics">
                <div>
                  <dt>Accuracy</dt>
                  <dd className="rlab__num">{fmtPct(card.pt.accuracy)}</dd>
                </div>
                <div>
                  <dt>Coverage</dt>
                  <dd className="rlab__num">{fmtPct(card.pt.coverage)}</dd>
                </div>
                <div>
                  <dt>Issued / N</dt>
                  <dd className="rlab__num">{card.pt.issued} / {card.pt.n}</dd>
                </div>
                <div>
                  <dt>Correct</dt>
                  <dd className="rlab__num">{card.pt.correct}</dd>
                </div>
                <div>
                  <dt>False (Rev / Unsupp)</dt>
                  <dd className="rlab__num">
                    {card.pt.false} ({card.pt.opposite_reversals} / {card.pt.unsupported_claims})
                  </dd>
                </div>
              </dl>
              {card.routerCounts && (
                <div className="rlab__routerbar">
                  <span>Raw: <b>{card.routerCounts.raw_handover}</b></span>
                  <span>Stage A: <b>{card.routerCounts.stage_a_point}</b></span>
                  <span>AI: <b>{card.routerCounts.residual_ai}</b></span>
                  <span>Abstain: <b>{card.routerCounts.abstain}</b></span>
                </div>
              )}
            </article>
          ))}
        </div>

        {/* Collapsible calibration & predictors */}
        <details className="rlab__details">
          <summary>Calibration quality (ROC-AUC, Brier) &amp; top reliability predictors</summary>
          <div className="rlab__detailsgrid">
            <div>
              <h5>Out-of-sample gate calibration ({PROTOCOL_OPTIONS.find((p) => p.id === protocolId)?.label})</h5>
              <table className="rlab__minitable">
                <thead>
                  <tr>
                    <th scope="col">Gate</th>
                    <th scope="col">ROC-AUC</th>
                    <th scope="col">Brier ↓</th>
                    <th scope="col">Eval N</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Residual AI</th>
                    <td>{fmtMetric(aiGate.calibration_quality.roc_auc)}</td>
                    <td>{fmtMetric(aiGate.calibration_quality.brier_score)}</td>
                    <td>{aiGate.calibration_quality.n_issued_evaluated}</td>
                  </tr>
                  <tr>
                    <th scope="row">Raw VIIRS</th>
                    <td>{fmtMetric(rawGate.calibration_quality.roc_auc)}</td>
                    <td>{fmtMetric(rawGate.calibration_quality.brier_score)}</td>
                    <td>{rawGate.calibration_quality.n_issued_evaluated}</td>
                  </tr>
                  <tr>
                    <th scope="row">AI+Raw Consensus</th>
                    <td>{fmtMetric(consGate.calibration_quality.roc_auc)}</td>
                    <td>{fmtMetric(consGate.calibration_quality.brier_score)}</td>
                    <td>{consGate.calibration_quality.n_issued_evaluated}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div>
              <h5>Top standardized reliability predictors (descriptive)</h5>
              <ul className="rlab__weights">
                {topWeights.map((w) => (
                  <li key={w.feature}>
                    <code>{w.feature}</code>
                    <span className={w.standardized_coef >= 0 ? 'is-pos' : 'is-neg'}>
                      {w.standardized_coef >= 0 ? '+' : '−'}{Math.abs(w.standardized_coef).toFixed(3)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </details>
      </div>

      {/* MODULE 3: SPLIT CONFORMAL PREDICTION SET INSPECTOR */}
      <div className="rlab__panel">
        <div className="rlab__panelhead">
          <div>
            <span className="rlab__badge">Module 3</span>
            <h3>Split Conformal Prediction Set Inspector ({'{−1, 0, +1}'})</h3>
            <p className="rlab__sub">{conformalProto.split_description}</p>
          </div>
          <div className="rlab__controls">
            <div className="rlab__pills" role="group" aria-label="Conformal evaluation split">
              {CONFORMAL_SPLITS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`rlab__pill ${conformalSplit === s.id ? 'is-active' : ''}`}
                  aria-pressed={conformalSplit === s.id}
                  onClick={() => setConformalSplit(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="rlab__pills" role="group" aria-label="Conformal confidence level">
              {CONFIDENCE_LEVELS.map((lvl) => (
                <button
                  key={lvl.key}
                  type="button"
                  className={`rlab__pill ${alphaKey === lvl.key ? 'is-active' : ''}`}
                  aria-pressed={alphaKey === lvl.key}
                  onClick={() => setAlphaKey(lvl.key)}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rlab__kpistrip" aria-live="polite">
          <div className="rlab__kpi">
            <span className="rlab__kpilabel">Nominal vs Empirical Coverage</span>
            <strong className="rlab__kpival">
              {fmtPct(conformalLevel.nominal_coverage, 0)} → {fmtPct(conformalLevel.empirical_coverage)}
            </strong>
            <span className="rlab__kpisub">
              Gap: {fmtSignedPct(conformalLevel.coverage_gap)} · Avg set size {conformalLevel.avg_set_size.toFixed(2)}
            </span>
            {conformalLevel.n_repeated_splits && conformalLevel.empirical_coverage_iqr && (
              <span className="rlab__kpisub">
                Mean across {conformalLevel.n_repeated_splits} US 20/15 splits · IQR [{fmtPct(conformalLevel.empirical_coverage_iqr[0])}–{fmtPct(conformalLevel.empirical_coverage_iqr[1])}]
              </span>
            )}
          </div>
          <div className="rlab__kpi">
            <span className="rlab__kpilabel">Actionable Directional Singletons</span>
            <strong className="rlab__kpival">{fmtCount(conformalLevel.singleton_directional_count)}</strong>
            <span className="rlab__kpisub">
              {fmtPct(conformalLevel.singleton_directional_accuracy)} acc · {fmtCount(conformalLevel.false_directional_singletons)} false
            </span>
          </div>
          <div className="rlab__kpi">
            <span className="rlab__kpilabel">Within-Margin Singletons</span>
            <strong className="rlab__kpival">{fmtCount(conformalLevel.singleton_within_margin_count)}</strong>
            <span className="rlab__kpisub">
              {fmtPct(conformalLevel.singleton_within_margin_accuracy)} acc (called flat)
            </span>
          </div>
          <div className="rlab__kpi">
            <span className="rlab__kpilabel">Multiple Plausible Outcomes → Abstain</span>
            <strong className="rlab__kpival">{fmtCount(conformalLevel.ambiguous_set_count)}</strong>
            <span className="rlab__kpisub">Set size ≥ 2 (out of {conformalProto.n_test})</span>
          </div>
          <div className="rlab__kpi">
            <span className="rlab__kpilabel">Empty sets</span>
            <strong className="rlab__kpival">{fmtCount(conformalLevel.empty_set_count)}</strong>
            <span className="rlab__kpisub">Zero-set abstentions</span>
          </div>
        </div>
      </div>

      {/* MODULE 4: PER-CITY RELIABILITY & ABSTENTION EXPLORER */}
      <div className="rlab__panel">
        <div className="rlab__panelhead">
          <div>
            <span className="rlab__badge">Module 4</span>
            <h3>Per-City Reliability &amp; Abstention Explorer ({LAB.n_calibrated_cities} calibrated boxes)</h3>
            <p className="rlab__sub">
              Showing <strong>{filteredCities.length}</strong> of {LAB.n_calibrated_cities} boxes. {LAB.module4_targets_and_spatial_scale.target_assessment.honest_verdict}
            </p>
          </div>
          <div className="rlab__pills" role="group" aria-label="Filter cities">
            {CITY_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`rlab__pill ${cityFilter === f.id ? 'is-active' : ''}`}
                aria-pressed={cityFilter === f.id}
                onClick={() => setCityFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Geographic Reliability Heatmap + Diagnostic Card */}
        <div className="rlab__mapwrap">
          <div className="rlab__maphead">
            <div>
              <h4>Geographic Reliability Map (USA 35 + Morocco 7)</h4>
              <p className="rlab__sub">
                Select a lens and click or press Enter on any city marker to inspect its reliability, abstention driver, and calibration spread. Filtered-out cities are dimmed.
              </p>
            </div>
            <div className="rlab__pills" role="group" aria-label="Geographic reliability map lens">
              {MAP_LENSES.map((lens) => (
                <button
                  key={lens.id}
                  type="button"
                  className={`rlab__pill ${mapLens === lens.id ? 'is-active' : ''}`}
                  aria-pressed={mapLens === lens.id}
                  onClick={() => setMapLens(lens.id)}
                >
                  {lens.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rlab__maplegend" aria-label="Map lens legend">
            {LENS_LEGENDS[mapLens].map((item) => (
              <span key={item.label}>
                <i
                  className={item.hollow ? 'rlab__dot is-hollow' : 'rlab__dot'}
                  style={item.hollow ? { borderColor: item.color } : { background: item.color }}
                />
                {item.label}
              </span>
            ))}
            <span>
              <i className="rlab__dot is-ring" /> Selected city · dot size scales with 1 km footprint
            </span>
          </div>

          <div className="rlab__mapgrid">
            {/* Panel A: USA (34 contiguous + Hawaiʻi inset for Maui) */}
            <div className="rlab__mappanel">
              <div className="rlab__maplabel">United States (35 calibrated boxes)</div>
              <svg
                className="rlab__mapsvg"
                viewBox={`0 0 ${US_W} ${US_H}`}
                role="img"
                aria-label="United States geographic reliability map with 34 contiguous cities and Hawaiʻi inset for Maui"
              >
                {/* Graticule */}
                {[30, 40].map((lat) => (
                  <g key={`ulat-${lat}`}>
                    <line x1={18} y1={usY(lat)} x2={US_W - 18} y2={usY(lat)} stroke="rgba(229,217,188,0.08)" strokeDasharray="3 4" />
                    <text x={20} y={usY(lat) - 3} fill="#9aa6b5" fontSize="9">{lat}°N</text>
                  </g>
                ))}
                {[-120, -100, -80].map((lon) => (
                  <g key={`ulon-${lon}`}>
                    <line x1={usX(lon)} y1={18} x2={usX(lon)} y2={US_H - 18} stroke="rgba(229,217,188,0.08)" strokeDasharray="3 4" />
                    <text x={usX(lon) + 3} y={US_H - 22} fill="#9aa6b5" fontSize="9">{Math.abs(lon)}°W</text>
                  </g>
                ))}

                {/* Minimalist CONUS outline */}
                <path d={conusPath} fill="rgba(229,217,188,0.035)" stroke="rgba(229,217,188,0.22)" strokeWidth="1.2" />

                {/* Contiguous US city markers */}
                {usCities.map((c) => {
                  const cx = usX(c.lon)
                  const cy = usY(c.lat)
                  const r = getMarkerRadius(c.n_fp)
                  const st = getMarkerStyle(c, mapLens)
                  const isSel = c.city_id === selectedCity.city_id
                  const isMatch = filteredCityIds.has(c.city_id)
                  return (
                    <g
                      key={c.city_id}
                      className={`rlab__marker ${isSel ? 'is-selected' : ''} ${isMatch ? '' : 'is-dim'}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${c.name}: ${st.valueText}`}
                      aria-pressed={isSel}
                      onClick={() => setSelectedCityId(c.city_id)}
                      onKeyDown={(e) => handleMarkerKey(e, c.city_id)}
                    >
                      <title>{`${c.name}\n${st.valueText}\n${c.n_fp.toLocaleString('en-US')} cells · ${c.n_paired} paired mo.`}</title>
                      {isSel && <circle cx={cx} cy={cy} r={r + 4.5} fill="none" stroke="#8ed8ff" strokeWidth="2" />}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={st.fill}
                        stroke={isSel ? '#ffffff' : st.stroke}
                        strokeWidth={isSel ? 2 : 1.4}
                        strokeDasharray={st.dash}
                      />
                    </g>
                  )
                })}

                {/* Hawaiʻi inset for US-MAUI */}
                {mauiCity && (() => {
                  const cx = 57
                  const cy = 224
                  const r = getMarkerRadius(mauiCity.n_fp)
                  const st = getMarkerStyle(mauiCity, mapLens)
                  const isSel = mauiCity.city_id === selectedCity.city_id
                  const isMatch = filteredCityIds.has(mauiCity.city_id)
                  return (
                    <g>
                      <rect x={12} y={198} width={90} height={58} rx={6} fill="#0e1720" stroke="rgba(229,217,188,0.28)" strokeWidth="1" />
                      <text x={57} y={211} textAnchor="middle" fill="#b8b09c" fontSize="8.5">Hawaiʻi Inset</text>
                      <g
                        className={`rlab__marker ${isSel ? 'is-selected' : ''} ${isMatch ? '' : 'is-dim'}`}
                        role="button"
                        tabIndex={0}
                        aria-label={`${mauiCity.name}: ${st.valueText}`}
                        aria-pressed={isSel}
                        onClick={() => setSelectedCityId(mauiCity.city_id)}
                        onKeyDown={(e) => handleMarkerKey(e, mauiCity.city_id)}
                      >
                        <title>{`${mauiCity.name}\n${st.valueText}\n${mauiCity.n_fp.toLocaleString('en-US')} cells · ${mauiCity.n_paired} paired mo.`}</title>
                        {isSel && <circle cx={cx} cy={cy} r={r + 4.5} fill="none" stroke="#8ed8ff" strokeWidth="2" />}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r}
                          fill={st.fill}
                          stroke={isSel ? '#ffffff' : st.stroke}
                          strokeWidth={isSel ? 2 : 1.4}
                          strokeDasharray={st.dash}
                        />
                      </g>
                      <text x={57} y={248} textAnchor="middle" fill="#d8ccb0" fontSize="9.5">Maui (HI)</text>
                    </g>
                  )
                })()}
              </svg>
            </div>

            {/* Panel B: Northern Morocco (7 calibrated cities) */}
            <div className="rlab__mappanel">
              <div className="rlab__maplabel">Northern Morocco (7 calibrated boxes)</div>
              <svg
                className="rlab__mapsvg"
                viewBox={`0 0 ${MA_W} ${MA_H}`}
                role="img"
                aria-label="Northern Morocco geographic reliability map with 7 calibrated cities"
              >
                {/* Graticule */}
                {[34, 35].map((lat) => (
                  <g key={`mlat-${lat}`}>
                    <line x1={20} y1={maY(lat)} x2={MA_W - 20} y2={maY(lat)} stroke="rgba(229,217,188,0.08)" strokeDasharray="3 4" />
                    <text x={22} y={maY(lat) - 3} fill="#9aa6b5" fontSize="9">{lat}°N</text>
                  </g>
                ))}
                {[-7, -6, -5].map((lon) => (
                  <g key={`mlon-${lon}`}>
                    <line x1={maX(lon)} y1={22} x2={maX(lon)} y2={MA_H - 22} stroke="rgba(229,217,188,0.08)" strokeDasharray="3 4" />
                    <text x={maX(lon) + 3} y={MA_H - 26} fill="#9aa6b5" fontSize="9">{Math.abs(lon)}°W</text>
                  </g>
                ))}

                {/* Atlantic / Mediterranean coastline reference */}
                <path d={moroccoCoastPath} fill="none" stroke="rgba(142,216,255,0.30)" strokeWidth="1.6" />
                <text x={40} y={62} fill="#8ed8ff" fontSize="8.5" opacity="0.7">Atlantic</text>
                <text x={208} y={36} fill="#8ed8ff" fontSize="8.5" opacity="0.7">Mediterranean</text>

                {moroccoCities.map((c) => {
                  const cx = maX(c.lon)
                  const cy = maY(c.lat)
                  const r = getMarkerRadius(c.n_fp)
                  const st = getMarkerStyle(c, mapLens)
                  const isSel = c.city_id === selectedCity.city_id
                  const isMatch = filteredCityIds.has(c.city_id)
                  const layout = MOROCCO_LABEL_LAYOUT[c.city_id] ?? { label: c.name.split(',')[0], dx: 10, dy: 4, anchor: 'start' as const }
                  return (
                    <g
                      key={c.city_id}
                      className={`rlab__marker ${isSel ? 'is-selected' : ''} ${isMatch ? '' : 'is-dim'}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${c.name}: ${st.valueText}`}
                      aria-pressed={isSel}
                      onClick={() => setSelectedCityId(c.city_id)}
                      onKeyDown={(e) => handleMarkerKey(e, c.city_id)}
                    >
                      <title>{`${c.name}\n${st.valueText}\n${c.n_fp.toLocaleString('en-US')} cells · ${c.n_paired} paired mo.`}</title>
                      {isSel && <circle cx={cx} cy={cy} r={r + 4.5} fill="none" stroke="#8ed8ff" strokeWidth="2" />}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={st.fill}
                        stroke={isSel ? '#ffffff' : st.stroke}
                        strokeWidth={isSel ? 2 : 1.4}
                        strokeDasharray={st.dash}
                      />
                      <text
                        x={cx + layout.dx}
                        y={cy + layout.dy}
                        textAnchor={layout.anchor}
                        fill={isSel ? '#ffffff' : '#d8ccb0'}
                        fontSize="10"
                        fontWeight={isSel ? 700 : 500}
                      >
                        {layout.label}
                      </text>
                    </g>
                  )
                })}
              </svg>
            </div>
          </div>

          {/* Selected City Diagnostic Card */}
          <article className="rlab__citycard" aria-live="polite" aria-label={`Selected city diagnostic for ${selectedCity.name}`}>
            <div className="rlab__citycardhead">
              <div>
                <p className="rlab__citykicker">Selected City Diagnostic</p>
                <h5>{selectedCity.name}</h5>
                <p className="rlab__citymeta">
                  {selectedCity.country} · {fmtCoord(selectedCity.lat, selectedCity.lon)} · {selectedCity.n_fp.toLocaleString('en-US')} 1 km cells · {selectedCity.n_paired} paired months
                </p>
              </div>
              <span className={`rlab__winbadge is-${selectedWinner}`}>
                {selectedWinner === 'ai' ? 'AI wins' : selectedWinner === 'raw' ? 'Raw wins' : 'Tie'}
              </span>
            </div>
            <div className="rlab__citystats">
              <div>
                <span>Raw VIIRS</span>
                <strong>{fmtPct(selectedCity.raw_accuracy)} acc</strong>
                <small>MAE {fmtMetric(selectedCity.raw_mae, 4)}</small>
              </div>
              <div>
                <span>Residual AI</span>
                <strong>{fmtPct(selectedCity.ai_accuracy)} acc</strong>
                <small>MAE {fmtMetric(selectedCity.ai_mae, 4)}</small>
              </div>
              <div>
                <span>AI+Raw Consensus</span>
                <strong>{fmtPct(selectedCity.consensus_accuracy)} acc</strong>
                <small>{fmtPct(selectedCity.consensus_coverage)} cov</small>
              </div>
              <div>
                <span>LOCO Gate (p≥0.75)</span>
                <strong>{fmtPct(selectedCity.loco_gate_p75_accuracy)} acc</strong>
                <small>{selectedCity.loco_gate_p75_issued} / {selectedCity.n_paired} issued ({fmtPct(selectedCity.loco_gate_p75_coverage)})</small>
              </div>
              <div>
                <span>Abstention Rate</span>
                <strong>{fmtPct(selectedCity.loco_gate_p75_abstention_rate)}</strong>
                <small>{REASON_LABELS[selectedCity.dominant_abstention_reason] ?? selectedCity.dominant_abstention_reason}</small>
              </div>
              <div>
                <span>2016–18 LOYO Spread</span>
                <strong>{selectedCity.fold_rel_spread.toFixed(2)}</strong>
                <small>Calibration uncertainty</small>
              </div>
            </div>
          </article>
        </div>

        {/* Spatial Scale Comparison Strip */}
        <div className="rlab__scalewrap">
          <h4>How Reliability Changes With Spatial Scale</h4>
          <div className="rlab__scalegrid" role="list" aria-label="Spatial scale evaluation progression">
            {scaleRows.map((row, idx) => {
              const isExpanded = row.scale_tier.includes('Expanded Study Footprints')
              const tierTag = idx === 0
                ? 'Scale 1 · City'
                : isExpanded
                  ? `Scale ${idx + 1} · Verified Expanded`
                  : `Scale ${idx + 1} · Regional`
              return (
                <article
                  key={row.scale_tier}
                  className={`rlab__scalecard ${isExpanded ? 'is-verified' : ''}`}
                  role="listitem"
                >
                  <span className={`rlab__scaletier ${isExpanded ? 'is-verified' : ''}`}>{tierTag}</span>
                  <h5>{row.scale_tier}</h5>
                  <p className="rlab__scalecells">{row.footprint_cells} cells</p>
                  <p className="rlab__scalemeta">
                    {row.n_evaluated_months.toLocaleString('en-US')} {isExpanded ? 'matched city-months' : 'months'}
                    {(idx === 0 || isExpanded) && row.raw_accuracy !== null
                      ? ` · Ungated Raw ${fmtPct(row.raw_accuracy)} · Ungated AI ${fmtPct(row.ai_accuracy)} (${fmtPct(row.ai_coverage)} cov)`
                      : row.ai_accuracy !== null
                        ? ` · Shared AI ${fmtPct(row.ai_accuracy)} (${fmtPct(row.ai_coverage)} cov)`
                        : ' · Frozen benchmark'}
                  </p>
                  <p className="rlab__scalestatus">{row.status}</p>
                </article>
              )
            })}
          </div>

          {/* Verified Multi-Scale Matched-Panel Summary Table (0 km -> +25 km -> +50 km) */}
          <div className="rlab__mspanel">
            <div className="rlab__mspanelhead">
              <h5>
                Verified Matched-Panel Multi-Scale Audit ({MULTISCALE.cohort_label} ·{' '}
                {MULTISCALE.matched_panel.n_matched_city_months.toLocaleString('en-US')} Identical City-Months)
              </h5>
              <span className="rlab__msbadge">
                0 km parity: {MULTISCALE.parity_0km_report.checked_months.toLocaleString('en-US')}/{MULTISCALE.parity_0km_report.checked_months.toLocaleString('en-US')} · 0 mismatches
              </span>
            </div>
            <div className="rlab__tablewrap" tabIndex={0} role="region" aria-label="Matched-panel multi-scale MAE comparison table">
              <table className="rlab__table rlab__mstable">
                <thead>
                  <tr>
                    <th scope="col">Scale (includes 0 km box)</th>
                    <th scope="col">Median Cells</th>
                    <th scope="col">Raw MAE</th>
                    <th scope="col">Stage A MAE</th>
                    <th scope="col">Residual AI MAE (95% Cluster CI)</th>
                    <th scope="col">Ungated AI Acc / Cov</th>
                    <th scope="col">80% Allowance AI Acc / Cov (Rev)</th>
                  </tr>
                </thead>
                <tbody>
                  {(['0km', '25km', '50km'] as const).map((sk) => {
                    const sc = MULTISCALE.scales[sk]
                    const aiMaeCi = MULTISCALE.uncertainty_intervals.scale_mae_ci95[sk]?.residual_ai
                    const label = sk === '0km' ? '0 km (City)' : sk === '25km' ? '+25 km Expanded' : '+50 km Expanded'
                    return (
                      <tr key={sk}>
                        <th scope="row">{label}</th>
                        <td className="rlab__num">{sc.median_n_fp.toLocaleString('en-US')}</td>
                        <td className="rlab__num">{fmtMetric(sc.mean_rate_mae.raw_handover, 4)}</td>
                        <td className="rlab__num">{fmtMetric(sc.mean_rate_mae.stage_a_point, 4)}</td>
                        <td className="rlab__num">
                          {fmtMetric(sc.mean_rate_mae.residual_ai, 4)}{' '}
                          {aiMaeCi && <small className="rlab__ci">[{aiMaeCi[0].toFixed(4)}–{aiMaeCi[1].toFixed(4)}]</small>}
                        </td>
                        <td className="rlab__num">
                          {fmtPct(sc.ungated_direction.residual_ai.accuracy)} / {fmtPct(sc.ungated_direction.residual_ai.coverage)}
                        </td>
                        <td className="rlab__num">
                          {fmtPct(sc.training_allowance_80pct_ai.accuracy)} / {fmtPct(sc.training_allowance_80pct_ai.coverage)} ({sc.training_allowance_80pct_ai.opposite_reversals} rev)
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Equal-N per-method directional breakdown for the selected scale */}
            <div className="rlab__mspanelhead">
              <h5>
                Equal-N Method Breakdown ({MULTISCALE.matched_panel.n_matched_city_months.toLocaleString('en-US')} matched city-months)
              </h5>
              <div className="rlab__pills" role="group" aria-label="Select multi-scale breakdown">
                {(['0km', '25km', '50km'] as const).map((sk) => (
                  <button
                    key={sk}
                    type="button"
                    className={`rlab__pill ${msScaleTab === sk ? 'is-active' : ''}`}
                    aria-pressed={msScaleTab === sk}
                    onClick={() => setMsScaleTab(sk)}
                  >
                    {sk === '0km' ? '0 km' : sk === '25km' ? '+25 km' : '+50 km'}
                  </button>
                ))}
              </div>
            </div>
            <div className="rlab__tablewrap" tabIndex={0} role="region" aria-label="Equal-N multi-scale method breakdown">
              <table className="rlab__table rlab__mstable">
                <thead>
                  <tr>
                    <th scope="col">Method ({msScaleTab === '0km' ? '0 km' : `+${msScaleTab}`})</th>
                    <th scope="col">Accuracy (95% Wilson CI)</th>
                    <th scope="col">Coverage (Issued / N)</th>
                    <th scope="col">Correct</th>
                    <th scope="col">False (Rev / Unsupp)</th>
                    <th scope="col">Withheld</th>
                  </tr>
                </thead>
                <tbody>
                  {([
                    { name: 'Raw VIIRS (ungated)', sc: MULTISCALE.scales[msScaleTab].ungated_direction.raw_handover },
                    { name: 'Stage A (ungated)', sc: MULTISCALE.scales[msScaleTab].ungated_direction.stage_a_point },
                    { name: 'Residual AI (ungated)', sc: MULTISCALE.scales[msScaleTab].ungated_direction.residual_ai },
                    { name: 'AI + Raw Consensus', sc: MULTISCALE.scales[msScaleTab].ai_raw_consensus },
                    { name: '80% Allowance AI', sc: MULTISCALE.scales[msScaleTab].training_allowance_80pct_ai },
                    { name: 'Consensus + 80% Allowance', sc: MULTISCALE.scales[msScaleTab].ai_raw_consensus_plus_allowance },
                  ] as const).map(({ name, sc }) => (
                    <tr key={name}>
                      <th scope="row">{name}</th>
                      <td className="rlab__num">
                        {fmtPct(sc.accuracy)} <small className="rlab__ci">{fmtCiPct(sc.accuracy_ci95_wilson)}</small>
                      </td>
                      <td className="rlab__num">
                        {fmtPct(sc.coverage)} ({sc.issued} / {sc.n})
                      </td>
                      <td className="rlab__num">{sc.correct}</td>
                      <td className="rlab__num">
                        {sc.false} ({sc.opposite_reversals} / {sc.unsupported_claims})
                      </td>
                      <td className="rlab__num">{sc.withheld}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {MULTISCALE.cohort_breakdown && (
              <p className="rlab__scalenote">
                <strong>Cohort breakdown (+50 km):</strong>{' '}
                {MULTISCALE.cohort_breakdown.priority_15.label} ({MULTISCALE.cohort_breakdown.priority_15.n_matched_cities} cities): 80% Allowance AI{' '}
                {fmtPct(MULTISCALE.cohort_breakdown.priority_15.scales['50km'].methods.training_allowance_80pct_ai?.accuracy)} (AI MAE{' '}
                {fmtMetric(MULTISCALE.cohort_breakdown.priority_15.scales['50km'].mean_rate_mae.residual_ai, 4)}) ·{' '}
                {MULTISCALE.cohort_breakdown.expansion_27.label} ({MULTISCALE.cohort_breakdown.expansion_27.n_matched_cities} cities): 80% Allowance AI{' '}
                {fmtPct(MULTISCALE.cohort_breakdown.expansion_27.scales['50km'].methods.training_allowance_80pct_ai?.accuracy)} (AI MAE{' '}
                {fmtMetric(MULTISCALE.cohort_breakdown.expansion_27.scales['50km'].mean_rate_mae.residual_ai, 4)}).
              </p>
            )}

            <p className="rlab__scalenote">
              <strong>Statistical uncertainty ({MULTISCALE.uncertainty_intervals.n_resamples.toLocaleString('en-US')}-resample city-cluster bootstrap across {MULTISCALE.matched_panel.n_matched_cities} cities):</strong>{' '}
              At +50 km vs 0 km, 80% Allowance AI accuracy changes by{' '}
              {fmtSignedPpCi(
                MULTISCALE.uncertainty_intervals.paired_scale_deltas['50km_minus_0km'].accuracy_delta.training_allowance_80pct_ai?.point_delta,
                MULTISCALE.uncertainty_intervals.paired_scale_deltas['50km_minus_0km'].accuracy_delta.training_allowance_80pct_ai?.ci95
              )}{' '}
              and Consensus + Allowance by{' '}
              {fmtSignedPpCi(
                MULTISCALE.uncertainty_intervals.paired_scale_deltas['50km_minus_0km'].accuracy_delta.ai_raw_consensus_plus_allowance?.point_delta,
                MULTISCALE.uncertainty_intervals.paired_scale_deltas['50km_minus_0km'].accuracy_delta.ai_raw_consensus_plus_allowance?.ci95
              )}. {MULTISCALE.cohort_scope_note} Open years extracted: {MULTISCALE.observed_checkpoint_years.join(', ')} (excludes 2019 and sealed 2020–2021).
            </p>
          </div>
          <p className="rlab__scalenote">{LAB.module4_targets_and_spatial_scale.spatial_scale_context.wider_rings_note}</p>
          <MultiscaleExplorer />
        </div>

        <div className="rlab__tablewrap" tabIndex={0} role="region" aria-label="Per-city reliability table">
          <table className="rlab__table">
            <thead>
              <tr>
                <th scope="col">City</th>
                <th scope="col">Country</th>
                <th scope="col">Paired</th>
                <th scope="col">Raw Acc</th>
                <th scope="col">AI Acc</th>
                <th scope="col">Consensus Acc</th>
                <th scope="col">LOCO Gate (p≥0.75) Acc / Cov</th>
                <th scope="col">Primary Abstention Driver</th>
              </tr>
            </thead>
            <tbody>
              {filteredCities.map((c) => {
                const isSel = c.city_id === selectedCity.city_id
                return (
                  <tr
                    key={c.city_id}
                    className={isSel ? 'is-selected' : undefined}
                    onClick={() => setSelectedCityId(c.city_id)}
                  >
                    <th scope="row">{c.name}</th>
                    <td>{c.country}</td>
                    <td className="rlab__num">{c.n_paired}</td>
                    <td className="rlab__num">{fmtPct(c.raw_accuracy)}</td>
                    <td className="rlab__num">{fmtPct(c.ai_accuracy)}</td>
                    <td className="rlab__num">{fmtPct(c.consensus_accuracy)}</td>
                    <td className="rlab__num">
                      {fmtPct(c.loco_gate_p75_accuracy)} / {fmtPct(c.loco_gate_p75_coverage)}
                    </td>
                    <td>{REASON_LABELS[c.dominant_abstention_reason] ?? c.dominant_abstention_reason}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
