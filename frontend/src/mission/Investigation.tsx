import { useEffect, useRef, useState } from 'react'
import './investigation.css'

const cases = {
  cp1: {
    hints: ['Compare detections per 1,000 usable cells. Which week carries the strongest signal?', 'Removing a high rate with a large observation count pulls the remaining average down. Select it last.'],
    question: 'Why did the increase disappear?',
    answers: [
      ['The remaining signal supports a decrease.', 'A decrease needs Δ below the negative gate. Check the sign and size of Δ.'],
      ['The remaining effect falls inside the uncertainty gate.', ''],
      ['The calendar rule set the model estimate to zero.', 'The model still estimates Δ. Publication is a separate check.'],
    ],
    correct: 1,
  },
  cp2: {
    hints: ['Compare two rates. Try removing the strongest weeks together.', 'Check whether Δ still clears the gate. Then count the days the archive would need for publication.'],
    question: 'What can the remaining observations support?',
    answers: [
      ['Publish the rise because it clears the gate.', 'Check the number of observed days against the full month.'],
      ['Every possible outage would preserve this rise.', 'One test cannot establish what happens for every possible set of days.'],
      ['The replay still rises. The incomplete month must be withheld.', ''],
    ],
    correct: 2,
  },
  cp3: {
    hints: ['Read each archived result as a separate three-day experiment. All candidates cost the same.', 'A decrease requires a negative Δ with magnitude greater than its own gate. Compare the fourth decimal place.'],
    question: 'Why does this replay preserve the decrease?',
    answers: [
      ['The negative effect lies beyond its own gate.', ''],
      ['The three recovered days complete June.', 'Nine days were hidden. Check how many remain missing.'],
      ['The negative sign alone guarantees a decrease.', 'Compare the other negative effects with their own gates.'],
    ],
    correct: 0,
  },
  cp4: {
    hints: ['Compare the number of files with the length of each block.', 'Inspect a full week and a partial week. A missing file gives no count for that day.'],
    question: 'How should the conflicting readings be reported?',
    answers: [
      ['Count missing days as days without detections.', 'No file means the detection count is unknown.'],
      ['Withhold the raw decline. Coverage is incomplete and Aqua points up.', ''],
      ['The gaps prove that the missing days caused the disagreement.', 'We cannot observe the missing days to isolate the cause.'],
    ],
    correct: 1,
  },
}

export type CaseId = keyof typeof cases
export interface Clue {
  id: string
  name: string
  dates: string
  files: number
  days: number
  rate?: number | null
  observations?: number
  effect?: number | null
  gate?: number
}

