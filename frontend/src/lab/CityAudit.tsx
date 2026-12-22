import type { CityAuditRow, CityAuditSummary, DirectionResult } from './globalCitiesLoader'
import './cityAudit.css'

function Scores({ directions, rates }: { directions: CityAuditRow['direction'], rates: CityAuditRow['rate_mae'] }) {
  const row = (name: string, result: DirectionResult, error: number | null) => (
    <tr>
      <th scope="row">{name}</th>
      <td>{error?.toFixed(5) ?? '—'}</td>
      <td>{result.issued}/{result.n}</td>
      <td>{result.issued ? `${result.correct_issued}/${result.issued} (${(100 * result.correct_issued / result.issued).toFixed(1)}%)` : 'No calls'}</td>
    </tr>
  )
  return (
    <table aria-label={directions.residual_ai ? 'Calibrated box comparison' : 'Raw-only box comparison'}>
      <thead><tr><th>Method</th><th>Rate MAE</th><th>Issued / paired</th><th>Correct / issued</th></tr></thead>
      <tbody>
        {row('Raw VIIRS', directions.raw_handover, rates.raw_handover)}
        {directions.stage_a_point && row('Single factor', directions.stage_a_point, rates.stage_a_point)}
        {directions.residual_ai && row('Residual AI', directions.residual_ai, rates.residual_ai)}
      </tbody>
    </table>
  )
}

const limits = 'Directions compare each month with the same 2016–2018 Aqua calendar month. Only changes beyond ±0.01 count as issued. This margin and rate MAE use fire cell-days per 1,000 usable land cell-days. No city uncertainty gate has been validated.'

export function CityScores({ audit }: { audit: CityAuditRow }) {
  return <div className="city-audit">
    <strong>V2 city audit · {audit.n_paired_eligible}/48 paired months</strong>
    <Scores directions={audit.direction} rates={audit.rate_mae} />
    <p>{limits}</p>
  </div>
}

export function CityComparison({ summary }: { summary: CityAuditSummary }) {
  return <details className="city-audit">
    <summary>V2 direction audit · {summary.n_calibrated} locally calibrated and {summary.n_raw_only} raw-only boxes</summary>
    <p>Across 2022–2025, {summary.n_paired_eligible} city-months met coverage requirements and {summary.n_unpaired_withheld} were excluded. {limits}</p>
    <strong>Calibrated boxes · matched months</strong>
    <Scores directions={summary.direction} rates={summary.rate_mae} />
    <strong>Raw-only boxes · separate sample</strong>
    <Scores directions={summary.raw_only_direction} rates={{ ...summary.rate_mae, raw_handover: summary.raw_only_mae }} />
    <p>Mean absolute error (MAE) weights each box equally. Direction counts pool months. The seasonal model has a rate score only ({summary.rate_mae.seasonal_ratio?.toFixed(5)} on calibrated boxes). Regional results do not transfer to individual cities.</p>
  </details>
}
