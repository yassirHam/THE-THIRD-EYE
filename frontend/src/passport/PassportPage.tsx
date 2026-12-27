import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PageTour from '../components/PageTour'
import { useLang } from '../i18n'
import SiteHeader from '../components/SiteHeader'
import { FACTS } from '../content/facts'
import { setPageTitle } from '../content/pageTitles'
import referenceDrift from '../content/referenceDrift.json'
import { evaluateBriefingClaim, loadBenchmark, type SensorSwitchBenchmark } from '../mission/benchmarkLoader'
import type { Refusal } from '../mission/headline'
import '../pages/methods.css'
import { asLang, LANGS, monthName, perHundredThousand, REGION_IDS, regionName, type Lang } from './lang'
import { noticeText } from './notices'
import { MAX_GEOJSON_CHARS, readArea, type AreaError } from './ownArea'
import { articleText, asSay, buildPassport, passportVerdict, type Say } from './passport'
import './passport.css'
import { T } from './text'

const YEARS = [2019, 2022, 2023, 2024, 2025]
const DEFAULT_CASE = 'GAUL-3218:2024-07'
const SOURCES = [
  'MODIS Aqua MYD14A1.061',
  'VIIRS Suomi NPP VNP14A1.002',
]
const COLAB = `${FACTS.repoUrl}/blob/ieee/submission/notebooks/THE_THIRD_EYE_Global_NASA_Colab.ipynb`

function delayFor(regionId: string, year: number): number | null {
  const region = regionId === 'GAUL-3218' ? referenceDrift.overpass.California : referenceDrift.overpass['British Columbia']
  return (region.delay_minutes as Record<string, number>)[String(year)] ?? null
}

function save(name: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <div className="pp__langs" role="group" aria-label="Language / Langue / اللغة" dir="ltr">
      {LANGS.map((l) => (
        <button key={l.id} type="button" lang={l.id} aria-pressed={l.id === lang} onClick={() => onChange(l.id)}>{l.name}</button>
      ))}
    </div>
  )
}

