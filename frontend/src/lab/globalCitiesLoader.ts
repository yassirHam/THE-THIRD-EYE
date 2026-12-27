/** Typed SHA-256 verified loader for the Colab-extracted Global Cities NASA LP DAAC layer. */

export interface GlobalCityMonth {
  ym: string
  elig: boolean
  a_days: number
  v_days: number
  days: number
  a_miss_tile_days?: number
  v_miss_tile_days?: number
  r_aqua: number | null
  r_viirs: number | null
  r_stage_a: number | null
  r_ai: number | null
}

export interface GlobalCityCalibration {
  training_years: number[]
  n_training_months: number
  stage_a_variants: Record<string, number>
  stage_a_envelope: [number, number]
  ridge_lambda: number
  loyo_fold_a_h: Record<string, number>
  fold_a_h_recomputed: boolean
  oof_mae_2016_2018: number
  oof_base_sigma: number
  oof_rate_slope: number
}

export type CityMethodKey = 'raw_handover' | 'stage_a_point' | 'seasonal_ratio' | 'residual_ai'

export interface GlobalCityEval {
  n_months_total: number
  n_paired_eligible: number
  n_partial_withheld: number
  n_missing_tile_days_aqua?: number
  n_missing_tile_days_viirs?: number
  aqua_fire_cell_days: number
  viirs_fire_cell_days: number
  aqua_mean_rate_eligible: number | null
  viirs_mean_rate_eligible: number | null
  raw_mae: number | null
  stage_a_mae: number | null
  seasonal_mae: number | null
  residual_ai_mae: number | null
  best_mae_method?: CityMethodKey | null
  ai_beats_stage_a?: boolean | null
  stage_a_beats_raw?: boolean | null
  ai_beats_raw?: boolean | null
}

export interface DirectionResult {
  n: number
  issued: number
  correct_issued: number
  within_margin: number
}
type Directions = { raw_handover: DirectionResult, stage_a_point?: DirectionResult, residual_ai?: DirectionResult }
export interface CityAuditRow {
  city_id: string
  status: 'calibrated_local' | 'raw_only'
  checkpoint_schema_version: number
  n_paired_eligible: number
  rate_mae: Record<CityMethodKey, number | null>
  direction: Directions
  scored_months: { ym: string }[]
}
export interface CityAuditSummary {
  n_calibrated: number
  n_raw_only: number
  n_paired_eligible: number
  n_unpaired_withheld: number
  rate_mae: CityAuditRow['rate_mae']
  direction: Directions
  raw_only_direction: Directions
  raw_only_mae: number
}
interface CityAudit { summary: CityAuditSummary, cities: CityAuditRow[] }

export interface GlobalCityRecord {
  audit?: CityAuditRow
  city_id: string
  name: string
  country: string
  bbox: [number, number, number, number]
  lat: number
  lon: number
  n_fp: number
  tiles: string[]
  n_tiles_expected?: number
  checkpoint_schema_version?: number
  january_rebuild_required?: boolean
  status: 'calibrated_local' | 'raw_only'
  raw_only_reason: string | null
  sealed_window_excluded: number[]
  calibration: GlobalCityCalibration | null
  eval_2022_2025: GlobalCityEval
  monthly_2022_2025: GlobalCityMonth[]
}

export interface PendingCityRecord {
  city_id: string
  name: string
  country: string
  bbox: [number, number, number, number]
  lat: number
  lon: number
  n_fp: number
  tiles: string[]
  missing_tiles: string[]
  status: 'pending_colab'
}

