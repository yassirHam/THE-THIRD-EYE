import { useState } from 'react'
import { percentChange, summarize, type CorrectionMonth } from './correction'
import { MONTH_SHORT, formatValue } from './view'

const W = 960
const H = 260
const M = { l: 52, r: 12, t: 14, b: 30 }
const label = (ym: string) => `${MONTH_SHORT[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

/** Does the correction bring VIIRS closer to Aqua? Complete months only: a month with a missing day is left out. */
export default function BeforeAfter({ months, name, year }: { months: CorrectionMonth[]; name: string; year: 'all' | number }) {
  const [active, setActive] = useState<string | undefined>()
  const shown = year === 'all' ? months : months.filter((m) => m.period.startsWith(String(year)))
  if (!months.length) return null
  const total = summarize(months)
  const same = total.months - total.closer - total.farther
  const top = Math.max(...shown.flatMap((m) => [m.aqua, m.viirs, m.corrected])) || 1
  const slot = (W - M.l - M.r) / Math.max(1, shown.length)
  const base = H - M.b
  const y = (v: number) => base - (v / top) * (base - M.t)
  const current = shown.find((m) => m.period === active)

  return (
    <section className="wb__ba" aria-labelledby="before-after-title">
      <h3 id="before-after-title">Before and after correction</h3>
      <p>
        Average gap between VIIRS and Aqua: <strong>{formatValue(total.before)}</strong> before, <strong>{formatValue(total.after)}</strong> after
        ({percentChange(total)}). VIIRS moved closer to Aqua in {total.closer} of {total.months} complete months and farther in {total.farther}{same ? `; ${same} did not change` : ''}.
      </p>
      {shown.length > 0 ? (
        <figure className="wb__chart">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: Aqua, VIIRS before correction and VIIRS after correction for ${shown.length} complete months. The values are in the table below.`}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              setActive(shown[Math.floor((((e.clientX - box.left) / box.width) * W - M.l) / slot)]?.period)
            }}
            onPointerLeave={() => setActive(undefined)}>
            {[0, 0.5, 1].map((f) => <g key={f} className="wb__tick"><line x1={M.l} x2={W - M.r} y1={y(f * top)} y2={y(f * top)} /><text x={M.l - 8} y={y(f * top) + 4} textAnchor="end">{Number((f * top).toPrecision(2))}</text></g>)}
            {shown.map((m, i) => {
              const x = M.l + i * slot + slot / 2
              return (
                <g key={m.period}>
                  {m.period === active && <rect x={x - slot / 2} y={M.t} width={slot} height={base - M.t} className="wb__focus" />}
                  <rect x={x - slot * 0.32} y={y(m.aqua)} width={slot * 0.64} height={Math.max(1, base - y(m.aqua))} className="wb__baaqua" />
                  <line x1={x} x2={x} y1={y(m.viirs)} y2={y(m.corrected)} className="wb__balink" />
                  <circle cx={x} cy={y(m.viirs)} r="5" className="wb__baraw" />
                  <circle cx={x} cy={y(m.corrected)} r="4.5" className="wb__bafixed" />
                </g>
              )
            })}
            <line x1={M.l} x2={W - M.r} y1={base} y2={base} className="wb__axis" />
            {shown.map((m, i) => (i === 0 || m.period.slice(0, 4) !== shown[i - 1].period.slice(0, 4))
              && <text key={m.period} x={M.l + i * slot} y={H - 8} className="wb__xlabel">{label(m.period)}</text>)}
          </svg>
          <p className="wb__readout">{current
            ? `${label(current.period)}: Aqua ${formatValue(current.aqua)}, VIIRS ${formatValue(current.viirs)} before, ${formatValue(current.corrected)} after`
            : 'A good correction puts the light dot at the top of the amber bar.'}</p>
          <ul className="wb__legend" aria-label="Before and after legend">
            <li><i className="wb__key wb__key--aqua" aria-hidden="true" />Aqua, the reference</li>
            <li><i className="wb__key wb__key--raw" aria-hidden="true" />VIIRS before</li>
            <li><i className="wb__key wb__key--fixed" aria-hidden="true" />VIIRS after</li>
          </ul>
        </figure>
      ) : <p>No complete month in {year}. The before and after view needs every daily file from both satellites.</p>}
      <details>
        <summary>Values and limits</summary>
        <p>The correction was learned on 2016–2018 for this place only. These results describe 2022–2025 and do not promise the same for later months. Aqua is a reference satellite, not a count of real fires. Unit: detected fire cell-days per 1,000 usable land cell-days.</p>
        <div className="lab__table-wrap" role="region" aria-label="Before and after values" tabIndex={0}>
          <table className="lab__table">
            <thead><tr><th scope="col">Month</th><th scope="col">Aqua</th><th scope="col">VIIRS before</th><th scope="col">VIIRS after</th></tr></thead>
            <tbody>{shown.map((m) => <tr key={m.period}><th scope="row">{label(m.period)}</th><td>{formatValue(m.aqua)}</td><td>{formatValue(m.viirs)}</td><td>{formatValue(m.corrected)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
