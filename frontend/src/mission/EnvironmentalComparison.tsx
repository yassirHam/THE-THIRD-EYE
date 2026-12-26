import comparison from '../content/environmentalComparison.json'
import caBurnedArea from '../content/caBurnedArea.json'
import bcBurnedArea from '../content/bcBurnedArea.json'
import './environmentalComparison.css'

const methods = {
  aqua: 'Aqua',
  raw_handover: 'Raw VIIRS',
  stage_a_point: 'Single factor',
  seasonal_ratio: 'Seasonal',
  residual_ai: 'Residual AI',
} as const

const monthName = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })

export default function EnvironmentalComparison() {
  const years = comparison.years
  return (
    <section id="res-ground" className="res-chapter env-check" aria-labelledby="environment-title">
      <header className="res-chapter__head">
        <div>
          <h2 id="environment-title" className="res-chapter__title">Independent ground fire records ({years[0]}–{years.at(-1)})</h2>
          <p className="res-chapter__lead">
            Exploratory comparison across every eligible same-calendar-month year pair, including withheld months. One recorded incident can yield many satellite detections or none.
          </p>
        </div>
      </header>
      <div className="env-check__grid">
        {comparison.regions.map((record) => {
          const example = record.examples.opposite
          const month = monthName.format(new Date(Date.UTC(example.years[0], example.month - 1, 1)))
          return (
            <article key={record.region_id} className="env-check__col">
              <div className="env-check__colhead">
                <div className="env-check__titleline">
                  <h3>{record.region}</h3>
                  <a href={record.source} target="_blank" rel="noopener noreferrer">{record.scope} <span aria-hidden="true">↗</span></a>
                </div>
                <p className="env-check__scope">
                  {record.region_id === 'GAUL-3218'
                    ? 'Satellite rate covers California; CAL FIRE counts cover the State Responsibility Area.'
                    : 'Satellite rate covers British Columbia; agency records assign each fire to its ignition month.'}
                </p>
              </div>
              <table>
                <caption>{record.eligible_months} eligible months · {record.paired_contrasts} contrasts</caption>
                <thead><tr><th scope="col">Rate</th><th scope="col">Same</th><th scope="col">Opposite</th><th scope="col">Unresolved</th></tr></thead>
                <tbody>
                  {(Object.keys(methods) as (keyof typeof methods)[]).map((key) => {
                    const row = record.summary[key]
                    return (
                      <tr key={key} className={key === 'residual_ai' ? 'is-hi' : ''}>
                        <th scope="row">{methods[key]}</th>
                        <td>{row.same}</td>
                        <td>{row.opposite}</td>
                        <td>{row.unresolved}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="env-check__notes">
                <p className="env-check__burned">
                  {record.region_id === 'GAUL-3218' ? (
                    <>
                      <strong>Official SRA burned area · {caBurnedArea.total_burned_acres.toLocaleString('en-US')} acres (2022–2025)</strong>
                      All VIIRS series matched SRA burned-acres direction in {caBurnedArea.summary_all.residual_ai.same}/{caBurnedArea.paired_contrasts} contrasts ({caBurnedArea.summary_peak_may_oct.residual_ai.same}/{caBurnedArea.peak_season_contrasts} peak May–Oct vs {caBurnedArea.summary_all.aqua.same}/{caBurnedArea.paired_contrasts} Aqua). Across {caBurnedArea.eligible_months} eligible months, Spearman ρ = {caBurnedArea.spearman_vs_burned_acres.residual_ai.toFixed(4)} vs {caBurnedArea.spearman_vs_burned_acres.raw_handover.toFixed(4)} raw (SRA counts ρ = {caBurnedArea.spearman_vs_sra_counts.residual_ai.toFixed(4)}).
                    </>
                  ) : (
                    <>
                      <strong>Official burned area · {bcBurnedArea.total_burned_ha.toLocaleString('en-US', { maximumFractionDigits: 0 })} ha across {bcBurnedArea.total_fires.toLocaleString('en-US')} fires (0 nulls)</strong>
                      Peak season (May–Oct): all VIIRS series matched burned-hectare direction in {bcBurnedArea.summary_peak_may_oct.residual_ai.same}/{bcBurnedArea.peak_season_contrasts} contrasts ({bcBurnedArea.summary_all.residual_ai.same}/{bcBurnedArea.paired_contrasts} all months). Across 35 eligible months, Residual AI led Spearman rank correlation against burned hectares (ρ = {bcBurnedArea.spearman_vs_burned_ha.residual_ai.toFixed(4)} vs {bcBurnedArea.spearman_vs_burned_ha.raw_handover.toFixed(4)} raw) and ignition counts (ρ = {bcBurnedArea.spearman_vs_ignition_counts.residual_ai.toFixed(4)}).
                    </>
                  )}
                </p>
                <p className="env-check__example">
                  <strong>Divergence example · {month} {example.years[0]} → {month} {example.years[1]}</strong>
                  Recorded fires {example.count_change > 0 ? 'rose' : 'fell'} by {Math.abs(example.count_change)}; Residual AI rate {example.rate_change > 0 ? 'rose' : 'fell'} by {Math.abs(example.rate_change).toFixed(6)}.
                </p>
              </div>
            </article>
          )
        })}
      </div>
      <p className="env-check__foot">
        Rates measure detected fire cell-days per 1,000 usable land cell-days. Equal counts or rate deltas ≤ 0.000001 are unresolved. Comparisons reuse months and cannot establish model superiority or validate individual detections.
      </p>
    </section>
  )
}
