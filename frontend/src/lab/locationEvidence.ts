import type { GlobalCityRecord, RegionalTransferReport } from './globalCitiesLoader'
import type { SensorSwitchBenchmark } from '../mission/benchmarkLoader'

export const evidenceLabels = {
  eval: 'Locally evaluated',
  city: 'Limited evaluation evidence',
  raw: 'Calibration unavailable',
  insuff: 'Insufficient observations',
} as const

/** How strict the test was, not how well the method did. */
export const evidenceLevels = {
  A: { title: 'Open test and sealed test', detail: 'Verdicts were scored on 2022–2025, and once on 2020–2021, two years kept closed until then. California and British Columbia.' },
  B: { title: 'Open test only', detail: 'Verdicts were scored on 2022–2025. No sealed year was tested. Northern Morocco.' },
  C: { title: 'Observations, no verdict', detail: 'The satellite rates are shown, sometimes with a check of the correction. No rule for giving a verdict has been validated here. All cities and northern Australia.' },
} as const
export type Level = keyof typeof evidenceLevels
/** Regions scored in the one-shot sealed run, eval/sealed_2020_2021/sealed_manifest.json. */
const SEALED_TEST = new Set(['GAUL-3218', 'GAUL-826'])
export const evidenceLevel = (id: string, evaluated: boolean): Level => !evaluated ? 'C' : SEALED_TEST.has(id) ? 'A' : 'B'

export interface LocationEvidence {
  id: string
  name: string
  calibration?: 'Calibrated locally' | 'Raw observations only'
  kind: keyof typeof evidenceLabels
  eligible: number
  byYear: number[]
  detail: string
  regimeNote?: string
  audit?: GlobalCityRecord['audit']
}

