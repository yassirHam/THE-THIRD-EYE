import PageTour from '../components/PageTour'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import PlainWords from '../components/PlainWords'
import SiteHeader from '../components/SiteHeader'
import { FACTS } from '../content/facts'
import uncertaintyValidation from '../content/uncertaintyValidation.json'
import regimeHarmonizer from '../content/regimeHarmonizer.json'
import referenceDrift from '../content/referenceDrift.json'
import regimeHarmonizerV2 from '../content/regimeHarmonizerV2.json'
import { NASA_BRANDING_RULE, SI_USE } from '../lib/credits'
import { useT, useTextDir } from '../i18n'
import { EnglishOnly } from '../i18n/LangSelect'
import './methods.css'
import { setPageTitle } from '../content/pageTitles'

const f4 = (v: number) => v.toFixed(4)
/** One-sided 95% upper bound, in percent, on the error rate when n claims had no error. */
const zeroErrorUpperBound = (n: number) => (100 * (1 - 0.05 ** (1 / n))).toFixed(1)
const REPO = FACTS.repoUrl

type Row = { method: string; correct: number; of: number; reversals: number; missed: number; unsupported: number; withheld: number; mae: number; note?: string }

const ROWS: Row[] = [
  { method: 'Raw VIIRS handover', ...FACTS.methods.raw },
  { method: 'Single-factor calibration (a_H)', ...FACTS.methods.aH },
  { method: 'Seasonal baseline', ...FACTS.methods.seasonal },
  { method: 'a_H + uncertainty gate', ...FACTS.methods.aHGated, note: 'ablation: Residual AI with the learned residual removed' },
  { method: 'Residual AI + uncertainty gate (The Third Eye)', ...FACTS.methods.residualAI },
]

