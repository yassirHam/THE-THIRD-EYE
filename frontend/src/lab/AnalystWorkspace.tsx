import { useState } from 'react'
import { analyzeBytes, CSV_HEADER, gaps, LIMITS, MAX_BYTES, METHOD, MODEL_NOTE, RATE_UNIT, sampleCsv, type Analysis } from './analystCsv'
import { evidenceReport } from './analystReport'
import './analyst.css'

function download(name: string, text: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function Ledger({ data }: { data: Analysis }) {
  const count = data.months.filter(m => m.eligible).length
  return (
    <section aria-label="Daily count analysis" className="csv-audit__results">
      <div className="csv-audit__head">
        <div>
          <span className="csv-audit__kicker">{data.example ? 'Synthetic demonstration' : 'User data · origin unverified'}</span>
          <h3>{data.region}</h3>
          <p>{data.rows} sensor-day rows · {data.footprint.toLocaleString('en-US')} declared footprint cells</p>
        </div>
        <button className="chip" type="button" onClick={() => download('third-eye-evidence.html', evidenceReport(data), 'text/html')}>Download HTML report</button>
      </div>
      <p>For PDF, open the downloaded report and choose Print → Save as PDF. The report includes the region label and monthly aggregates.</p>
      <p className="csv-audit__scope"><strong>{count} of {data.months.length} months paired.</strong> {MODEL_NOTE}</p>
      <h4>Monthly coverage ledger</h4>
      <p>Rates are {RATE_UNIT}. Each rate uses 1,000 × sum(D) / sum(O). Pairing requires both sensors every day, full processing and positive monthly usable totals.</p>
      <p>Incomplete rates reflect available days only. Missing days are never filled. Even with complete files, sensor coverage may differ and clouds can bias the sample.</p>
      {data.months.map(m => (
        <article key={m.ym}>
          <h5>{m.ym} <span className={m.eligible ? 'paired' : ''}>{m.eligible ? 'Paired raw rates' : 'Comparison withheld'}</span></h5>
          <div className="csv-audit__sensors">
            {m.totals.map(r => (
              <div key={r.sensor}>
                <b>{r.sensor === 'MYD14A1.061' ? 'Aqua' : 'Suomi NPP VIIRS'}</b>
                <strong>{r.rate?.toFixed(6) ?? 'Unavailable'}</strong>
                <p>{r.supplied}/{m.days} days supplied</p>
                {r.supplied > 0 && <p>D {r.d.toLocaleString('en-US')} · O {r.o.toLocaleString('en-US')} · P {r.p.toLocaleString('en-US')}</p>}
                <p>{gaps(r)}</p>
              </div>
            ))}
          </div>
        </article>
      ))}
      <p>{METHOD} · Input SHA-256</p><code>{data.sha256}</code>
    </section>
  )
}

export default function AnalystWorkspace() {
  const [data, setData] = useState<Analysis | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const analyze = async (file?: File) => {
    setData(null)
    setError('')
    setBusy(true)
    try {
      if (file && file.size > MAX_BYTES) throw Error('Choose a CSV up to 2 MB.')
      const bytes = file ? await file.arrayBuffer() : new TextEncoder().encode(sampleCsv()).buffer
      setData(await analyzeBytes(bytes))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the file. Try the sample CSV.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="csv-audit" aria-labelledby="csv-title">
      <div className="csv-audit__head">
        <div>
          <span className="csv-audit__kicker">Research Lab · Daily observations</span>
          <h2 id="csv-title">Analyze CSV</h2>
        </div>
        <span className="csv-audit__privacy">Local processing only</span>
      </div>
      <p>Compare raw Aqua and VIIRS rates for one footprint and see which months have complete coverage. Your file stays in this tab. Leaving this view clears the analysis.</p>
      <div className="csv-audit__input">
        <label htmlFor="daily-csv">Choose a UTF-8 CSV · up to 2 MB</label>
        <input type="file" accept=".csv,text/csv" id="daily-csv" disabled={busy} aria-describedby="csv-help" onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void analyze(file)
        }} />
        <div className="csv-audit__actions">
          <button type="button" className="chip" disabled={busy} onClick={() => void analyze()}>Try synthetic sample</button>
          <button type="button" className="chip chip--quiet" onClick={() => download('daily-template.csv', CSV_HEADER + '\r\n')}>Download template</button>
          <button type="button" className="chip chip--quiet" onClick={() => download('daily-sample.csv', sampleCsv())}>Download sample</button>
          {(data || error) && <button type="button" className="chip chip--quiet" onClick={() => { setData(null); setError('') }}>Clear</button>}
        </div>
      </div>
      <details>
        <summary id="csv-help">Required columns and measurement assumptions</summary>
        <code>{CSV_HEADER}</code>
        <p>Use this header and one record per UTC day per sensor, up to 11,000 rows. Use YYYY-MM-DD, {LIMITS}. Keep one region label and the same positive footprint cell count. Quote labels containing commas.</p>
        <p>Use MYD14A1.061 for Aqua or VNP14A1.002 for Suomi NPP VIIRS, with the exact unit <code>cell-days</code>. Use the same 1 km land grid for both products.</p>
        <p>Enter whole counts with 0 ≤ D ≤ O ≤ P ≤ footprint. D counts fire detections on land (FireMask 7–9), O counts usable cells (5 or 7–9), and P counts processed cells. Omit missing files. A zero detection count with usable cells is a valid observation.</p>
      </details>
      <div role="status" aria-live="polite">{busy ? 'Checking daily records…' : data ? `Analyzed ${data.rows} rows across ${data.months.length} months.` : ''}</div>
      {error && <p role="alert">{error}</p>}
      {data && <Ledger data={data} />}
    </section>
  )
}
