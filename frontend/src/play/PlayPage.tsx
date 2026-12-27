import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import '../components/orez-guide.css'
import { useLang } from '../i18n'
import SiteHeader from '../components/SiteHeader'
import { setPageTitle } from '../content/pageTitles'
import referenceDrift from '../content/referenceDrift.json'
import { prefersReducedMotion } from '../lib/random'
import { playSfx } from '../lib/sfx'
import { loadBenchmark, type BenchmarkCase, type SensorSwitchBenchmark } from '../mission/benchmarkLoader'
import '../pages/methods.css'
import { asLang, monthYear, perHundredThousand, regionName, type Lang } from '../passport/lang'
import { claimText, type Verdict } from '../passport/passport'
import { LangSwitch } from '../passport/PassportPage'
import '../passport/passport.css'
import type { ProfessorMood } from '../story/Professor'
import { aiCall, betPoints, cleanCode, duelFor, headlineFor, tally, type Call, type Confidence } from './games'
import './play.css'
import { BADGES, readProgress, saveProgress, withBadge, type Progress } from './progress'
import { PLAY, type PlayText } from './text'

const Professor = lazy(() => import('../story/Professor'))
const TABS = ['case', 'daily', 'duel', 'class'] as const
type Tab = (typeof TABS)[number]
const CASE_ID = 'GAUL-3218:2024-07'

interface GameProps {
  bench: SensorSwitchBenchmark
  lang: Lang
  t: PlayText
  progress: Progress
  onProgress: (change: (p: Progress) => Progress) => void
}

const isoDay = () => new Date().toISOString().slice(0, 10)
const signedPoints = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`
const percent = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(0)}%`

function useCopy(): [string, (body: string) => void] {
  const [state, setState] = useState('')
  const copy = (body: string) => {
    void (async () => {
      try { await navigator.clipboard.writeText(body); setState('ok') } catch { setState('failed') }
      window.setTimeout(() => setState(''), 2500)
    })()
  }
  return [state, copy]
}

function Orez({ mood, children }: { mood: ProfessorMood; children: ReactNode }) {
  const [still] = useState(prefersReducedMotion)
  return (
    <div className="pl__orez">
      <div className="orez-card__avatar" dir="ltr" lang="en">
        <Suspense fallback={<span className="pl__initials" aria-hidden="true">OR</span>}><Professor mood={mood} paused={still} /></Suspense>
      </div>
      <div className="pl__speech">{children}</div>
    </div>
  )
}

function Tag({ kind, t }: { kind: 'real' | 'illustration'; t: PlayText }) {
  return <span className={`pl__tag pl__tag--${kind}`}>{t[kind]}</span>
}

function Bars({ rows, t }: { rows: { label: string; rate: number; tone: 'old' | 'new' | 'then' }[]; t: PlayText }) {
  const top = Math.max(...rows.map((r) => r.rate))
  return (
    <figure className="pl__bars">
      <ul>
        {rows.map((r) => (
          <li key={r.label}>
            <span>{r.label}</span>
            <span className={`pl__bar pl__bar--${r.tone}`} aria-hidden="true"><i style={{ inlineSize: `${Math.max(1.5, (100 * r.rate) / top)}%` }} /></span>
            <b>{perHundredThousand(r.rate)}</b>
          </li>
        ))}
      </ul>
      <figcaption>{t.per}</figcaption>
    </figure>
  )
}

function Satellite({ name, tone, says }: { name: string; tone: 'old' | 'new'; says: string }) {
  return (
    <figure className={`pl__sat pl__sat--${tone}`}>
      <svg viewBox="0 0 120 70" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="4" y="22" width="30" height="24" /><rect x="86" y="22" width="30" height="24" />
          <path d="M14 22v24M24 22v24M96 22v24M106 22v24M34 34h8M78 34h8" />
          <rect x="42" y="14" width="36" height="40" rx="3" />
        </g>
        <path d="M46 34q14 -13 28 0q-14 13 -28 0Z" fill="var(--void)" stroke="currentColor" strokeWidth="2" />
        <circle cx="60" cy="34" r={tone === 'new' ? 3 : 5} fill="currentColor" />
      </svg>
      <figcaption><b dir="ltr">{name}</b> {says}</figcaption>
    </figure>
  )
}

