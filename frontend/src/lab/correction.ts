import type { SensorSwitchBenchmark } from '../mission/benchmarkLoader'

/** One complete month: Aqua, VIIRS as observed, and VIIRS after the local AI correction. Published values only. */
export type CorrectionMonth = { period: string; aqua: number; viirs: number; corrected: number }

export type CorrectionSummary = { months: number; before: number; after: number; closer: number; farther: number }

/** Mean absolute gap to Aqua, before and after. This is the published rate MAE of each method. */
export function summarize(months: CorrectionMonth[]): CorrectionSummary {
  const gaps = months.map((m) => [Math.abs(m.viirs - m.aqua), Math.abs(m.corrected - m.aqua)])
  const mean = (i: 0 | 1) => gaps.reduce((sum, gap) => sum + gap[i], 0) / months.length
  return {
    months: months.length, before: mean(0), after: mean(1),
    closer: gaps.filter(([b, a]) => a < b).length, farther: gaps.filter(([b, a]) => a > b).length,
  }
}

export function percentChange({ before, after }: Pick<CorrectionSummary, 'before' | 'after'>): string {
  const change = Math.round(100 * (after / before - 1))
  return change < 0 ? `−${-change}%` : `+${change}%`
}

/** Open 2022–2025 months of California or British Columbia. Sealed years are not in this file. */
export function benchmarkMonths(bench: SensorSwitchBenchmark | null, regionId: string): CorrectionMonth[] {
  return (bench?.cases ?? []).flatMap((c) => {
    const aqua = c.observations.aqua_target_rate
    const corrected = c.predictions.residual_ai.target_rate
    return c.region_id === regionId && c.split === 'open_applicability_2022_2025' && c.paired_comparison_eligible && aqua !== null && corrected !== undefined
      ? [{ period: `${c.year}-${String(c.month).padStart(2, '0')}`, aqua, viirs: c.observations.viirs_target_rate, corrected }]
      : []
  })
}
