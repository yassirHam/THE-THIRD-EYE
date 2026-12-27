import type { BenchmarkCase } from './benchmarkLoader'

export type MonthOption = {
  id: string
  region: string
  year: number
  month: number
  complete: boolean
  details?: string
  /** The numbers behind `details`, for translated pages. */
  files?: { n: number; a: number; v: number }
  rawMismatch?: boolean
}

export function benchmarkMonth(c: BenchmarkCase, mode: 'expert' | 'guided'): MonthOption {
  const coverage = c.coverage_check
  return {
    id: c.case_id, region: c.region_name, year: c.year, month: c.month,
    complete: c.paired_comparison_eligible,
    rawMismatch: mode === 'expert' && c.flags.raw_wrong_direction,
    files: { n: coverage.days_in_period, a: coverage.aqua_days_with_file, v: coverage.viirs_days_with_file },
    details: `Files in ${coverage.days_in_period} days · Aqua ${coverage.aqua_days_with_file} · VIIRS ${coverage.viirs_days_with_file}`,
  }
}