function Diary({ c, fill, t }: { c: BenchmarkCase; fill: number | null; t: PlayText }) {
  const missing = new Set((c.matched_date_diagnostic?.missing_viirs_dates ?? []).map((d) => Number(d.slice(8))))
  const days = c.coverage_check.days_in_period
  const kept = c.observations.viirs_target_rate
  const rate = fill === 0 ? (kept * (days - missing.size)) / days : kept
  const change = 100 * (rate / c.observations.aqua_baseline_rate - 1)
  return (
    <div className="pl__diary">
      <h3>{t.diary}</h3>
      <ol dir="ltr">
        {Array.from({ length: days }, (_, i) => {
          const gone = missing.has(i + 1)
          return (
            <li key={i} className={gone ? `is-gone is-fill-${fill ?? 2}` : ''}>
              <span>{i + 1}</span>
              <b aria-label={gone ? t.blank : t.seen}>{gone ? (fill === 0 ? '0' : fill === 1 ? '~' : '') : '•'}</b>
            </li>
          )
        })}
      </ol>
      <p aria-live="polite">
        {fill != null && <><b>{t.diaryNow[fill]}.</b> {t.diaryFrom}: <bdi className="pl__big">{fill === 2 ? '?' : percent(change)}</bdi></>}
      </p>
      {fill === 0 && <p className="pp__small"><Tag kind="illustration" t={t} /> {t.diaryNote}</p>}
    </div>
  )
}

const DRIFT_YEARS = ['2022', '2023', '2024', '2025'] as const

function Watch({ t }: { t: PlayText }) {
  const [index, setIndex] = useState(0)
  const year = DRIFT_YEARS[index]
  const ca = referenceDrift.overpass.California
  const late = ca.delay_minutes[year]
  const minutes = Math.round(ca.stable_mean_solar_hour * 60) + late
  const clock = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
  return (
    <div className="pl__watch">
      <svg viewBox="-60 -60 120 120" role="img" aria-label={clock}>
        <circle r="54" fill="var(--void)" stroke="var(--amber)" strokeWidth="3" />
        {Array.from({ length: 12 }, (_, i) => <path key={i} d="M0 -48V-42" stroke="var(--ivory-dim)" strokeWidth="2" transform={`rotate(${i * 30})`} />)}
        <path d="M0 6V-26" stroke="var(--ivory)" strokeWidth="5" strokeLinecap="round" transform={`rotate(${minutes / 2})`} />
        <path d="M0 8V-40" stroke="var(--amber)" strokeWidth="3" strokeLinecap="round" transform={`rotate(${minutes * 6})`} />
        <circle r="4" fill="var(--amber)" />
      </svg>
      <div>
        <label htmlFor="pl-year">{t.watchYear}: <bdi>{year}</bdi></label>
        <input id="pl-year" type="range" min={0} max={3} value={index} dir="ltr" aria-valuetext={`${year}, ${clock}`} onChange={(e) => setIndex(Number(e.target.value))} />
        <p aria-live="polite"><bdi className="pl__big">{clock}</bdi> <bdi>+{late}</bdi> {t.late}</p>
        <Tag kind="real" t={t} />
      </div>
    </div>
  )
}

