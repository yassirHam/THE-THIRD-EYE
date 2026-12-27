import type { CalendarEntry, Sensor } from './model'
import { MONTH_LONG } from './view'
import { RATE_UNIT } from './analystCsv'
import { percentChange, summarize, type CorrectionMonth } from './correction'
import { type GlobalCitiesArtifact, type GlobalCityRecord, type RegionalTransferReport } from './globalCitiesLoader'

/** Places beyond California and British Columbia that the Lab calendar can draw.
 * Values are copied from the published city and transfer files. Only 2022–2025 months exist for them. */
export type LabPlace = {
  id: string
  name: string
  /** 'helped' and 'raw' are cities where the local AI correction did or did not reduce the average gap to Aqua. */
  kind: 'region' | 'helped' | 'raw'
  status: string
  note: string
  source: string
  entries: CalendarEntry[]
  /** Before and after correction. Left empty where the correction did not help. */
  correction: CorrectionMonth[]
}

const SENSORS: Sensor[] = ['MODIS', 'VIIRS']
const RIF_ID = 'MA-RIF-MIDDLE-ATLAS-V1'
const monthLabel = (ym: string) => `${MONTH_LONG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

/** Complete months, and how many of them have at least one detection from either satellite. */
export function detectionMonths(city: GlobalCityRecord): { complete: number; detected: number } {
  const months = city.monthly_2022_2025.filter((m) => m.elig)
  return { complete: months.length, detected: months.filter((m) => (m.r_aqua ?? 0) > 0 || (m.r_viirs ?? 0) > 0).length }
}
/** The menu lists a city when at least half of its complete months have a detection. */
export const hasRegularDetections = (city: GlobalCityRecord): boolean => {
  const { complete, detected } = detectionMonths(city)
  return complete > 0 && detected * 2 >= complete
}

function cityPlace(city: GlobalCityRecord): LabPlace {
  const months = city.monthly_2022_2025.flatMap((m): CorrectionMonth[] =>
    m.elig && m.r_aqua !== null && m.r_viirs !== null && m.r_ai !== null ? [{ period: m.ym, aqua: m.r_aqua, viirs: m.r_viirs, corrected: m.r_ai }] : [])
  const { raw_mae: before, residual_ai_mae: after } = city.eval_2022_2025
  const tested = before !== null && after !== null && months.length > 0
  const helped = tested && after < before
  const verdict = !tested ? 'Correction not tested here' : !helped ? 'Correction tested here: it does not help'
    : after > before * 0.95 ? 'Correction tested here: it helps very little' : 'Correction tested here: it helps'
  const gap = tested && !helped ? ` With the correction, the average gap between VIIRS and Aqua grows by ${percentChange(summarize(months)).slice(1)}, so this page shows observed values only.` : ''
  const { complete, detected } = detectionMonths(city)
  return {
    id: city.city_id,
    name: city.name,
    kind: helped ? 'helped' : 'raw',
    status: verdict,
    correction: helped ? months : [],
    note: `${gap && `${gap.trim()} `}Fire was detected in ${detected} of ${complete} complete months. The satellites do not say what burned: near a city, a detection can be a wildfire, a farm burn or industrial heat. No rule for withholding a verdict has been validated for cities, so the site gives none here.`,
    source: 'NASA MYD14A1.061 and VNP14A1.002, city file global_cities_summary_v2.json',
    entries: SENSORS.flatMap((sensor) => city.monthly_2022_2025.map((m): CalendarEntry => {
      const [value, seen, missing] = sensor === 'MODIS' ? [m.r_aqua, m.a_days, m.a_miss_tile_days] : [m.r_viirs, m.v_days, m.v_miss_tile_days]
      const complete = seen === m.days && missing === 0
      const known = typeof value === 'number' && Number.isFinite(value)
      return {
        period: m.ym,
        label: monthLabel(m.ym),
        sensor,
        resolution: 'month',
        value: known ? value : null,
        unit: RATE_UNIT,
        availability: known ? 'available' : 'missing',
        coverage: !known ? 'unavailable' : complete ? 'complete' : 'partial',
        comparisonEligible: m.elig,
        detail: known && complete ? undefined : known ? `Satellite files cover ${seen} of ${m.days} days${missing ? `, with ${missing} map tile-days missing` : ''}.` : 'No clear view of the ground was recorded this month.',
      }
    })),
  }
}

const REASON: Record<string, string> = {
  aqua_missing_file: 'a MODIS Aqua daily file is missing',
  viirs_missing_file: 'a VIIRS daily file is missing',
  aqua_incomplete_footprint: 'MODIS Aqua did not cover the whole region',
  viirs_incomplete_footprint: 'VIIRS did not cover the whole region',
}

function rifPlace(report: RegionalTransferReport): LabPlace | null {
  if (report.status !== 'evaluated' || !report.cases?.length) return null
  const ai = report.methods?.local_residual
  const total = report.cases.length + Object.keys(report.excluded_months).length
  // Calendar months absent from every year: the chart cannot show that part of the season.
  const never = MONTH_LONG.filter((_, i) => !report.cases?.some((c) => Number(c.month.slice(5, 7)) === i + 1))
  const scored = report.cases.flatMap((c) => SENSORS.map((sensor): CalendarEntry => {
    const [d, o] = sensor === 'MODIS' ? c.counts.aqua : c.counts.viirs
    return {
      period: c.month, label: monthLabel(c.month), sensor, resolution: 'month',
      value: o > 0 ? (1000 * d) / o : null, unit: RATE_UNIT,
      availability: o > 0 ? 'available' : 'missing', coverage: o > 0 ? 'complete' : 'unavailable',
      comparisonEligible: true,
    }
  }))
  const excluded = Object.entries(report.excluded_months).flatMap(([ym, reasons]) => SENSORS.map((sensor): CalendarEntry => ({
    period: ym, label: monthLabel(ym), sensor, resolution: 'month', value: null, unit: RATE_UNIT,
    availability: 'missing', coverage: 'unavailable', comparisonEligible: false,
    detail: `Left out of the study: ${reasons.map((r) => REASON[r] ?? r.replaceAll('_', ' ')).join(' and ')}.`,
  })))
  return {
    id: report.region.id,
    name: 'Northern Morocco (Rif & Middle Atlas)',
    kind: 'region',
    correction: report.cases.flatMap((c) => c.predictions.local_residual ? [{ period: c.month, aqua: c.aqua_rate, viirs: c.predictions.direct_viirs.rate, corrected: c.predictions.local_residual.rate }] : []),
    status: `Evaluated on ${report.cases.length} of ${total} months`,
    note: `The other ${total - report.cases.length} months lacked complete satellite files${never.length ? `, including every ${never.join(' and every ')}, so part of the fire season is missing here` : ''}.${ai ? ` The AI corrected with local data gave ${ai.correct} correct verdicts and ${ai.wrong} wrong, and withheld ${ai.withheld}.` : ''} These results do not apply to other parts of Morocco.`,
    source: 'NASA MYD14A1.061 and VNP14A1.002, study file regional_transfer_morocco_rif.json',
    entries: [...scored, ...excluded].sort((a, b) => a.period.localeCompare(b.period)),
  }
}

export function labPlaces(cities: GlobalCitiesArtifact | null, transfers: RegionalTransferReport[]): LabPlace[] {
  const rif = transfers.find((r) => r.region.id === RIF_ID)
  const region = rif ? rifPlace(rif) : null
  // The older V1 archive has ambiguous January rates, so its cities are not offered here.
  const list = cities?.monthlyVersion === 2 ? cities.cities.filter(hasRegularDetections).map(cityPlace) : []
  return [...(region ? [region] : []), ...list.sort((a, b) => a.name.localeCompare(b.name))]
}