function downloadCsv(name: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => (typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v))
  const body = [header, ...rows].map((r) => r.map(esc).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([body + '\n'], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const BIBTEX = `@software{the_third_eye_2026,
  title  = {The Third Eye: auditing satellite fire detection trends},
  author = {{Parallax Zero team}},
  year   = {2026},
  url    = {${REPO}},
  note   = {Benchmark sensor_switch_benchmark.json, sha256 ${FACTS.benchmark.sha256}}
}`

const rateMethods = ['Raw VIIRS', 'Single factor', 'Seasonal ratio', 'Residual AI']
const boxes = FACTS.moroccanBoxes
const boxAverage = {
  id: 'mean',
  name: 'All calibrated boxes',
  months: boxes.reduce((n, box) => n + box.months, 0),
  errors: rateMethods.map((_, i) => boxes.reduce((n, box) => n + box.errors[i], 0) / boxes.length),
}
const scale = Math.max(1, Math.ceil(Math.max(...boxes.flatMap(box => box.errors)) * 100)) / 100

function MoroccoComparison() {
  const [selected, setSelected] = useState('mean')
  const active = boxes.find(box => box.id === selected) ?? boxAverage
  const low = Math.min(...active.errors)
  const winners = rateMethods.filter((_, i) => active.errors[i] === low)
  return (
    <figure id="morocco" className="doc__comparison" aria-labelledby="morocco-title">
      <figcaption>
        <span className="doc__kicker">Morocco · Historical V1 rates (33 months/box) · {FACTS.open.period}</span>
        <h3 id="morocco-title">Which estimate comes closest to Aqua?</h3>
        <p>Local calibration was possible in {boxes.length} of {FACTS.cities.morocco.total} boxes.
          The other {FACTS.cities.morocco.rawOnly} have raw observations only.</p>
      </figcaption>
      <label htmlFor="morocco-box">Study area</label>
      <select id="morocco-box" value={selected} onChange={event => setSelected(event.target.value)}>
        {[boxAverage, ...boxes].map(box => <option key={box.id} value={box.id}>{box.name}</option>)}
      </select>
      <div className="doc__comparison-meta">
        <span>Mean absolute error &middot; lower is better</span>
        <span>Scale 0 to {scale.toFixed(2)}</span>
      </div>
      <ul aria-label="Error by method">
        {active.errors.map((value, i) => (
          <li key={rateMethods[i]} className={value === low ? 'is-low' : undefined}>
            <span>{rateMethods[i]}</span>
            <span className="doc__bar" aria-hidden="true"><i style={{ width: (100 * value / scale) + '%' }} /></span>
            <span>{value.toFixed(6)}</span>
          </li>
        ))}
      </ul>
      <p role="status" aria-atomic="true"><b>{winners.join(' and ')}</b> {winners.length === 1 ? 'has' : 'share'} the lowest error
        {selected === 'mean' ? ' across ' + active.months + ' eligible box-months, weighting each box equally.'
          : ' in ' + active.name + ' across ' + active.months + ' eligible months.'}</p>
      <p className="doc__comparison-note">Errors use fire cell-days per 1,000 usable land cell-days (historical V1, 33 months/box).
        V2 monthly update ({regimeHarmonizerV2.morocco_7.total_eligible_months / regimeHarmonizerV2.morocco_7.n_geographies} months/box, {regimeHarmonizerV2.morocco_7.total_eligible_months} total): Raw {regimeHarmonizerV2.morocco_7.month_weighted_mae.raw.toFixed(6)} vs Residual AI {regimeHarmonizerV2.morocco_7.month_weighted_mae.residual_ai.toFixed(6)} (Tetouan 0.027732).
        These results measure agreement with Aqua in selected areas. They cannot establish national wildfire trends.</p>
    </figure>
  )
}

const folds = () => [...document.querySelectorAll<HTMLDetailsElement>('.doc__fold')]

/** Opens the folded part that holds this anchor, then goes to it. */
function openAt(id: string) {
  const target = document.getElementById(id)
  const fold = target?.closest('details')
  if (fold) fold.open = true
  target?.scrollIntoView()
}

/** One part of the full text. Closed at first; its anchor, the contents list and printing open it. */
function Fold({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return (
    <details id={id} className="doc__section doc__fold">
      <summary><h2>{title}</h2></summary>
      {children}
    </details>
  )
}

/** The whole method in seven short answers. Every number comes from the published results. */
function InShort() {
  const t = useT()
  const o = FACTS.open
  const s = FACTS.sealed
  const v2 = regimeHarmonizerV2.cities
  const items: [string, string][] = [
    ['The question', t('In one place and one month, did fire activity rise, fall or stay the same, compared with the same month of 2016–2018? And does the answer survive the change of satellite?')],
    ['The data', t('Two NASA satellites: MODIS Aqua (since 2002) and VIIRS Suomi NPP (2012 to 2026). We count the 1 km squares that show a fire and divide by the squares seen without cloud. A hidden square is left out. It never counts as zero.')],
    ['The correction', t('VIIRS does not read on the same scale as Aqua. A small model learned the gap in 2016–2018, when both were flying. Each region has its own correction. We never copy one to another place.')],
    ['When we stay silent', t('We announce a rise or a fall only when the change is larger than a fixed margin plus the known error. Otherwise the answer is “not enough evidence”.')],
    ['The results', `${t('On {n} complete months of 2022–2025, the model gave {issued} directions. All agreed with Aqua. It stayed silent on {withheld}. Even so, the true error rate could be as high as {bound}%.', { n: o.eligible, issued: o.issued, withheld: o.withheld, bound: zeroErrorUpperBound(o.issued) })} ${t('On the sealed test of 2020–2021, run once, it gave {correct} correct directions and {wrong} wrong ones.', { correct: s.residualAI.correct, wrong: s.residualAI.reversals + s.residualAI.unsupported })}`],
    ['Where simpler methods win', t('In {raw} of the {n} city boxes we could calibrate, VIIRS without any correction is closest to Aqua. City boxes have few fires, so a correction often adds noise.', { raw: 22, n: v2.n_geographies })],
    ['The limits', t('Aqua is a reference satellite. It is not the truth on the ground. The test covers two regions and few months. Aqua now passes later in the day than before, and the effect on the results is not proven.')],
  ]
  return (
    <section id="short" className="doc__section" {...useTextDir()}>
      <h2>{t('In short')}</h2>
      <dl className="doc__short">
        {items.map(([name, text]) => <div key={name}><dt>{t(name)}</dt><dd>{text}</dd></div>)}
      </dl>
    </section>
  )
}

const DRIFT_YEARS = ['2022', '2023', '2024', '2025'] as const

function ReferenceDrift() {
  const d = referenceDrift
  const ca = d.ratio.California
  const bc = d.ratio['British Columbia']
  return (
    <Fold id="drift" title="8c. Is the reference still a fixed ruler?">
      <p>
        No. Aqua now passes later in the day. We measured the delay from the time stamps of NASA FIRMS detections.
        This is an exploratory check, made after the open results were known. It changes no score.
      </p>
      <div className="doc__tablewrap" tabIndex={0} role="region" aria-label="Aqua delay and ratio by year (scrolls sideways on small screens)">
        <table className="doc__table">
          <caption className="sr-only">Aqua overpass delay and Aqua to VIIRS ratio by year</caption>
          <thead>
            <tr><th scope="col">Year</th><th scope="col">Aqua delay, CA</th><th scope="col">Aqua delay, BC</th><th scope="col">Aqua/VIIRS, CA</th><th scope="col">CA range 2013–2019</th><th scope="col">Aqua/VIIRS, BC</th></tr>
          </thead>
          <tbody>
            {DRIFT_YEARS.map((y) => (
              <tr key={y}>
                <th scope="row">{y}</th>
                <td>+{d.overpass.California.delay_minutes[y]} min</td>
                <td>+{d.overpass['British Columbia'].delay_minutes[y]} min</td>
                <td>{ca[y].ratio.toFixed(2)}</td>
                <td>{ca[y].same_months_2013_2019.min.toFixed(2)}–{ca[y].same_months_2013_2019.max.toFixed(2)}</td>
                <td>{bc[y].ratio.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        If the delay changed what Aqua sees, the ratio should move. In California it fell. In British Columbia it rose.
        The California ranges also overlap once months are resampled. So the delay is real, and its effect on fire rates is unproven.
      </p>
      <h3>Would other choices change the answers?</h3>
      <ul>
        <li>With a change margin from 0.005 to 0.04, the method gives {d.margin['0.005'].issued}, {d.margin['0.010'].issued}, {d.margin['0.020'].issued} or {d.margin['0.040'].issued} directions. All agree with Aqua.</li>
        <li>With a margin that follows the usual activity of the month (10%, 25% or 50% of it), it gives {d.margin_relative['0.10'].issued}, {d.margin_relative['0.25'].issued} or {d.margin_relative['0.50'].issued} directions. All agree with Aqua. At 10%, it stays silent on {d.margin_relative['0.10'].clear_aqua_changes - d.margin_relative['0.10'].correct} of {d.margin_relative['0.10'].clear_aqua_changes} clear changes.</li>
        <li>With older or longer Aqua baselines in California, it gives {d.california_baseline['2003-2011'].issued} or {d.california_baseline['2012-2019'].issued} directions in place of {d.california_baseline['2016-2018 (published)'].issued}. All agree with Aqua.</li>
        <li>Always answering “fire fell” would match {d.naive_always_decrease.correct} of the {d.naive_always_decrease.clear_aqua_changes} clear changes, and be wrong on {d.naive_always_decrease.wrong} of all {FACTS.open.eligible} months.</li>
      </ul>
      <p className="doc__takeaway">
        Each answer compares one month with the same month in 2016–2018. It is a difference from those three years. It does not show a long-term trend.
      </p>
    </Fold>
  )
}

function UncertaintyValidation() {
  const rel = uncertaintyValidation.reliability
  const px = (pct: number) => 66 + (pct / 100) * 284
  const py = (pct: number) => 192 - (pct / 100) * 168
  const absPts = rel.map((r) => `${px(r.nominal_pct).toFixed(1)},${py(r.absolute_pct).toFixed(1)}`).join(' ')
  const sclPts = rel.map((r) => `${px(r.nominal_pct).toFixed(1)},${py(r.scaled_pct).toFixed(1)}`).join(' ')
  const c25 = uncertaintyValidation.conservative_2025
  const pubPct = uncertaintyValidation.published_pooled_pct
  const nestPct = uncertaintyValidation.nested_pooled_pct
  const desc = rel.map((r) => `${r.nominal_pct}% nominal: absolute ${r.absolute_pct}%, scaled ${r.scaled_pct}%`).join('; ')

  return (
    <Fold id="uncertainty" title={<>8b. Statistical uncertainty &amp; reliability validation</>}>
      <p>
        We audited the published out-of-fold error scale for temporal leakage and tested monthly quantile calibration,
        nested leave-one-year-out penalty selection, and a conservative yearly multiplier across the{' '}
        {uncertaintyValidation.months} eligible 2023–2025 open months (reserving 2022 as warmup). Every allowance is scored
        under the 80% Winkler interval score (2w + 10·max(0, |e| − w); lower is better). The fixed and published scales
        carry no nominal 80% guarantee and serve as empirical references.
      </p>

      <div className="doc__rel">
        <svg className="doc__relsvg" viewBox="0 0 390 232" role="img" aria-labelledby="rel-title rel-desc">
          <title id="rel-title">Empirical vs. nominal coverage reliability curve (54 eligible months)</title>
          <desc id="rel-desc">{desc}. Both monthly quantile calibrators fall below the ideal diagonal. Reference pooled empirical coverage: published {pubPct}%, nested LOYO {nestPct}%.</desc>
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line x1={px(0)} y1={py(v)} x2={px(100)} y2={py(v)} stroke="rgba(229,217,188,0.12)" />
              <text x={px(0) - 8} y={py(v) + 4} textAnchor="end" fill="#e5d9bc" fontSize="11">{v}%</text>
            </g>
          ))}
          <text x="14" y={py(50)} textAnchor="middle" fill="#b8b09c" fontSize="11" transform={`rotate(-90 14 ${py(50)})`}>
            Empirical coverage
          </text>
          {[0, 25, 50, 65, 80, 100].map((v) => (
            <text key={v} x={px(v)} y={py(0) + 16} textAnchor="middle" fill="#e5d9bc" fontSize="10.5">{v}%</text>
          ))}
          <text x={px(50)} y={226} textAnchor="middle" fill="#b8b09c" fontSize="11">Nominal target coverage</text>
          <line x1={px(0)} y1={py(pubPct)} x2={px(100)} y2={py(pubPct)} stroke="rgba(167,201,158,0.6)" strokeDasharray="2 3" strokeWidth="1.2" />
          <line x1={px(0)} y1={py(nestPct)} x2={px(100)} y2={py(nestPct)} stroke="rgba(196,162,216,0.55)" strokeDasharray="2 3" strokeWidth="1.2" />
          <line x1={px(0)} y1={py(0)} x2={px(100)} y2={py(100)} stroke="rgba(229,217,188,0.55)" strokeDasharray="4 4" strokeWidth="1.4" />
          <polyline fill="none" stroke="#e5a43b" strokeWidth="2.4" points={absPts} />
          <polyline fill="none" stroke="#729c9e" strokeWidth="2.4" points={sclPts} />
          {rel.map((r) => (
            <g key={r.nominal_pct}>
              <circle cx={px(r.nominal_pct)} cy={py(r.absolute_pct)} r="4" fill="#e5a43b" />
              <circle cx={px(r.nominal_pct)} cy={py(r.scaled_pct)} r="4" fill="#729c9e" />
            </g>
          ))}
        </svg>
        <p className="doc__relleg">
          <span><i style={{ borderTop: '2px dashed rgba(229,217,188,0.65)' }} /> Ideal calibration</span>
          <span><i style={{ background: '#e5a43b' }} /> Prior monthly absolute errors (33.3% / 59.3% / 72.2%)</span>
          <span><i style={{ background: '#729c9e' }} /> Prior monthly scaled errors (25.9% / 55.6% / 74.1%)</span>
          <span><i style={{ borderTop: '2px dotted rgba(167,201,158,0.85)' }} /> Published scale ({pubPct}% pooled)</span>
          <span><i style={{ borderTop: '2px dotted rgba(196,162,216,0.85)' }} /> Nested LOYO ({nestPct}% pooled)</span>
        </p>
      </div>

      <div className="doc__tablewrap" tabIndex={0} role="region" aria-label="Uncertainty validation table (scrolls sideways on small screens)">
        <table className="doc__table">
          <caption className="sr-only">Comparison of seven uncertainty allowances across 54 eligible 2023–2025 months</caption>
          <thead>
            <tr>
              <th scope="col">Allowance (2023–2025, n = {uncertaintyValidation.months})</th>
              <th scope="col">Covered</th>
              <th scope="col">Mean half-width</th>
              <th scope="col">80% interval score ↓</th>
              <th scope="col">Correct / issued</th>
            </tr>
          </thead>
          <tbody>
            {uncertaintyValidation.methods.map((m) => (
              <tr key={m.label} className={m.label.includes('Published') ? 'is-hi' : ''}>
                <th scope="row">{m.label}</th>
                <td>{m.covered} / {uncertaintyValidation.months} ({(100 * m.covered / uncertaintyValidation.months).toFixed(1)}%)</td>
                <td>{m.mean_half_width.toFixed(6)}</td>
                <td>{m.mean_interval_score.toFixed(6)}</td>
                <td>{m.correct} / {m.issued} ({m.incorrect} wrong)</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="doc__scorecard">
        <p><b>What did the audit find?</b> The published scale carries an indirect leave-one-year-out penalty selection dependency on training years. Removing it via nested selection narrows intervals slightly (0.016098 vs 0.016425) and improves the pooled 80% interval score (0.041576 vs 0.044127) with zero change in directional decisions.</p>
        <p><b>Verdict — keep the published model frozen.</b> Published coverage dipped to {c25.published_covered}/{c25.months} in 2025. Applying the standalone conservative yearly multiplier to the published scale raised 2025 coverage to {c25.candidate_covered}/{c25.months} but worsened the 2025 interval score ({c25.candidate_score.toFixed(6)} vs {c25.published_score.toFixed(6)}) and pooled score (0.045165 vs 0.044127). Combining nested selection with the conservative multiplier improved the pooled score (0.041347) and raised 2025 coverage to {c25.combined_covered}/{c25.months}, yet still slightly worsened the 2025 interval score ({c25.combined_score.toFixed(6)} vs {c25.published_score.toFixed(6)}) without improving directional accuracy. All diagnostics are retrospective and kept separate from production (<code>python -m science.methods.nested_uncertainty</code>, <code>python benchmark/monthly_uncertainty.py</code>, <code>python benchmark/uncertainty_correction.py</code>).</p>
      </div>
    </Fold>
  )
}

export default function Methods() {
  const t = useT()
  const text = useTextDir()
  const { hash } = useLocation()
  const o = FACTS.open
  const s = FACTS.sealed
  const c = FACTS.cities

  useEffect(() => {
    setPageTitle('/methods')
    document.body.classList.add('is-scroll')
    return () => document.body.classList.remove('is-scroll')
  }, [])

  useEffect(() => {
    if (!hash) return
    window.setTimeout(() => openAt(hash.slice(1)), 50)
  }, [hash])

  // Paper has no folds.
  useEffect(() => {
    const openAll = () => folds().forEach((f) => { f.open = true })
    window.addEventListener('beforeprint', openAll)
    return () => window.removeEventListener('beforeprint', openAll)
  }, [])

  return (
    <div className="doc">
      <SiteHeader active="methods" />
      <main className="doc__main" id="top">
        <PageTour tourKey="methods" onReplay={() => openAt('morocco')} steps={[
          { id: 'contents', selector: '.doc__toc', title: 'Follow the evidence', body: 'Each link opens one part of the full text. The summary above it is enough for a first visit.' },
          { id: 'comparison', selector: '#morocco-title', title: 'Check a regional result', body: 'Compare the errors for Morocco. A shorter bar means closer agreement with Aqua, which is itself a satellite reference.' },
        ]} onFinish={() => document.getElementById(hash.slice(1) || 'top')?.scrollIntoView()} />
        <div {...text}>
          <p className="doc__kicker">{t('Methods')}</p>
          <h1 className="doc__title">{t('How The Third Eye checks a fire trend')}</h1>
          <p className="doc__lead">{t('When NASA moves its fire record from MODIS Aqua to VIIRS, charts can jump even when the fires did not change. Here is how we check, in one minute. Every formula and result is below it.')}</p>
        </div>

        <InShort />

        <div {...text}>
          <PlainWords />
          <p>
            <Link className="chip" to="/passport">{t('Check a Headline')}</Link>{' '}
            <Link className="chip chip--quiet" to="/pilot">{t('Take part in the blind study')}</Link>
          </p>
        </div>

        <section id="judges" className="doc__section doc__section--hi">
          <h2>Judges: a 3-minute tour</h2>
          <ol className="doc__tour">
            <li><Link to="/story/two-eyes">Professor Orez, chapter 2</Link>: why two satellites disagree (1 minute).</li>
            <li><Link to="/passport?claim=British%20Columbia%20fire%20activity%20rose%20in%20September%202022">Trend Passport</Link>: type any sentence about a California or British Columbia month. Get a verdict, the reasons and a sentence you can defend.</li>
            <li><Link to="/mission?view=case&mode=expert&case=GAUL-826%3A2022-09">British Columbia, September 2022</Link>: raw VIIRS calls it flat; Aqua and Residual AI both see a rise in detection rate.</li>
            <li><Link to="/mission?view=results&mode=expert#counterfactual-sim">Overall score &amp; counterfactual simulator</Link>: all methods on the same {o.eligible} months, plus interactive outage &amp; k* tipping-point tests across all 96 open months.</li>
            <li><Link to="/mission?view=reproduce&mode=expert">Reproduce</Link>: commands and the benchmark hash.</li>
          </ol>
        </section>

        <header className="doc__full">
          <div {...text}><h2>{t('The full text')}</h2></div>
          <EnglishOnly />
          <p>
            <button type="button" className="chip chip--quiet" onClick={() => folds().forEach((f) => { f.open = true })}>{t('Open every part')}</button>{' '}
            <button type="button" className="chip chip--quiet" onClick={() => folds().forEach((f) => { f.open = false })}>{t('Close every part')}</button>
          </p>
        </header>
        <nav className="doc__toc" aria-label="On this page">
          {[
            ['question', 'Question and unit'], ['data', 'Data'], ['split', 'Time split'],
            ['methods', 'Methods'], ['metrics', 'Metrics'], ['results', 'Results'], ['simpler', 'Where simpler methods win'],
            ['morocco', 'Morocco'], ['sealed', 'Sealed test'], ['uncertainty', 'Uncertainty validation'], ['drift', 'Moving reference'], ['limits', 'Limits'], ['prereg', 'Fixed in advance'], ['reproduce', 'Reproduce'],
            ['cite', 'Cite and license'], ['ai', 'Use of AI'],
          ].map(([id, label]) => <a key={id} href={`#${id}`} onClick={() => openAt(id)}>{label}</a>)}
        </nav>

        <Fold id="question" title="1. Question and unit">
          <p>
            For a region and a month, did fire activity rise, fall or stay within a small margin, compared with the same month in the
            2016–2018 Aqua baseline? And can that answer survive the switch from MODIS Aqua to VIIRS?
          </p>
          <p className="doc__formula">R = 1000 · ΣD / ΣO</p>
          <ul>
            <li><b>D</b>: land cell-days with a detected fire (1 km grid cells, one per day).</li>
            <li><b>O</b>: land cell-days the satellite saw clearly (not cloud, not missing). Cloudy days are left out, never counted as zero.</li>
            <li><b>Unit</b>: {FACTS.unit}. A value of 0.04 means 4 fire-detecting cells for every 100,000 clear land observations.</li>
            <li><b>Practical margin</b> τ = ±{FACTS.practicalMargin}. A change smaller than τ counts as "within margin" (flat).</li>
            <li><b>Coverage rule</b>: a month is used only when both satellites have a daily file for every day and 100% of the area was processed. Otherwise no trend is published.</li>
          </ul>
        </Fold>

        <Fold id="data" title="2. Data">
          <ul>
            <li><b>MODIS Aqua</b>: MYD14A1, collection 6.1 (MODIS/061/MYD14A1), 1 km daily, from 2002-07-04. This is the reference scale.</li>
            <li><b>VIIRS Suomi NPP</b>: VNP14A1, collection 2 (NASA/VIIRS/002/VNP14A1), 750 m observations aggregated to a daily 1 km sinusoidal grid, 2012-01-19 to 2026-11-02. Suomi NPP data ended on November 2, 2026, so this is now a closed archive.</li>
            <li><b>Land mask.</b> We keep cells whose two lowest QA bits equal 2 (land). We exclude water, coast and the unused state.</li>
            <li><b>Fire mask.</b> Classes 7, 8 and 9 count as fire (low, nominal and high confidence). The stricter comparison uses 8 and 9. The denominator includes class 5 (clear land without fire) and classes 7–9. We exclude unprocessed, water, cloud and unknown classes 0–4 and 6.</li>
            <li><b>Matching.</b> We sum detections and usable observations separately for each sensor over the region before dividing. The date replay restricts Aqua to shared UTC dates. The common-pixel check further requires both sensors to have a usable observation in the same grid cell on the same UTC day.</li>
            <li><b>Source</b>: NASA LP DAAC, extracted with Google Earth Engine and a Colab notebook (<code>notebooks/</code> in the repository).</li>
            <li><b>Regions</b>: California (FAO GAUL level 1, code 3218) and British Columbia (GAUL 826). {FACTS.cases.total} months are scored: {FACTS.cases.california} California + {FACTS.cases.britishColumbia} British Columbia (2019 development and 2022–2025 open).</li>
            <li><b>V2 city audit.</b> Of 62 boxes, 42 were calibrated locally (35 US and 7 Moroccan), including New Orleans. The other 20 had raw observations only. No city inherits the separate regional result for the Rif and Middle Atlas.</li>
            <li><b>Historical V1 rate archive.</b> {c.total} city boxes ({c.us.total} US, {c.morocco.total} Morocco). {c.calibrated} had enough 2016–2018 overlap fires to calibrate locally ({c.us.calibrated} US + {c.morocco.calibrated} Morocco); {c.rawOnly} were raw-only ({c.us.rawOnly} US + {c.morocco.rawOnly} Morocco). No factor is copied from one place to another.</li>
            <li><b>FIRMS hotspots</b> are shown only as a separate view. They are points, not cell-days, so they never enter D, O, baselines or verdicts.</li>
          </ul>
        </Fold>

        <Fold id="split" title="3. Time split">
          <ol className="doc__timeline" aria-label="Time split">
            <li><b>2002–2011</b><span>Aqua only (no VIIRS yet)</span></li>
            <li><b>2012–2019</b><span>Both satellites overlap</span></li>
            <li><b>2016–2018</b><span>Used for fitting (a_H, Residual AI, error scale)</span></li>
            <li><b>2019</b><span>Development (inspected earlier, not used for fitting)</span></li>
            <li className="is-sealed"><b>2020–2021</b><span>Sealed test, run once (recorded {s.recordedOn})</span></li>
            <li><b>2022–2025</b><span>Open evaluation ({o.eligible} complete months)</span></li>
          </ol>
        </Fold>

        <Fold id="methods" title="4. Methods">
          <h3>Single-factor calibration (a_H)</h3>
          <p className="doc__formula">a_H = R_Aqua / R_VIIRS (pooled over 2016–2018) · R̂ = a_H · R_VIIRS</p>
          <p>One multiplier per region (California a_H ≈ 1.47, British Columbia ≈ 1.55). Raw VIIRS reads lower than Aqua on this grid, so the multiplier is above 1.</p>
          <h3>Seasonal baseline</h3>
          <p>One ratio per calendar month, fitted on the same 2016–2018 overlap.</p>
          <h3>Residual AI</h3>
          <p className="doc__formula">R̂_AI = a_H · R_VIIRS + f(x)</p>
          <p>
            f is a ridge regression that learns what a_H leaves behind. Inputs are only things known at use time: the VIIRS rate, first and
            second seasonal harmonics (alone and multiplied by the VIIRS rate), and the clear-sky usable fraction. The ridge strength is chosen by
            leave-one-year-out cross-validation on 2016–2018 (California λ = 250, British Columbia λ = 100).
          </p>
          <h3>Uncertainty gate</h3>
          <p className="doc__formula">publish a direction only if |Δ| &gt; τ + z·σ   (τ = {FACTS.practicalMargin}, z = 1)</p>
          <p>
            Δ is the estimated change against the baseline. σ is the out-of-fold error scale from the leave-one-year-out fits
            (a_H is recomputed inside each fold), and it grows with the fire rate and with missing coverage. If Δ sits inside the band,
            the answer is "not enough evidence".
          </p>
          <h3 id="headlines">Reading a headline</h3>
          <p>
            The Trend Passport reads English, French and Arabic with fixed word lists. It finds the place, the month and the direction; the rules above
            give the verdict. On 108 headlines kept aside, it read 61 of 63 correctly (12 before) and made no wrong reading, where a small learned
            classifier made at least 27. We wrote these headlines ourselves, so real press is harder.{' '}
            <a href={`${REPO}/blob/ieee/submission/benchmark/headlines/README.md`}>Test set and limits</a>.
          </p>
        </Fold>

        <Fold id="metrics" title="5. Metrics">
          <dl className="doc__defs">
            <dt>Correct direction</dt><dd>Published rise or fall that matches the Aqua-to-Aqua reference on a month where Aqua exceeds the change margin.</dd>
            <dt>Reversal</dt><dd>Published direction opposite to the reference.</dd>
            <dt>Missed change</dt><dd>An Aqua change beyond the margin the method called flat.</dd>
            <dt>Unsupported claim</dt><dd>A rise or fall published on a month where the reference stayed within the margin.</dd>
            <dt>Withheld</dt><dd>Months where the method stayed silent.</dd>
            <dt>MAE</dt><dd>Mean absolute error of the estimated rate against Aqua, in {FACTS.unit}.</dd>
            <dt>AURC</dt><dd>Mean risk over the 10 to 44 claims all four methods can issue, using trapezoidal integration. Lower is better.</dd>
            <dt>80% interval score</dt><dd>Winkler proper scoring rule for symmetric half-width w: 2w + (2/α)·max(0, |error| − w) at α = 0.20 (full width plus 10× any miss outside the band). Lower is better.</dd>
          </dl>
        </Fold>

        <Fold id="results" title={<>6. Results: open months, {o.period}</>}>
          <p>
            n = {o.eligible} complete months: {o.realTrends} with a change beyond the Aqua margin and {o.withinMargin} within the margin. Every method below sees the same months.
          </p>
          <div className="doc__tablewrap" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="doc__table">
              <caption className="sr-only">Results for every method on the same open months</caption>
              <thead>
                <tr><th scope="col">Method</th><th scope="col">Correct (of {o.realTrends})</th><th scope="col">Reversals</th><th scope="col">Missed</th><th scope="col">Unsupported (of {o.withinMargin})</th><th scope="col">Withheld</th><th scope="col">MAE, all {o.eligible}</th></tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.method} className={r.method.includes('The Third Eye') ? 'is-hi' : ''}>
                    <th scope="row">{r.method}{r.note && <small>{r.note}</small>}</th>
                    <td>{r.correct}</td><td>{r.reversals}</td><td>{r.missed}</td><td>{r.unsupported}</td><td>{r.withheld}</td><td>{f4(r.mae)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className="chip chip--quiet"
            onClick={() => downloadCsv('third-eye-open-results.csv', ['method', 'correct', 'decisive_aqua_cases', 'reversals', 'missed', 'unsupported', 'withheld', 'mae_all'], ROWS.map((r) => [r.method, r.correct, r.of, r.reversals, r.missed, r.unsupported, r.withheld, r.mae]))}
          >
            Download this table (CSV)
          </button>
          <div className="doc__scorecard">
            <p><b>What did the uncertainty check change?</b> With only the practical margin, the model issued {FACTS.marginOnly.issued} directions.
              Adding the error allowance withheld {FACTS.marginOnly.unsupported - o.unsupported} unsupported directions and {FACTS.marginOnly.correct - o.correct} that agreed with Aqua.</p>
            <p>All {o.issued} remaining directions agreed with Aqua. Zero errors in {o.issued} claims still allows a true error rate of up to {zeroErrorUpperBound(o.issued)}% (one-sided 95% bound, treating months as independent). Of the {o.withheld} months withheld overall, {o.withheldRealTrends} had a clear reference change.</p>
            <p>Residual AI had the lowest pooled rate error ({f4(FACTS.maeByRegion.residualAI.pooled_72)}).
              In California the seasonal estimate was closer to Aqua
              ({f4(FACTS.maeByRegion.seasonal['GAUL-3218'])} vs {f4(FACTS.maeByRegion.residualAI['GAUL-3218'])}).</p>
            <p>The pooled advantage over single-factor calibration survives dropping any one calendar month from both regions. Dropping all of 2022 reverses it.</p>
          </div>
        </Fold>

        <Fold id="simpler" title="7. Where simpler methods win">
          <ul>
            <li>
              <b>Same months, same coverage.</b> On the {FACTS.coverageMatchedOnAiIssued.n} months where Residual AI publishes, a_H has a slightly lower MAE
              ({f4(FACTS.coverageMatchedOnAiIssued.aH)} vs {f4(FACTS.coverageMatchedOnAiIssued.residualAI)}).
            </li>
            <li>
              <b>Risk and coverage.</b> On the open threshold sweep with zero observed errors, the gated seasonal baseline and gated raw VIIRS can each publish {FACTS.zeroErrorMaxClaims.seasonal} claims;
              Residual AI publishes {FACTS.zeroErrorMaxClaims.residualAI} and a_H {FACTS.zeroErrorMaxClaims.aHGated}. Gated raw VIIRS has the lowest AURC over 10–44 claims
              ({f4(FACTS.aurc.raw)} vs {f4(FACTS.aurc.residualAI)} for Residual AI).
            </li>
            <li>
              <b>V2 monthly city rates (and archived historical V1 baseline).</b> Across 42 calibrated V2 boxes ({regimeHarmonizerV2.cities.total_eligible_months.toLocaleString('en-US')} paired months),
              the lowest error comes from raw VIIRS in 22, single-factor a_H in 9, the seasonal baseline in 6 and Residual AI in 5
              (archived historical V1 baseline across {c.calibrated} boxes: raw VIIRS {c.lowestMaeWinners.raw}, a_H {c.lowestMaeWinners.aH}, seasonal {c.lowestMaeWinners.seasonal}, Residual AI {c.lowestMaeWinners.residualAI}).
              City boxes have few fires, so calibration often adds noise.
            </li>
            <li>
              <b>Choosing which 3 missing days to recover.</b> Over {FACTS.repairSelectors.trials} equal-budget trials, the model-assisted uncertainty-spread rule had the highest net score
              (net gain +{FACTS.repairSelectors.uncertaintySpreadNetGain}). The boundary-impact selector (+{FACTS.repairSelectors.aiSelectorNetGain}) tied random choice (+{FACTS.repairSelectors.randomNetGain}). Six days still lack observations after retrieval, so the public calendar would withhold these simulated decisions.
            </li>
          </ul>
          <h3>V2 city directions · 2022–2025</h3>
          <p>On 1,571 paired months in 42 calibrated boxes, raw VIIRS matched Aqua on 556 of 745 issued directions (74.6%). Residual AI matched 517 of 722 (71.6%). In 20 separate raw-only boxes, VIIRS matched 55 of 90 issued directions across 727 paired months. The city comparison uses a fixed margin of ±0.01 fire cell-days per 1,000 usable land cell-days. Two experimental retrospective city uncertainty filters (prior-years agreement and a training-only 80% discrepancy allowance; <code>docs/CITY_UNCERTAINTY.md</code>) were tested on V2, and neither eliminates false claims or directional reversals on small city boxes, so no city uncertainty gate is deployed. <Link to="/lab?mode=expert&tab=evidence#reliability-lab">Open Interactive Reliability &amp; Conformal Lab →</Link></p>
          <MoroccoComparison />
          <p className="doc__takeaway">
            In the historical V1 Moroccan sample, leaving out Kenitra changes the lowest average error from raw VIIRS to Residual AI. That sensitivity makes local checks important before applying a correction elsewhere.
          </p>
          <h3>V2 study · When VIIRS records zero detections</h3>
          <p>
            VIIRS recorded zero in {regimeHarmonizerV2.zero_detection_audit.city_zero_viirs_box_months.toLocaleString('en-US')} of {regimeHarmonizerV2.cities.total_eligible_months.toLocaleString('en-US')} eligible V2 city box-months.
            Aqua still recorded detections in <b>{regimeHarmonizerV2.zero_detection_audit.zero_viirs_by_aqua.aqua_positive.months}</b> of those months.
            Forcing the estimate to zero reduced average error in {regimeHarmonizerV2.zero_detection_audit.cities_improved_by_zero_gate} of {regimeHarmonizerV2.cities.n_geographies} boxes overall,
            but increased error in {regimeHarmonizerV2.zero_detection_audit.zero_viirs_by_aqua.aqua_positive.worse} of those disagreements
            (archived historical V1 baseline across {regimeHarmonizer.cities_41.n_geographies} boxes: {regimeHarmonizer.zero_detection_audit.city_zero_viirs_box_months} of {regimeHarmonizer.cities_41.total_eligible_months.toLocaleString('en-US')} zero-VIIRS months, {regimeHarmonizer.zero_detection_audit.zero_viirs_by_aqua.aqua_positive.months} Aqua-positive, {regimeHarmonizer.zero_detection_audit.zero_viirs_by_aqua.aqua_positive.worse} worse).
          </p>
          <h3>Does switching methods by location help?</h3>
          <p>
            After examining the open results, we tried a rule based on the 2016–2018 calibration factor and its variation across training folds.
            In V2, it selected the zero-adjusted model for both regions and {regimeHarmonizerV2.cities.selected_for_ai_count} cities (Detroit, Fresno and Sacramento).
            Across all {regimeHarmonizerV2.cities.n_geographies} calibrated boxes, raw VIIRS had a mean absolute error of {regimeHarmonizerV2.cities.month_weighted_mae.raw.toFixed(6)} versus {regimeHarmonizerV2.cities.month_weighted_mae.regime_adaptive.toFixed(6)} for the adaptive rule
            (archived historical V1 across {regimeHarmonizer.cities_41.n_geographies} boxes: {regimeHarmonizer.cities_41.month_weighted_mae.raw.toFixed(6)} vs {regimeHarmonizer.cities_41.month_weighted_mae.regime_adaptive.toFixed(6)}).
          </p>
          <p className="doc__takeaway">
            Across the {regimeHarmonizerV2.all_geographies.total_eligible_months.toLocaleString('en-US')} eligible V2 geography-months ({regimeHarmonizerV2.all_geographies.n_geographies} geographies),
            keeping raw city estimates and applying Residual AI only to California and British Columbia gave the lowest error among these comparisons
            (<b>{regimeHarmonizerV2.all_geographies.month_weighted_mae.raw_cities_regional_residual_ai.toFixed(6)}</b> vs {regimeHarmonizerV2.all_geographies.month_weighted_mae.regime_adaptive.toFixed(6)} for the adaptive rule;
            archived historical V1 across {regimeHarmonizer.all_43.n_geographies} geographies / {regimeHarmonizer.all_43.total_eligible_months.toLocaleString('en-US')} months: {regimeHarmonizer.all_43.month_weighted_mae.raw_cities_regional_residual_ai.toFixed(6)} vs {regimeHarmonizer.all_43.month_weighted_mae.regime_adaptive.toFixed(6)}).
            These retrospective results leave the published models unchanged.
          </p>
        </Fold>

        <Fold id="sealed" title={<>8. Sealed test, {s.period}</>}>
          <p>
            The {s.period} months were kept out of every fit and choice, then scored once. The run is recorded in
            <code> eval/sealed_2020_2021/sealed_manifest.json</code> (commit {s.recordCommit}, {s.recordedOn}; case list sha256 <code>{s.casesSha256.slice(0, 12)}…</code>).
          </p>
          <ul>
            <li>n = {s.months} eligible months, {s.realTrends} with a change beyond the Aqua margin.</li>
            <li>Residual AI + gate: {s.residualAI.correct} correct directions, {s.residualAI.reversals} reversals, {s.residualAI.unsupported} unsupported claims. MAE {f4(s.residualAI.mae)}. By the same bound, the true error rate could be as high as {zeroErrorUpperBound(s.residualAI.correct)}%.</li>
            <li>a_H + gate: {s.aHGated.correct} correct directions, {s.aHGated.reversals} reversals, {s.aHGated.unsupported} unsupported. MAE {f4(s.aHGated.mae)}.</li>
            <li>Stage A finite audit: {s.stageAAudit.correct} correct directions but {s.stageAAudit.unsupported} unsupported claims.</li>
          </ul>
          <p>
            Residual AI's rate error is {s.maeImprovementVsAHPct}% lower than a_H on the sealed months. It does not publish more correct directions
            ({s.residualAI.correct} vs {s.aHGated.correct}). The benchmark file was generated on {FACTS.benchmark.generatedAt?.slice(0, 10)}, before this run, so its
            internal status field still reads "{s.benchmarkStatusField}".
          </p>
        </Fold>

        <UncertaintyValidation />
        <ReferenceDrift />

        <Fold id="limits" title="9. Limits">
          <ul>
            <li>Aqua is a reference satellite, not ground truth. Agreement with Aqua shows consistency between sensors, not what burned on the ground.</li>
            <li>Clouds and missing observations can coincide with different fire conditions. Dividing by usable observations cannot remove that bias.</li>
            <li>Exploratory comparisons against external incident counts (CAL FIRE SRA across 45 California contrasts and BC Wildfire Service across 7,173 fires / 41 contrasts) appear in <Link to="/mission?view=results">Results</Link> and show no ordering advantage for the learned correction. Fire perimeter polygons, burned-area validation, and external coverage remain unverified.</li>
            <li>The out-of-fold error scale is estimated from three training years; it cannot cover every source of error.</li>
            <li>Aqua's overpass has drifted later since July 2021. All open months fall inside that drift, while the factors were learned before it. We measured the delay, but <a href="#drift">its effect on the comparison is unproven</a>.</li>
            <li>Suomi NPP data ended on November 2, 2026. NOAA-20 is a separate platform and inherits nothing.</li>
            <li>The sample is small: {o.eligible} open months and {s.months} sealed months in two regions.</li>
            <li>Northern Australia was tested as a transfer pilot: only {FACTS.australia.eligible} of {FACTS.australia.total} months were eligible, below the minimum of {FACTS.australia.required}, so no scores were opened.</li>
            <li>2019 was inspected by an earlier release, so it is reported as development data only.</li>
          </ul>
        </Fold>

        <Fold id="prereg" title="10. Fixed in advance">
          <ul>
            <li>Practical margin τ = {FACTS.practicalMargin}, gate width z = 1, and the coverage rule (every daily file, 100% processed area).</li>
            <li>The {s.period} sealed window, excluded from fitting, tuning and model choice.</li>
            <li>For the Australia transfer pilot: at least {FACTS.australia.required} eligible months across at least 3 years, 26 complete training weeks per year (<code>benchmark/regional_transfer_protocol.json</code>, pinned to base commit b6f268f).</li>
          </ul>
          <p>The timestamps are the Git commit history. There is no external registration (for example OSF) yet.</p>
        </Fold>

        <Fold id="reproduce" title="11. Reproduce">
          <pre className="doc__code" tabIndex={0}><code>{`git clone ${REPO}.git
cd THE-THIRD-EYE
python benchmark/run_benchmark.py --split eligible_paired_2022_2025
python benchmark/run_risk_coverage.py
python benchmark/run_equal_budget_repair.py`}</code></pre>
          <p>
            Check the result against <code>{FACTS.benchmark.file}</code>, sha256 <code className="doc__hash">{FACTS.benchmark.sha256}</code>.
            The same file is served by this site, so the static API is <a href={`/${FACTS.benchmark.file}`}>/{FACTS.benchmark.file}</a>.
          </p>
        </Fold>

        <Fold id="cite" title="12. Cite and license">
          <p>Code: <a href={REPO}>{REPO.replace('https://', '')}</a>. Code is released under the MIT License (see <code>LICENSE</code>). Derived data and figures: CC BY 4.0. A Zenodo DOI is not minted yet.</p>
          <pre className="doc__code" tabIndex={0}><code>{BIBTEX}</code></pre>
        </Fold>

        <Fold id="ai" title="13. Use of AI">
          <ul>{SI_USE.map((u) => <li key={u.what}><b>{u.what}:</b> {u.how}</li>)}</ul>
          <p>{NASA_BRANDING_RULE}</p>
          <p>Questions or corrections: open an issue on <a href={`${REPO}/issues`}>GitHub</a>.</p>
        </Fold>

        <p className="doc__back"><a href="#top">Back to top ↑</a></p>
      </main>
    </div>
  )
}