export interface GlobalCitiesArtifact {
  auditSummary?: CityAuditSummary
  monthlyVersion?: 1 | 2
  schema_version: string
  generated_at_utc: string
  source: string
  governance: {
    cross_region_inheritance: boolean
    training_years: number[]
    fold_a_h_recomputed_in_loyo: boolean
    sealed_years_excluded: number[]
    eligibility_rule: string
    note: string
  }
  progress: {
    completed_tiles: string[]
    pending_tiles: string[]
    n_tiles_completed: number
    n_tiles_total: number
    n_cities_completed: number
    n_cities_calibrated: number
    n_cities_raw_only: number
    n_cities_pending: number
    n_cities_total: number
  }
  method_comparison_summary?: {
    n_calibrated_cities_scored: number
    lowest_mae_winner_counts: Record<CityMethodKey, number>
    residual_ai_beats_stage_a_count: number
    stage_a_beats_raw_count: number
    residual_ai_beats_raw_count: number
    honest_finding: string
  }
  cities: GlobalCityRecord[]
  pending_cities: PendingCityRecord[]
  _verified?: boolean
  _sha256?: string
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')

let cachedGlobalCities: Promise<GlobalCitiesArtifact | null> | null = null

export interface RegionalTransferMethodSummary {
  evaluated_months: number
  evaluated_years: number
  mae: number
  correct: number
  wrong: number
  withheld: number
  outcomes?: Record<string, number>
}

export interface RegionalTransferReport {
  protocol_version?: string
  protocol_sha256?: string
  acquisition_route?: string
  status: 'evaluated' | 'insufficient_overlap' | 'eligible_for_evaluation'
  region: {
    id: string
    name: string
    bbox_wsen: [number, number, number, number]
    description: string
  }
  products: {
    aqua: string
    viirs: string
  }
  training_years: number[]
  evaluation_years: number[]
  footprint_cells: number
  eligible_evaluation_months: number
  eligible_evaluation_years: number[]
  complete_training_weeks_by_year: Record<string, number>
  excluded_months: Record<string, string[]>
  feasibility_reasons: string[]
  methods?: Record<'direct_viirs' | 'fixed_conversion' | 'shared_residual' | 'local_residual', RegionalTransferMethodSummary>
  fixed_factor?: number
  /** Evaluated months only; counts are [fire cell-days, usable land cell-days]. */
  cases?: { month: string; counts: { aqua: [number, number]; viirs: [number, number] }; aqua_rate: number; predictions: { direct_viirs: { rate: number }; local_residual?: { rate: number } } }[]
  evidence_card: {
    region_name: string
    years: number[]
    sensors: string[]
    method: string
    evaluated_months: number
    correct: number
    wrong: number
    withheld: number
    limitation: string
    case_month: string
  } | null
}

let cachedTransferReports: Promise<RegionalTransferReport[]> | null = null

const TRANSFER_FILES = [
  'ieee_benchmark/regional_transfer_morocco_rif.json',
  'ieee_benchmark/regional_transfer_top_end.json',
] as const

export function loadRegionalTransferReports(base: string): Promise<RegionalTransferReport[]> {
  if (cachedTransferReports) return cachedTransferReports
  cachedTransferReports = Promise.all(
    TRANSFER_FILES.map(async (file) => {
      try {
        const res = await fetch(`${base}${file}`)
        if (!res.ok) return null
        return (await res.json()) as RegionalTransferReport
      } catch {
        return null
      }
    }),
  ).then((items) => items.filter((item): item is RegionalTransferReport => item !== null))
  return cachedTransferReports
}

export function loadRegionalTransferReport(base: string): Promise<RegionalTransferReport | null> {
  return loadRegionalTransferReports(base).then((list) => list.find((r) => r.region.id === 'AU-TOP-END-SAVANNA-V1') ?? list[0] ?? null)
}

// Pin the independently validated direction report, including when monthly v2 is absent.
const AUDIT_HASH = '052a1cbeb1466e56e563b9388a9bb7a3666cb8fdc0f14003765f704c4d0fa7ca'

export const cityStatus = (city: GlobalCityRecord) => city.audit?.status ?? city.status

async function getAudit(root: string): Promise<CityAudit | null> {
  try {
    const response = await fetch(root + 'city_direction_audit_open_v2.json')
    if (!response.ok || !globalThis.crypto?.subtle) return null
    const text = (await response.text()).replaceAll('\r\n', '\n')
    if (hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))) !== AUDIT_HASH) return null
    return JSON.parse(text)
  } catch { return null }
}

async function getMonthly(root: string, version: 1 | 2): Promise<GlobalCitiesArtifact | null> {
  try {
    const suffix = version === 2 ? '_v2.json' : '.json'
    const file = 'global_cities_summary' + suffix
    const mRes = await fetch(root + 'manifest' + suffix)
    const manifest = mRes.ok ? await mRes.json() : null
    if (version === 2 && (manifest?.artifact !== file || manifest?.audit_sha256 !== AUDIT_HASH || !manifest?.sha256 || !globalThis.crypto?.subtle)) return null
    const response = await fetch(root + file)
    if (!response.ok) return null
    const bytes = await response.arrayBuffer()
    const verified = Boolean(manifest?.sha256 && globalThis.crypto?.subtle)
    if (verified && hex(await crypto.subtle.digest('SHA-256', bytes)) !== manifest.sha256.toLowerCase()) return null
    const doc = JSON.parse(new TextDecoder().decode(bytes)) as GlobalCitiesArtifact
    if (!Array.isArray(doc.cities) || !doc.progress || doc.cities.some(c =>
      !c?.eval_2022_2025 || !Array.isArray(c.monthly_2022_2025) || c.monthly_2022_2025.length !== 48 ||
      c.monthly_2022_2025.some(m => typeof m?.elig !== 'boolean'))) return null
    return { ...doc, monthlyVersion: version, _verified: verified, _sha256: manifest?.sha256 }
  } catch { return null }
}

export function pairCityAudit(doc: GlobalCitiesArtifact, audit: CityAudit): GlobalCitiesArtifact | null {
  const index = new Map(audit.cities.map(c => [c.city_id, c]))
  if (index.size !== doc.cities.length || new Set(doc.cities.map(c => c.city_id)).size !== index.size) return null
  for (const c of doc.cities) {
    const a = index.get(c.city_id)
    if (!a) return null
    if (doc.monthlyVersion !== 2) continue
    const stats = c.eval_2022_2025
    const dates = c.monthly_2022_2025.filter(m => m.elig).map(m => m.ym).sort()
    if (c.checkpoint_schema_version !== 2 || a.checkpoint_schema_version !== 2 || c.status !== a.status
      || Boolean(c.calibration) !== (a.status === 'calibrated_local')
      || stats.n_paired_eligible !== a.n_paired_eligible
      || dates.join() !== a.scored_months.map(m => m.ym).sort().join()
      || stats.raw_mae !== a.rate_mae.raw_handover || stats.stage_a_mae !== a.rate_mae.stage_a_point
      || stats.seasonal_mae !== a.rate_mae.seasonal_ratio || stats.residual_ai_mae !== a.rate_mae.residual_ai) return null
  }
  return { ...doc, auditSummary: audit.summary, cities: doc.cities.map(c => ({ ...c, audit: index.get(c.city_id) })) }
}

export function loadGlobalCities(base: string): Promise<GlobalCitiesArtifact | null> {
  if (cachedGlobalCities) return cachedGlobalCities
  cachedGlobalCities = (async () => {
    const root = base + 'global_cities/'
    const [audit, current] = await Promise.all([getAudit(root), getMonthly(root, 2)])
    if (current && audit) {
      const paired = pairCityAudit(current, audit)
      if (paired) return paired
    }
    const history = await getMonthly(root, 1)
    return history && audit ? pairCityAudit(history, audit) ?? history : history
  })()
  return cachedGlobalCities
}