export default function PassportPage() {
  const [params, setParams] = useSearchParams()
  const saved = useLang()
  const lang = params.has('lang') ? asLang(params.get('lang')) : saved
  const t = T[lang]
  const [bench, setBench] = useState<SensorSwitchBenchmark | null | undefined>(undefined)
  const [text, setText] = useState(() => params.get('claim') ?? '')
  const [notice, setNotice] = useState<{ english: string; refusal?: Refusal } | null>(null)
  const [article, setArticle] = useState('')
  const [copied, setCopied] = useState('')
  const result = useRef<HTMLElement>(null)
  const [issued] = useState(() => new Date().toISOString().slice(0, 10))

  useEffect(() => {
    setPageTitle('/passport')
    document.body.classList.add('is-scroll')
    let live = true
    void loadBenchmark('/artifacts/').then((b) => { if (live) setBench(b) })
    return () => { live = false; document.body.classList.remove('is-scroll') }
  }, [])

  const caseId = params.get('case') ?? DEFAULT_CASE
  const say = asSay(params.get('say'))
  const active = useMemo(
    () => bench?.cases.find((c) => c.case_id === caseId) ?? bench?.cases.find((c) => c.case_id === DEFAULT_CASE),
    [bench, caseId],
  )
  const sha = bench?._manifest?.sha256 ?? ''
  // A headline we could not read gets no passport: another case below it would look like its answer.
  const passport = !notice && active && buildPassport(active, say, lang, sha, delayFor(active.region_id, active.year))

  const update = (next: Record<string, string>) => {
    const p = new URLSearchParams(params)
    p.delete('claim')
    for (const [k, v] of Object.entries(next)) p.set(k, v)
    setParams(p, { replace: true, preventScrollReset: true })
  }

  const check = (sentence: string) => {
    if (!bench) return
    const r = evaluateBriefingClaim(sentence, bench)
    if (r.status === 'matched' && r.matchedCase && r.claimedDirection) {
      setNotice(null)
      update({ case: r.matchedCase.case_id, say: r.claimedDirection })
      result.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    } else setNotice({ english: r.message, refusal: r.refusal })
  }

  // A shared link may carry a sentence instead of a month.
  const linked = useRef(false)
  useEffect(() => {
    if (linked.current || !bench) return
    linked.current = true
    const sentence = params.get('claim')
    if (sentence) check(sentence)
  })

  const pick = (region: string, year: number, month: number) =>
    { setNotice(null); update({ case: `${region}:${year}-${String(month).padStart(2, '0')}` }) }

  const link = () => {
    const p = new URLSearchParams({ case: active?.case_id ?? DEFAULT_CASE, say })
    if (lang !== 'en') p.set('lang', lang)
    return `${window.location.origin}/passport?${p}`
  }
  const copy = async (what: string, body: string) => {
    try {
      await navigator.clipboard.writeText(body)
      setCopied(what)
    } catch { setCopied('failed') }
    window.setTimeout(() => setCopied(''), 2500)
  }
  const download = () => {
    if (!passport || !active) return
    save(`${passport.id}.json`, JSON.stringify({
      ...passport, language: lang, issued, link: link(), sources: SOURCES, unit: active.unit,
      case_id: active.case_id, baseline: active.baseline_label,
      benchmark: { file: FACTS.benchmark.file, version: bench?.artifact_version, sha256: sha },
      code: FACTS.repoUrl, licence: 'CC BY 4.0',
    }, null, 2))
  }

  const o = active?.observations
  const articleNow = passport ? articleText(passport, lang, link(), issued, SOURCES) : ''
  return (
    <div className="doc pp" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <SiteHeader active="passport" />
      <main className="doc__main">
        <div className="pp__top">
          <p className="doc__kicker">{t.kicker}</p>
          <LangSwitch lang={lang} onChange={(l) => update({ lang: l })} />
          <span>
            {/* The only tour on the site that opens by itself, once. */}
            <PageTour tourKey="passport" autoOpen translated ready={Boolean(passport)} steps={[
              { id: 'claim', selector: '.pp__ask', title: '1. Give a headline', body: 'Type a sentence, or pick a place, a month and a direction.' },
              { id: 'verdict', selector: '.pp__card', title: '2. Read the verdict', body: 'It can be supported, contradicted, or impossible to say. The reasons are below it.' },
              { id: 'share', selector: '.pp__actions', title: '3. Take it with you', body: 'Copy the sentence you can defend, share the link, or print the passport.' },
            ]} />
          </span>
        </div>
        <h1 className="doc__title">{t.title}</h1>
        <p className="doc__lead">{t.lead}</p>

        <section className="pp__ask" aria-label={t.askLabel}>
          <form onSubmit={(e) => { e.preventDefault(); check(text) }}>
            <label htmlFor="pp-claim">{t.sentenceLabel}</label>
            <div className="pp__row">
              <input id="pp-claim" dir="auto" value={text} onChange={(e) => setText(e.target.value)} placeholder={t.placeholder} autoComplete="off" />
              <button type="submit" className="pp__go" disabled={!bench}>{t.check}</button>
            </div>
          </form>
          {notice && <p className="pp__notice" role="status">{noticeText(notice.refusal, notice.english, lang)}</p>}
          {notice?.refusal && bench && (
            <MissingDate refusal={notice.refusal} bench={bench} lang={lang}
              onYear={(year) => setNotice({ english: notice.english, refusal: { ...notice.refusal!, code: 'no_month', year } })}
              onCase={(id, s) => { setNotice(null); update({ case: id, say: s }) }} />
          )}
          <p className="pp__or">{t.or}</p>
          <div className="pp__pickers">
            <label>{t.place}
              <select value={active?.region_id ?? REGION_IDS[0]} disabled={!active} onChange={(e) => active && pick(e.target.value, active.year, active.month)}>
                {REGION_IDS.map((r) => <option key={r} value={r}>{regionName(r, lang)}</option>)}
              </select>
            </label>
            <label>{t.month}
              <select value={active?.month ?? 7} disabled={!active} onChange={(e) => active && pick(active.region_id, active.year, Number(e.target.value))}>
                {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{monthName(i + 1, lang)}</option>)}
              </select>
            </label>
            <label>{t.year}
              <select value={active?.year ?? 2024} disabled={!active} onChange={(e) => active && pick(active.region_id, Number(e.target.value), active.month)}>
                {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label>{t.headlineSays}
              <select value={say} disabled={!active} onChange={(e) => { setNotice(null); update({ say: e.target.value as Say }) }}>
                {(['increase', 'decrease', 'no_change'] as const).map((s) => <option key={s} value={s}>{t.say[s]}</option>)}
              </select>
            </label>
          </div>
          <p className="pp__small">{t.scope}</p>
        </section>

        {bench === null && <p className="pp__notice" role="alert">{t.failed}</p>}
        {bench === undefined && <p className="pp__small" role="status">{t.loading}</p>}

        {passport && active && o && (
          <>
            <article className={`pp__card pp__card--${passport.verdict}`} ref={result} aria-labelledby="pp-verdict">
              <header>
                <span>{t.kicker}</span>
                <bdi className="pp__id">{passport.id}</bdi>
              </header>
              <dl>
                <dt>{t.claim}</dt>
                <dd className="pp__claim">{passport.claim}</dd>
                <dt>{t.verdict}</dt>
                <dd><strong id="pp-verdict" className="pp__verdict" aria-live="polite">{t.verdicts[passport.verdict]}</strong></dd>
                <dt>{t.why}</dt>
                <dd><ul>{passport.why.map((w) => <li key={w}>{w}</li>)}</ul></dd>
                <dt>{t.sentence}</dt>
                <dd><p className="pp__sentence">{passport.sentence}</p></dd>
                <dt>{t.limits}</dt>
                <dd><ul className="pp__small">{passport.limits.map((w) => <li key={w}>{w}</li>)}</ul></dd>
                <dt>{t.sources}</dt>
                <dd className="pp__small">
                  <span dir="ltr">{SOURCES.join(' · ')} (NASA LP DAAC)</span><br />
                  {t.version} <bdi>{bench?.artifact_version}</bdi> · SHA-256 <bdi className="pp__hash">{sha.slice(0, 16)}…</bdi> · {t.issued} <bdi>{issued}</bdi>
                </dd>
              </dl>
            </article>

            <div className="pp__actions">
              <button type="button" className="pp__go" onClick={() => void copy('sentence', passport.sentence)}>{t.copySentence}</button>
              <button type="button" className="chip" onClick={() => { setArticle(articleNow); void copy('article', articleNow) }}>{t.copyArticle}</button>
              <button type="button" className="chip" onClick={() => void copy('link', link())}>{t.copyLink}</button>
              <button type="button" className="chip" onClick={() => window.print()}>{t.print}</button>
              <button type="button" className="chip" onClick={download}>{t.download}</button>
              <span role="status" className="pp__small">{copied === 'failed' ? t.copyFailed : copied && t.copied}</span>
            </div>
            {article && article === articleNow && (
              <div className="pp__article" role="group" aria-label={t.articleCopied}>
                <strong>{t.articleCopied}</strong>
                {article.split('\n').map((line) => <p key={line} dir="auto">{line}</p>)}
              </div>
            )}

            <section className="doc__section pp__numbers">
              <h2>{t.numbersTitle}</h2>
              <p>{t.numbersLead}</p>
              <dl className="doc__defs">
                <dt>{t.before}</dt><dd>{perHundredThousand(o.aqua_baseline_rate)}</dd>
                <dt>{t.rawNew}</dt><dd>{perHundredThousand(o.viirs_target_rate)}</dd>
                {active.paired_comparison_eligible && active.predictions.residual_ai.target_rate != null && (
                  <><dt>{t.corrected}</dt><dd>{perHundredThousand(active.predictions.residual_ai.target_rate)}</dd></>
                )}
              </dl>
              <p><Link to={`/mission?view=case&mode=expert&case=${encodeURIComponent(active.case_id)}`}>{t.openCase}</Link></p>
            </section>
          </>
        )}

        <OwnArea lang={lang} />
        <p className="doc__back"><Link to="/play">{t.toPlay}</Link> · <Link to="/methods">{t.toMethods}</Link> · <Link to="/pilot">{t.toPilot}</Link></p>
      </main>
    </div>
  )
}