export function Investigation({
  id,
  clues,
  inspected,
  onInspect,
  run,
  result,
  ready,
  solve,
  shields = 3,
  onWrongAnswer,
  onRecalibrate,
}: {
  id: CaseId
  clues: Clue[]
  inspected: string[]
  onInspect: (id: string) => void
  run: () => void
  result: string | null
  ready: boolean
  solve: () => void
  shields?: number
  onWrongAnswer?: () => void
  onRecalibrate?: () => void
}) {
  const [hint, setHint] = useState(0)
  const [wrong, setWrong] = useState<number | null>(null)
  const [wrongIndices, setWrongIndices] = useState<number[]>([])
  const [shakingIdx, setShakingIdx] = useState<number | null>(null)
  const deduction = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    if (ready) deduction.current?.focus()
  }, [ready])
  useEffect(() => {
    if (shakingIdx === null) return
    const timer = window.setTimeout(() => setShakingIdx(null), 420)
    return () => window.clearTimeout(timer)
  }, [shakingIdx])
  const spec = cases[id]
  const replay = id === 'cp3'
  const selected = inspected.at(-1)
  const compared = inspected.slice(replay ? -3 : -2).map(key => clues.find(c => c.id === key)!).filter(Boolean)
  const missing = id === 'cp4' && !compared.some(c => c.files < c.days)
  const canRun = compared.length >= (replay ? 3 : 2) && !missing
  const action = id === 'cp1' ? 'Remove ' + compared.at(-1)?.name
    : id === 'cp2' ? 'Remove both blocks'
    : replay ? 'Restore ' + compared.at(-1)?.name
    : 'Compare raw VIIRS with Aqua'

  const phase = ready ? 3 : canRun ? 2 : 1
  const scanTarget = replay ? 3 : 2
  const scanCount = Math.min(compared.length, scanTarget)
  const testTargetLabel = id === 'cp2'
    ? compared.map(c => c.name).join(' + ')
    : id === 'cp4'
      ? 'VIIRS vs Aqua'
      : compared.at(-1)?.name ?? ''

  // Visual bar scales derived strictly from already-compared clues (zero hidden data leakage).
  const maxRate = Math.max(...compared.map(c => c.rate ?? 0), 0.0001)
  const maxReplayMag = Math.max(...compared.map(c => Math.max(Math.abs(c.effect ?? 0), c.gate ?? 0)), 0.0001)

  const discoveryReadout = (() => {
    if (ready || compared.length === 0) return null
    if (replay) {
      return compared.length >= 3
        ? 'Compare |Δ| against Gate ± across all 3 candidates'
        : `Scanned ${compared.length}/3 candidates — compare |Δ| against Gate ± across all 3`
    }
    if (id === 'cp4') {
      const partial = compared.find(c => c.files < c.days)
      return partial
        ? `Archive gap found in ${partial.name} (${partial.files}/${partial.days} files)`
        : 'Full week — now scan a partial block'
    }
    if (compared.length >= 2) {
      const strongest = compared.reduce((best, cur) => ((cur.rate ?? -1) > (best.rate ?? -1) ? cur : best), compared[0])
      return `Highest signal in scan: ${strongest.name}`
    }
    return `Scanned ${compared[0].name} — inspect one more block to compare`
  })()

  return (
    <div className="cf-case">
      <ol className="cf-phase-rail" aria-label="Mission phase">
        <li className={phase > 1 ? 'is-done' : 'is-active'}>
          <span className="cf-phase-rail__step">1. Scan</span>
          <span className="cf-phase-rail__meta">{phase > 1 ? '✓' : `${scanCount}/${scanTarget}`}</span>
        </li>
        <li className={phase > 2 ? 'is-done' : phase === 2 ? 'is-active' : ''}>
          <span className="cf-phase-rail__step">2. Test</span>
          {phase === 2 && testTargetLabel && <span className="cf-phase-rail__meta">{testTargetLabel}</span>}
          {phase > 2 && <span className="cf-phase-rail__meta">✓</span>}
        </li>
        <li className={phase === 3 ? 'is-active' : ''}>
          <span className="cf-phase-rail__step">3. Verdict</span>
        </li>
      </ol>

      {shields === 0 && onRecalibrate && (
        <div className="cf-depleted" role="alert">
          <span>Signal integrity depleted — recalibrate to restore orbital lock.</span>
          <button
            type="button"
            className="cf-depleted__btn"
            onClick={() => {
              setWrong(null)
              setWrongIndices([])
              setShakingIdx(null)
              onRecalibrate()
            }}
          >
            Recalibrate Shields (3/3)
          </button>
        </div>
      )}

      {!ready && replay && <p>Δ is the change from baseline. The gate is the margin a change must clear. These archived tests use one block each and require hindsight.</p>}
      {!ready && <div className="cf-sim__weeks" role="group" aria-label="Inspect evidence">
          {clues.map(c => (
            <button type="button" key={c.id} className={'cf-sim__wk ' + (replay ? 'is-hidden' : c.files < c.days ? 'is-partial' : 'is-rec')}
              aria-pressed={selected === c.id} onClick={() => onInspect(c.id)}>
              <strong>{c.name}</strong><span>{c.dates}</span>
              <span>{selected === c.id ? 'Selected' : inspected.includes(c.id) ? 'Seen' : 'Inspect'}</span>
            </button>
          ))}
        </div>}
        {compared.length > 0 && <>
          <table aria-label="Compared clues">
            <thead><tr><th>{replay ? 'Test' : 'Evidence'}</th>{compared.map(c => <th key={c.id}>{replay ? c.name.replace('Days ', '') : c.name}</th>)}</tr></thead>
            <tbody>
              {replay ? <>
                <tr>
                  <th>Δ</th>
                  {compared.map(c => {
                    const eff = c.effect ?? 0
                    const gate = c.gate ?? 0
                    const clears = c.effect != null && c.gate != null && Math.abs(eff) > gate
                    const pct = Math.min(100, Math.max(6, Math.round((Math.abs(eff) / maxReplayMag) * 100)))
                    return (
                      <td key={c.id}>
                        {c.effect?.toFixed(5)}
                        <span className="cf-clue-meter" aria-hidden="true">
                          <i className={`cf-clue-meter__fill ${clears ? 'is-clear' : 'is-inside'}`} style={{ width: `${pct}%` }} />
                        </span>
                      </td>
                    )
                  })}
                </tr>
                <tr>
                  <th>Gate ±</th>
                  {compared.map(c => {
                    const pct = Math.min(100, Math.max(6, Math.round(((c.gate ?? 0) / maxReplayMag) * 100)))
                    return (
                      <td key={c.id}>
                        {c.gate?.toFixed(5)}
                        <span className="cf-clue-meter" aria-hidden="true">
                          <i className="cf-clue-meter__fill is-gate" style={{ width: `${pct}%` }} />
                        </span>
                      </td>
                    )
                  })}
                </tr>
              </> : <>
                <tr>
                  <th>Files</th>
                  {compared.map(c => {
                    const pct = c.days > 0 ? Math.min(100, Math.max(0, Math.round((c.files / c.days) * 100))) : 0
                    const isGap = c.files < c.days
                    return (
                      <td key={c.id}>
                        {c.files}/{c.days}
                        <span className="cf-clue-meter" aria-hidden="true">
                          <i className={`cf-clue-meter__fill ${isGap ? 'is-gap' : 'is-full'}`} style={{ width: `${pct}%` }} />
                        </span>
                      </td>
                    )
                  })}
                </tr>
                <tr><th>Usable cells × days</th>{compared.map(c => <td key={c.id}>{c.observations?.toLocaleString('en-US')}</td>)}</tr>
                <tr>
                  <th>Rate per 1,000</th>
                  {compared.map(c => {
                    const hasRate = c.rate != null
                    const pct = hasRate ? Math.min(100, Math.max(6, Math.round((c.rate! / maxRate) * 100))) : 0
                    const isPeak = compared.length >= 2 && hasRate && c.rate === maxRate
                    return (
                      <td key={c.id}>
                        {c.rate?.toFixed(5) ?? 'Unknown'}
                        <span className="cf-clue-meter" aria-hidden="true">
                          <i className={`cf-clue-meter__fill ${isPeak ? 'is-peak' : ''}`} style={{ width: `${pct}%` }} />
                        </span>
                      </td>
                    )
                  })}
                </tr>
              </>}
            </tbody>
          </table>
        </>}
      {result && <p className={`cf-case-result ${ready ? 'is-hit' : 'is-miss'}`}>{result}</p>}
      {!ready ? <>
        {discoveryReadout && <div className="cf-discovery-pill" role="status">{discoveryReadout}</div>}
        <button type="button" className="cf-btn-primary cf-case-run" disabled={!canRun} onClick={run}>{canRun ? action : "Run experiment"}</button>
        {canRun && (id === 'cp1' || replay) && <p>Select a previous block again to target it.</p>}
        {!canRun && <p>{replay ? 'Inspect all three blocks. Select the one you want to restore last.' : missing ? 'Include a block with missing files in your comparison.' : 'Select two different blocks to compare.'}</p>}
      </> : <fieldset tabIndex={-1} ref={deduction}>
        <legend>{spec.question}</legend>
        {spec.answers.map(([answer], index) => {
          const isTriedWrong = wrongIndices.includes(index)
          const isShaking = shakingIdx === index
          return (
            <button
              type="button"
              className={`cf-case-answer${isTriedWrong ? ' is-wrong' : ''}${isShaking ? ' is-wrong-shake' : ''}`}
              key={answer}
              onClick={() => {
                if (index === spec.correct) {
                  solve()
                } else {
                  setWrong(index)
                  setWrongIndices(prev => (prev.includes(index) ? prev : [...prev, index]))
                  setShakingIdx(index)
                  onWrongAnswer?.()
                }
              }}
            >
              <span>{answer}</span>
              {isTriedWrong && <span className="cf-case-answer__mark" aria-hidden="true">×</span>}
            </button>
          )
        })}
        {wrong !== null && <p className="cf-case-feedback" role="status">{spec.answers[wrong][1]}</p>}
      </fieldset>}
      {!ready && <div className="cf-case-help">
        <button className="cf-case-hint" type="button" onClick={() => setHint((hint + 1) % 3)}>{['Show a hint', 'Next hint', 'Hide hint'][hint]}</button>
        {hint > 0 && <span>{spec.hints[hint - 1]}</span>}
      </div>}
    </div>
  )
}
