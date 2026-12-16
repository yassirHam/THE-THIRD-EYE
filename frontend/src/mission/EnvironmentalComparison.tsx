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
    <section className="ms__card env-check" aria-labelledby="environment-title">
      <header>
        <span className="ms__kicker">Independent fire records · {years[0]}–{years.at(-1)} · Exploratory</span>
        <h2 id="environment-title" className="ms__title">Did satellite rates and fire counts move together?</h2>
      </header>
      <p>We compared the same calendar month across each eligible pair of years. We used all paired rate estimates, including months when the model withheld a trend. One recorded fire can produce many satellite detections or none.</p>
      <div className="env-check__grid">
        {comparison.regions.map(record => {
          const example = record.examples.opposite
          const month = monthName.format(new Date(Date.UTC(example.years[0], example.month - 1, 1)))
          return (
            <article key={record.region_id}>
              <h3>{record.region}</h3>
              <a href={record.source} target="_blank" rel="noopener noreferrer">{record.scope} <span aria-hidden="true">↗</span></a>
              <p>{record.region_id === 'GAUL-3218'
                ? 'The satellite rate covers the state. CAL FIRE counts here cover only the State Responsibility Area.'
                : 'The satellite rate covers the province. The incident record assigns each fire to its ignition month.'}</p>
              <table>
                <caption>{record.eligible_months} eligible months · {record.paired_contrasts} comparisons</caption>
                <thead><tr><th scope="col">Rate</th><th scope="col">Same</th><th scope="col">Opposite</th><th scope="col">Unresolved</th></tr></thead>
                <tbody>
                  {(Object.keys(methods) as (keyof typeof methods)[]).map(key => {
                    const row = record.summary[key]
                    return <tr key={key}><th scope="row">{methods[key]}</th><td>{row.same}</td><td>{row.opposite}</td><td>{row.unresolved}</td></tr>
                  })}
                </tbody>
              </table>
              <p className="env-check__example">
                <strong>{month} {example.years[0]} to {month} {example.years[1]}</strong>
                Recorded fires {example.count_change > 0 ? 'rose' : 'fell'} by {Math.abs(example.count_change)}.
                The Residual AI rate {example.rate_change > 0 ? 'rose' : 'fell'} by {Math.abs(example.rate_change).toFixed(6)}.
              </p>
              {record.region_id === 'GAUL-3218' && (
                <p className="env-check__burned">
                  <strong>Official SRA burned area ({caBurnedArea.total_burned_acres.toLocaleString()} acres across 2022–2025)</strong>
                  All VIIRS series matched SRA burned-acres direction in {caBurnedArea.summary_all.residual_ai.same}/{caBurnedArea.paired_contrasts} contrasts ({caBurnedArea.summary_peak_may_oct.residual_ai.same}/{caBurnedArea.peak_season_contrasts} peak May–Oct vs {caBurnedArea.summary_all.aqua.same}/{caBurnedArea.paired_contrasts} Aqua). Across {caBurnedArea.eligible_months} eligible months, Spearman rank correlation is comparable across methods (Residual AI ρ = {caBurnedArea.spearman_vs_burned_acres.residual_ai.toFixed(4)} vs {caBurnedArea.spearman_vs_burned_acres.raw_handover.toFixed(4)} raw; SRA counts ρ = {caBurnedArea.spearman_vs_sra_counts.residual_ai.toFixed(4)}).
                </p>
              )}
              {record.region_id === 'GAUL-826' && (
                <p className="env-check__burned">
                  <strong>Official burned area ({bcBurnedArea.total_burned_ha.toLocaleString(undefined, { maximumFractionDigits: 0 })} ha across {bcBurnedArea.total_fires.toLocaleString()} fires, 0 nulls)</strong>
                  Peak season (May–Oct): all VIIRS series matched burned-hectare direction in {bcBurnedArea.summary_peak_may_oct.residual_ai.same}/{bcBurnedArea.peak_season_contrasts} contrasts ({bcBurnedArea.summary_all.residual_ai.same}/{bcBurnedArea.paired_contrasts} across all months; ignition-month attribution splits multi-month fires). Across 35 eligible months, Residual AI had the highest Spearman rank correlation against both burned hectares (ρ = {bcBurnedArea.spearman_vs_burned_ha.residual_ai.toFixed(4)} vs {bcBurnedArea.spearman_vs_burned_ha.raw_handover.toFixed(4)} raw) and ignition counts (ρ = {bcBurnedArea.spearman_vs_ignition_counts.residual_ai.toFixed(4)}).
                </p>
              )}
            </article>
          )
        })}
      </div>
      <p>Rates measure detected fire cell-days per 1,000 usable land cell-days. Equal counts or rate changes of at most 0.000001 in either direction are unresolved. Comparisons reuse months. These counts cannot establish model superiority or validate individual fire detections.</p>
    </section>
  )
}