/** Most real headlines give a place and a direction but no full date. Keep what was understood and ask for the rest. */
function MissingDate({ refusal, bench, lang, onYear, onCase }: {
  refusal: Refusal; bench: SensorSwitchBenchmark; lang: Lang; onYear: (year: number) => void; onCase: (caseId: string, say: Say) => void
}) {
  const t = T[lang]
  const { code, regionId, year, month, say } = refusal
  if ((code !== 'no_year' && code !== 'no_month') || !regionId || !say) return null
  const cases = bench.cases.filter((c) => c.region_id === regionId && (year ? c.year === year : c.month === month))
  const needMonth = year !== undefined
  return (
    <div className="pp__missing" role="group" aria-label={needMonth ? t.month : t.year}>
      <p>{needMonth ? t.pickMonth : t.pickYear}</p>
      <div>
        {!needMonth && !month
          ? YEARS.map((y) => <button key={y} type="button" onClick={() => onYear(y)}>{y}</button>)
          : cases.map((c) => {
              const verdict = passportVerdict(c, say)
              return (
                <button key={c.case_id} type="button" className={`is-${verdict}`} onClick={() => onCase(c.case_id, say)}>
                  {needMonth ? monthName(c.month, lang) : c.year}<small>{t.verdicts[verdict]}</small>
                </button>
              )
            })}
      </div>
    </div>
  )
}

function OwnArea({ lang }: { lang: Lang }) {
  const t = T[lang].area
  const [area, setArea] = useState<ReturnType<typeof readArea> | null>(null)
  const open = async (file: File | undefined) => {
    if (!file) return
    setArea(file.size > MAX_GEOJSON_CHARS ? { error: 'size' } : readArea(await file.text()))
  }
  return (
    <section className="doc__section pp__area">
      <h2>{t.title}</h2>
      <p>{t.lead}</p>
      <label className="pp__file">{t.choose}
        <input type="file" accept=".json,.geojson,application/geo+json" onChange={(e) => void open(e.target.files?.[0])} />
      </label>
      <div role="status">
        {area && 'error' in area && <p className="pp__notice">{t.errors[area.error as AreaError]}</p>}
        {area && !('error' in area) && (
          <div className="pp__unevaluated">
            <strong>{t.status}</strong>
            <p>{t.size} <bdi>{Math.round(area.km2).toLocaleString('en-US')} km²</bdi> · {t.box} <bdi>{area.bbox.map((v) => v.toFixed(2)).join(', ')}</bdi></p>
            <p>{t.reason}</p>
            <ol>{t.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            <p><a href={COLAB} target="_blank" rel="noreferrer">{t.notebook}</a></p>
          </div>
        )}
      </div>
    </section>
  )
}