export const openYears = [2022, 2023, 2024, 2025]
const months = openYears.flatMap(y => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`))
const validRate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

function coverage(dates: string[], paired: string[]) {
  if (dates.length !== months.length || new Set(dates).size !== months.length || !dates.every(d => months.includes(d))) return null
  return {
    eligible: paired.length,
    byYear: openYears.map(year => paired.filter(d => d.startsWith(String(year))).length),
  }
}

export function cityEvidence(c: GlobalCityRecord): LocationEvidence | null {
  if (c.audit) {
    const audit = c.audit
    const dates = audit.scored_months.map(m => m.ym)
    if (new Set(dates).size !== audit.n_paired_eligible || dates.length !== audit.n_paired_eligible || dates.some(d => !months.includes(d))) return null
    const calibrated = audit.status === 'calibrated_local'
    const spread = c.calibration?.stage_a_envelope
    const factor = c.calibration?.stage_a_variants.full_training
    return {
      id: c.city_id, name: c.name, audit, eligible: dates.length,
      byYear: openYears.map(y => dates.filter(d => d.startsWith(String(y))).length),
      calibration: calibrated ? 'Calibrated locally' : 'Raw observations only',
      kind: calibrated ? 'city' : 'raw',
      detail: calibrated ? 'The calibration uses this box’s own observations.' : 'Only raw VIIRS was checked against Aqua in this box.',
      regimeNote: calibrated && spread && factor
        ? `V${c.checkpoint_schema_version ?? 1} monthly archive · 2016–2018 LOYO fold spread ${(100 * (spread[1] - spread[0]) / factor).toFixed(1)}% (a_H ${factor.toFixed(2)}).`
        : undefined,
    }
  }
  const rows = c.monthly_2022_2025
  const stats = c.eval_2022_2025
  const paired = rows.filter(m => m.elig)
  const counts = coverage(rows.map(m => m.ym), paired.map(m => m.ym))
  if (!counts || rows.some(m => typeof m.elig !== 'boolean')
    || paired.some(m => !validRate(m.r_aqua) || !validRate(m.r_viirs))
    || stats.n_months_total !== months.length || stats.n_paired_eligible !== counts.eligible) return null
  const base = { id: c.city_id, name: c.name, ...counts }
  if (!counts.eligible) return { ...base, kind: 'insuff', detail: 'No complete paired months for this box.' }
  const active = paired.filter(m => (m.r_aqua ?? 0) > 0).length
  const detections = `Aqua recorded detections in ${active} of ${counts.eligible} paired months.`
  if (c.status === 'raw_only' && !c.calibration) {
    return { ...base, kind: 'raw', calibration: 'Raw observations only', detail: `Only raw satellite rates are available here. ${detections}` }
  }
  if (c.status !== 'calibrated_local' || !c.calibration || !(c.calibration.stage_a_variants.full_training > 0)) return null
  const check = validRate(stats.residual_ai_mae)
    ? 'This box was calibrated on its own 2016–2018 data. This historical rate summary does not include the V2 direction audit.'
    : 'This box has a local calibration but no published AI rate score.'
  const aH = c.calibration.stage_a_variants.full_training
  const [lo, hi] = c.calibration.stage_a_envelope
  const spreadPct = aH > 0 ? (100 * (hi - lo)) / aH : 999
  const zeroViirs = paired.filter(m => (m.r_viirs ?? 0) === 0).length
  const zeroPct = Math.round((100 * zeroViirs) / counts.eligible)
  const rawMae = validRate(stats.raw_mae) ? stats.raw_mae.toFixed(4) : null
  const aiMae = validRate(stats.residual_ai_mae) ? stats.residual_ai_mae.toFixed(4) : null
  const maeLine = rawMae && aiMae
    ? `2022–2025 MAE: Raw ${rawMae} vs. Residual AI ${aiMae}`
    : '2022–2025 MAE unavailable'
  const regimeNote = `2016–2018 LOYO fold spread ${spreadPct.toFixed(1)}% (a_H ${aH.toFixed(2)}) · ${zeroViirs}/${counts.eligible} (${zeroPct}%) zero-VIIRS months · ${maeLine} (retrospective city switching did not beat Raw VIIRS).`
  return { ...base, kind: 'city', calibration: 'Calibrated locally', detail: `${check} ${detections}`, regimeNote }
}

export function regionalEvidence(b: SensorSwitchBenchmark, id: string): LocationEvidence | null {
  const rows = b.cases.filter(c => c.region_id === id && c.split === 'open_applicability_2022_2025')
  const paired = rows.filter(c => c.paired_comparison_eligible)
  const counts = coverage(rows.map(c => c.case_id.slice(id.length + 1)), paired.map(c => c.case_id.slice(id.length + 1)))
  if (!counts || !rows.every(c => c.case_id === `${id}:${c.year}-${String(c.month).padStart(2, '0')}`
    && typeof c.paired_comparison_eligible === 'boolean')) return null
  const base = { id, name: rows[0].region_name, ...counts }
  if (!counts.eligible) return { ...base, kind: 'insuff', detail: 'No complete paired months in this region.' }
  const model = b.residual_ai_models?.by_region[id]
  if (!model || model.region_id !== id || !(model.a_h > 0)) return null
  const audited = paired.every(c => {
    const ai = c.predictions.residual_ai
    return validRate(c.observations.aqua_target_rate) && validRate(ai.target_rate)
      && [-1, 0, 1].includes(c.reference_aqua_to_aqua.direction ?? NaN)
      && (ai.is_abstention === true || (ai.is_abstention === false && Math.abs(ai.direction ?? 0) === 1))
  })
  if (!audited) return { ...base, kind: 'city', detail: 'Local calibration is available. The rate and direction audit is incomplete.' }
  const issued = paired.filter(c => !c.predictions.residual_ai.is_abstention).length
  return { ...base, kind: 'eval',
    detail: `Rates and directions of change were checked against Aqua across this region. The model issued ${issued} directions and withheld ${counts.eligible - issued}.` }
}

export function transferEvidence(t: RegionalTransferReport): LocationEvidence | null {
  if (t.evaluation_years.join() !== openYears.join()) return null
  const excluded = Object.keys(t.excluded_months)
  if (!excluded.every(d => months.includes(d))) return null
  const counts = coverage(months, months.filter(d => !excluded.includes(d)))
  if (!counts || counts.eligible !== t.eligible_evaluation_months) return null
  if (t.status === 'insufficient_overlap') {
    const reason = t.feasibility_reasons.includes('too_few_eligible_evaluation_months') && counts.eligible < 24
      ? 'This pilot required 24 paired months. Scoring stopped before any direction was evaluated.'
      : 'This pilot did not meet its registered observation requirements.'
    return { id: t.region.id, name: t.region.name, ...counts, kind: 'insuff', detail: reason }
  }
  if (t.status !== 'evaluated' || counts.eligible < 24 || !t.methods) return null
  const local = t.methods.local_residual
  const shared = t.methods.shared_residual
  const raw = t.methods.direct_viirs
  const fixed = t.methods.fixed_conversion
  if (!local || !shared || !raw || !fixed || ![local.mae, shared.mae, raw.mae, fixed.mae].every(validRate)) return null
  return {
    id: t.region.id,
    name: t.region.name,
    ...counts,
    kind: 'eval',
    detail: `Rates and directions of change were checked against Aqua across ${t.footprint_cells.toLocaleString('en-US')} native 1 km cells. Local Residual AI issued ${local.correct} correct direction${local.correct === 1 ? '' : 's'} with ${local.wrong} wrong and withheld ${local.withheld}; shared CA+BC donors issued ${shared.correct} with ${shared.wrong} wrong.`,
    regimeNote: `2022–2025 MAE: Direct VIIRS ${raw.mae.toFixed(4)} · Fixed conversion ${fixed.mae.toFixed(4)} (${fixed.wrong} errors, 1 unsupported) · Shared residual ${shared.mae.toFixed(4)} · Local Residual AI ${local.mae.toFixed(4)} (0 false claims).`,
  }
}