function Badges({ progress, t }: { progress: Progress; t: PlayText }) {
  return (
    <section className="pl__badges" aria-labelledby="pl-badges">
      <h2 id="pl-badges">{t.badges.title}</h2>
      <ul>
        {BADGES.map((b) => {
          const won = progress.badges.includes(b)
          return (
            <li key={b} className={won ? 'is-won' : ''}>
              <b>{t.badges[b]}</b>
              <span>{won ? '✓' : t.badges.none}</span>
              <small>{t.badgeHow[b]}{b === 'doubt' && !won && <bdi> {progress.doubts}/3</bdi>}</small>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Investigation({ bench, lang, t, onProgress, onTab }: GameProps & { onTab: (tab: Tab) => void }) {
  const c = bench.cases.find((x) => x.case_id === CASE_ID)!
  const [step, setStep] = useState(0)
  const [first, setFirst] = useState<Record<number, number>>({})
  const [picked, setPicked] = useState<number | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [name, setName] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  useEffect(() => { if (moved.current) heading.current?.focus() }, [step])

  const o = c.observations
  const drop = 100 * (o.viirs_target_rate / o.aqua_baseline_rate - 1)
  const total = t.episodes.length
  const score = t.episodes.filter((e, i) => first[i] != null && e.choices[first[i]].right).length
  const go = (next: number) => { moved.current = true; playSfx(next === total && step < total - 1 ? 'skip' : 'mode'); setPicked(null); setStep(next) }

  if (step >= total) {
    return (
      <section className="pl__panel" aria-labelledby="pl-end">
        <h2 id="pl-end" ref={heading} tabIndex={-1}>{t.end.title}</h2>
        <p>{t.end.score}: <bdi className="pl__big">{score}/{total}</bdi></p>
        <Orez mood={revealed ? 'reveal' : 'explaining'}>
          <p>{t.end.lines[0]}</p>
          <p>{t.end.lines[1]}</p>
          <p className="pl__name" dir="ltr" lang="en" translate="no" aria-live="polite">{revealed ? 'ZERO' : 'OREZ'}</p>
          {revealed ? <><p>{t.end.lines[2]}</p><p>{t.end.lines[3]}</p></>
            : <button type="button" className="pp__go" onClick={() => setRevealed(true)}>{t.end.reveal}</button>}
        </Orez>
        <div className="pl__certform no-print">
          <label htmlFor="pl-name">{t.end.certName}</label>
          <input id="pl-name" dir="auto" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <div className="pl__cert">
          <span>{t.end.certificate} · The Third Eye</span>
          <strong dir="auto">{name.trim() || '…'}</strong>
          <p>{t.end.certText}</p>
          <p className="pp__small">{t.end.certTitle} · <bdi>{score}/{total}</bdi> · <bdi>{isoDay()}</bdi> · <bdi>the-third-eye-redemption.vercel.app/methods</bdi></p>
        </div>
        <div className="pp__actions">
          <button type="button" className="chip" onClick={() => window.print()}>{t.end.print}</button>
          <Link className="chip" to={`/passport?lang=${lang}`}>{t.end.passport}</Link>
          <button type="button" className="chip" onClick={() => onTab('daily')}>{t.end.daily}</button>
          <button type="button" className="chip chip--quiet" onClick={() => { setFirst({}); setRevealed(false); go(0) }}>{t.restart}</button>
        </div>
      </section>
    )
  }

  const e = t.episodes[step]
  const choice = picked == null ? null : e.choices[picked]
  const choose = (i: number) => {
    setPicked(i)
    if (!e.choices[i].right) playSfx('wrong')
    if (first[step] == null) {
      setFirst({ ...first, [step]: i })
      if (e.choices[i].right && step === 2) onProgress((p) => withBadge(p, 'cloud'))
      if (e.choices[i].right && step === 3) onProgress((p) => withBadge(p, 'clock'))
    }
  }
  return (
    <section className="pl__panel" aria-labelledby="pl-episode">
      <div className="pl__progress">
        <span>{t.episode} <bdi>{step + 1}/{total}</bdi></span>
        <button type="button" className="chip chip--quiet" onClick={() => go(total)}>{t.skip}</button>
      </div>
      <h2 id="pl-episode" ref={heading} tabIndex={-1}>{e.title}</h2>
      {step === 0 && <p>{t.intro}</p>}
      <Orez mood={choice ? (choice.right ? 'correct' : 'wrong') : step === 4 ? 'thinking' : 'explaining'}>
        {e.lines.map((line) => <p key={line}>{line}</p>)}
      </Orez>

      <div className="pl__evidence">
        {(step === 0 || step === 4) && (
          <div className="pl__paper">
            <span dir="auto">{lang === 'fr' ? 'Le Pixel du Matin' : lang === 'ar' ? 'بكسل الصباح' : 'The Morning Pixel'} <Tag kind="illustration" t={t} /></span>
            <strong>{claimText(c, 'decrease', lang)} <bdi>{percent(drop)}</bdi></strong>
          </div>
        )}
        {step === 1 && (
          <>
            <div className="pl__witnesses">
              <Satellite name="Suomi NPP · VIIRS" tone="new" says="↓" />
              <Satellite name="Aqua · MODIS" tone="old" says="↑" />
            </div>
            <Bars t={t} rows={[
              { label: t.bars.before, rate: o.aqua_baseline_rate, tone: 'then' },
              { label: t.bars.suomi, rate: o.viirs_target_rate, tone: 'new' },
              { label: t.bars.aqua, rate: o.aqua_target_rate ?? 0, tone: 'old' },
            ]} />
            <Tag kind="real" t={t} />
          </>
        )}
        {step === 2 && <><Diary c={c} fill={picked} t={t} /><Tag kind="real" t={t} /></>}
        {step === 3 && <Watch t={t} />}
      </div>

      <fieldset className="pl__choices">
        <legend>{e.question}</legend>
        {e.choices.map((x, i) => (
          <button key={x.label} type="button" aria-pressed={picked === i} className={picked === i ? (x.right ? 'is-right' : 'is-wrong') : ''} onClick={() => choose(i)}>{x.label}</button>
        ))}
      </fieldset>
      <div role="status" className="pl__reply">{choice && <p>{choice.reply}</p>}</div>
      {picked != null && <button type="button" className="pp__go" onClick={() => go(step + 1)}>{step + 1 === total ? t.ruling : t.next} <span aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span></button>}
    </section>
  )
}

function Evidence({ c, t, lang, aqua = false }: { c: BenchmarkCase; t: PlayText; lang: Lang; aqua?: boolean }) {
  const v = c.coverage_check
  const factor = c.predictions.stage_a_point.a_h
  const rows = [
    { label: t.daily.before, rate: c.observations.aqua_baseline_rate, tone: 'then' as const },
    { label: t.daily.now, rate: c.observations.viirs_target_rate, tone: 'new' as const },
  ]
  return (
    <div className="pl__evidence">
      <h3>{t.daily.evidence} <Tag kind="real" t={t} /></h3>
      <Bars t={t} rows={aqua && c.observations.aqua_target_rate != null ? [...rows, { label: `${monthYear(c.year, c.month, lang)}, Aqua`, rate: c.observations.aqua_target_rate, tone: 'old' as const }] : rows} />
      <p>{t.daily.days}: {t.daily.newSat} <bdi>{v.viirs_days_with_file}/{v.days_in_period}</bdi>, {t.daily.oldSat} <bdi>{v.aqua_days_with_file}/{v.days_in_period}</bdi></p>
      {factor != null && <p>{t.daily.hint(factor.toFixed(1))}</p>}
    </div>
  )
}

function Daily({ bench, lang, t, progress, onProgress }: GameProps) {
  const [day] = useState(isoDay)
  const h = useMemo(() => headlineFor(bench, day), [bench, day])
  const saved = progress.daily[day]
  const [answer, setAnswer] = useState<Verdict | null>(null)
  const [confidence, setConfidence] = useState<Confidence>(3)
  const [copied, copy] = useCopy()
  const submit = () => {
    if (!answer) return
    const right = answer === h.answer
    const points = betPoints(confidence, right)
    if (!right) playSfx('wrong')
    onProgress((p) => {
      const doubts = p.doubts + (right && answer === 'cannot_say' ? 1 : 0)
      const next = { ...p, doubts, daily: { ...p.daily, [day]: { answer, confidence, points } } }
      return doubts >= 3 ? withBadge(next, 'doubt') : next
    })
  }
  const right = saved?.answer === h.answer
  return (
    <section className="pl__panel" aria-labelledby="pl-daily">
      <h2 id="pl-daily">{t.tabs.daily} <bdi className="pl__date">{day}</bdi></h2>
      <p>{t.daily.lead}</p>
      <div className="pl__paper"><strong>{claimText(h.case, h.say, lang)}</strong></div>
      <Evidence c={h.case} t={t} lang={lang} aqua={Boolean(saved)} />
      {!saved ? (
        <>
          <fieldset className="pl__choices pl__choices--row">
            <legend className="sr-only">{t.daily.lead}</legend>
            {(['supported', 'contradicted', 'cannot_say'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={answer === v} className={answer === v ? 'is-picked' : ''} onClick={() => setAnswer(v)}>{t.daily.answers[v]}</button>
            ))}
          </fieldset>
          <fieldset className="pl__bet">
            <legend>{t.confidence}</legend>
            {([1, 2, 3, 4, 5] as const).map((n) => (
              <label key={n}><input type="radio" name="pl-bet" checked={confidence === n} onChange={() => setConfidence(n)} /><span><b>{n}</b> {t.confidenceNames[n - 1]}</span></label>
            ))}
          </fieldset>
          <p className="pp__small">{t.daily.betNote}</p>
          <button type="button" className="pp__go" disabled={!answer} onClick={submit}>{t.daily.submit}</button>
        </>
      ) : (
        <div role="status">
          <p className="pl__outcome">{right ? t.daily.right : t.daily.wrong} <bdi className="pl__big">{signedPoints(saved.points)}</bdi> {t.points}</p>
          <p>{t.daily.truth}: <b>{t.daily.answers[h.answer]}</b></p>
          <div className="pp__actions">
            <Link className="pp__go pl__golink" to={`/passport?case=${encodeURIComponent(h.case.case_id)}&say=${h.say}&lang=${lang}`}>{t.daily.passport}</Link>
            <button type="button" className="chip" onClick={() => copy(`${t.daily.shareText(day, right, saved.confidence, signedPoints(saved.points))}\n${window.location.origin}/play?mode=daily`)}>{t.daily.share}</button>
            <span className="pp__small">{copied === 'ok' ? t.daily.copied : copied === 'failed' ? t.daily.copyFailed : t.daily.back}</span>
          </div>
        </div>
      )}
    </section>
  )
}

function Duel({ bench, lang, t, onProgress, seed, rounds, onAgain }: GameProps & { seed: string; rounds: number; onAgain?: () => void }) {
  const cases = useMemo(() => duelFor(bench, seed, rounds), [bench, seed, rounds])
  const [calls, setCalls] = useState<Call[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (calls.length) heading.current?.focus() }, [calls.length])
  const words: Record<Call | 'within_margin', string> = { increase: t.duel.rose, decrease: t.duel.fell, none: t.duel.none, within_margin: t.duel.flat }
  const call = (v: Call) => {
    const next = [...calls, v]
    playSfx('mode')
    setCalls(next)
    if (next.length === cases.length) {
      const mine = tally(cases, next)
      if (mine.published > 0 && mine.wrong === 0) onProgress((p) => withBadge(p, 'steady'))
    }
  }
  if (calls.length >= cases.length) {
    const mine = tally(cases, calls)
    const theirs = tally(cases, cases.map(aiCall))
    return (
      <section className="pl__panel" aria-labelledby="pl-result">
        <h2 id="pl-result" ref={heading} tabIndex={-1}>{t.duel.result}</h2>
        <div className="doc__tablewrap" tabIndex={0} role="region" aria-label={t.duel.result}>
          <table className="doc__table">
            <thead><tr><th scope="col"><span className="sr-only">{t.duel.result}</span></th><th scope="col">{t.duel.published}</th><th scope="col">{t.duel.wrong}</th><th scope="col">{t.duel.missed}</th></tr></thead>
            <tbody>
              {[{ who: t.duel.you, r: mine }, { who: t.duel.ai, r: theirs }].map(({ who, r }) => (
                <tr key={who}><th scope="row">{who}</th><td>{r.published}</td><td>{r.wrong}</td><td>{r.missed}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>{t.duel.youLine(mine.published, mine.wrong)} {t.duel.aiLine(theirs.published, theirs.wrong, theirs.missed)}</p>
        <div className="doc__tablewrap" tabIndex={0} role="region" aria-label={t.duel.month}>
          <table className="doc__table">
            <thead><tr><th scope="col">{t.duel.month}</th><th scope="col">{t.duel.you}</th><th scope="col">{t.duel.ai}</th><th scope="col">{t.duel.aqua}</th></tr></thead>
            <tbody>
              {cases.map((c, i) => (
                <tr key={c.case_id}>
                  <th scope="row"><Link to={`/passport?case=${encodeURIComponent(c.case_id)}&say=decrease&lang=${lang}`}>{regionName(c.region_id, lang)}, {monthYear(c.year, c.month, lang)}</Link></th>
                  <td>{words[calls[i]]}</td><td>{words[aiCall(c)]}</td><td>{words[c.reference_aqua_to_aqua.label as Call | 'within_margin']}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="pp__small">{t.duel.limit}</p>
        {onAgain && <button type="button" className="pp__go" onClick={onAgain}>{t.duel.again}</button>}
      </section>
    )
  }
  const c = cases[calls.length]
  return (
    <section className="pl__panel" aria-labelledby="pl-round">
      <div className="pl__progress"><span>{t.duel.round} <bdi>{calls.length + 1}/{cases.length}</bdi></span></div>
      <h2 id="pl-round" ref={heading} tabIndex={-1}>{regionName(c.region_id, lang)}, {monthYear(c.year, c.month, lang)}</h2>
      {calls.length === 0 && <p>{rounds === 6 ? t.duel.lead : t.classroom.lead}</p>}
      <Evidence c={c} t={t} lang={lang} />
      <fieldset className="pl__choices pl__choices--row">
        <legend>{t.duel.ask}</legend>
        {(['increase', 'decrease', 'none'] as const).map((v) => <button key={v} type="button" onClick={() => call(v)}>{words[v]}</button>)}
      </fieldset>
    </section>
  )
}

function Classroom(props: GameProps & { code: string; onCode: (code: string) => void }) {
  const { bench, lang, t, code, onCode } = props
  const [draft, setDraft] = useState(code)
  const [answers, setAnswers] = useState(false)
  const [copied, copy] = useCopy()
  const cases = useMemo(() => (code ? duelFor(bench, `class ${code}`, 8) : []), [bench, code])
  const words: Record<string, string> = { increase: t.duel.rose, decrease: t.duel.fell, none: t.duel.none, within_margin: t.duel.flat }
  return (
    <>
      <section className="pl__panel no-print" aria-labelledby="pl-class">
        <h2 id="pl-class">{t.tabs.class}</h2>
        <p>{t.classroom.lead} {t.classroom.privacy}</p>
        <form className="pp__row" onSubmit={(e) => { e.preventDefault(); if (cleanCode(draft)) onCode(cleanCode(draft)) }}>
          <label className="sr-only" htmlFor="pl-code">{t.classroom.code}</label>
          <input id="pl-code" dir="ltr" value={draft} maxLength={8} placeholder="ATLAS7" onChange={(e) => setDraft(cleanCode(e.target.value))} autoComplete="off" />
          <button type="submit" className="pp__go" disabled={!cleanCode(draft)}>{t.classroom.start}</button>
        </form>
        {code && (
          <p><button type="button" className="chip" onClick={() => copy(`${window.location.origin}/play?mode=class&code=${code}&lang=${lang}`)}>{t.classroom.link}</button> <span role="status" className="pp__small">{copied === 'ok' ? t.daily.copied : copied && t.daily.copyFailed}</span></p>
        )}
      </section>
      {code && <div className="no-print"><Duel key={code} {...props} seed={`class ${code}`} rounds={8} /></div>}
      <details className="pl__sheet">
        <summary>{t.classroom.sheet}</summary>
        <h3>{t.classroom.planTitle}</h3>
        <ol>{t.classroom.plan.map((x) => <li key={x}>{x}</li>)}</ol>
        <h3>{t.classroom.askTitle}</h3>
        <dl>{t.classroom.ask.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
        {code && (
          <>
            <h3>{t.classroom.answers} <bdi>{code}</bdi></h3>
            {answers ? (
              <ol>{cases.map((c) => <li key={c.case_id}>{regionName(c.region_id, lang)}, {monthYear(c.year, c.month, lang)}: {t.duel.aqua}, {words[c.reference_aqua_to_aqua.label]}. {t.duel.ai}, {words[aiCall(c)]}.</li>)}</ol>
            ) : <button type="button" className="chip" onClick={() => setAnswers(true)}>{t.classroom.reveal}</button>}
          </>
        )}
        <p className="no-print"><button type="button" className="chip" onClick={() => window.print()}>{t.classroom.print}</button></p>
      </details>
    </>
  )
}

export default function PlayPage() {
  const [params, setParams] = useSearchParams()
  const saved = useLang()
  const lang = params.has('lang') ? asLang(params.get('lang')) : saved
  const t = PLAY[lang]
  const tab: Tab = TABS.find((x) => x === params.get('mode')) ?? 'case'
  const [bench, setBench] = useState<SensorSwitchBenchmark | null | undefined>(undefined)
  const [progress, setProgress] = useState<Progress>(readProgress)
  const [duel, setDuel] = useState(() => String(Date.now()))

  useEffect(() => {
    setPageTitle('/play')
    document.body.classList.add('is-scroll')
    let live = true
    void loadBenchmark('/artifacts/').then((b) => { if (live) setBench(b) })
    return () => { live = false; document.body.classList.remove('is-scroll') }
  }, [])

  const update = (next: Record<string, string>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) p.set(k, v)
    setParams(p, { preventScrollReset: true })
  }
  const onProgress = (change: (p: Progress) => Progress) => setProgress(saveProgress(change(progress)))
  const common = bench && { bench, lang, t, progress, onProgress }

  return (
    <div className="doc pl" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <SiteHeader active="play" />
      <main className="doc__main">
        <div className="pp__top no-print">
          <p className="doc__kicker">{t.kicker}</p>
          <LangSwitch lang={lang} onChange={(l) => update({ lang: l })} />
        </div>
        <h1 className="doc__title no-print">{t.title}</h1>
        <div className="pl__tabs no-print" role="group" aria-label={t.kicker}>
          {TABS.map((x) => <button key={x} type="button" aria-pressed={x === tab} onClick={() => update({ mode: x })}>{t.tabs[x]}</button>)}
        </div>
        {bench === undefined && <p role="status">{t.loading}</p>}
        {bench === null && <p role="alert" className="pp__notice">{t.failed}</p>}
        {common && tab === 'case' && <Investigation {...common} onTab={(x) => update({ mode: x })} />}
        {common && tab === 'daily' && <Daily {...common} />}
        {common && tab === 'duel' && <Duel key={duel} {...common} seed={duel} rounds={6} onAgain={() => setDuel(String(Date.now()))} />}
        {common && tab === 'class' && <Classroom {...common} code={cleanCode(params.get('code') ?? '')} onCode={(code) => update({ code })} />}
        <div className="no-print"><Badges progress={progress} t={t} /></div>
      </main>
    </div>
  )
}
