import { useRef, useState } from 'react'
import type { MonthOption } from './monthOptions'
import './monthPicker.css'

const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

type Props = {
  id: string
  label: string
  options: MonthOption[]
  value: string
  onChange: (id: string) => void
}

export default function MonthPicker({ id, label, options, value, onChange }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const current = options.find(o => o.id === value)
  const [view, setView] = useState<MonthOption>()
  const [preview, setPreview] = useState<MonthOption>()
  const region = view?.region ?? current?.region ?? options[0]?.region
  const regions = [...new Set(options.map(o => o.region))]
  const regional = options.filter(o => o.region === region)
  const years = [...new Set(regional.map(o => o.year))].sort((a, b) => a - b)
  const year = view?.year ?? current?.year ?? years.at(-1)
  const months = regional.filter(o => o.year === year)
  const period = current && `${names[current.month - 1].slice(0, 3)} ${current.year}`

  function browse(option: MonthOption) {
    setView(option)
    setPreview(option)
  }

  function open() {
    const start = current ?? options[0]
    browse(start)
    const el = dialog.current
    if (!el) return
    if (!el.open) el.showModal()
    // Focus after the region and year reset, including after a cancelled visit.
    requestAnimationFrame(() => {
      const node = dialog.current
      if (!node || !node.open) return
      const selected = node.querySelector<HTMLButtonElement>('[data-month-id][aria-pressed="true"]')
      const first = node.querySelector<HTMLButtonElement>('[data-month-id]')
      const target = selected ?? first
      target?.focus()
    })
  }

  return (
    <>
      <button type="button" className="month-picker" id={id} aria-label={current ? `${label}, ${current.region} · ${period}` : label}
        aria-haspopup="dialog" disabled={!options.length} onClick={open}>
        <span className="month-picker__value">{current ? <>{current.region} · <span style={{ whiteSpace: 'nowrap' }}>{period}</span></> : label}</span>
        <svg width="14" height="9" viewBox="0 0 14 9" aria-hidden="true"><path d="M1 1l6 6 6-6" stroke="currentColor" strokeWidth="1.6" fill="none" /></svg>
      </button>
      <dialog ref={dialog} className="month-dialog" aria-labelledby={id + '-heading'}
        onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation() }}
        onClick={e => { if (e.target === e.currentTarget) dialog.current?.close() }}>
        <div className="month-dialog__sheet">
          <header>
            <h2 id={id + '-heading'}>{label}</h2>
            <button type="button" aria-label="Close month picker" onClick={() => dialog.current?.close()}>×</button>
          </header>
          {regions.length > 1 ? (
            <div className="month-dialog__regions" role="group" aria-label="Region">
              {regions.map(r => {
                const candidates = options.filter(o => o.region === r)
                return <button type="button" key={r} data-month-region={r} aria-pressed={region === r}
                  onClick={() => browse(candidates.find(o => o.year === year && o.month === preview?.month) ?? candidates.find(o => o.year === year) ?? candidates[0])}>{r}</button>
              })}
            </div>
          ) : <strong>{region}</strong>}
          <div className="month-dialog__years" role="group" aria-label="Year">
            {years.map(y => <button type="button" key={y} data-month-year={y} aria-pressed={year === y}
              onClick={() => browse(regional.find(o => o.year === y && o.month === preview?.month) ?? regional.find(o => o.year === y)!)}>{y}</button>)}
          </div>
          <div className="month-dialog__grid" role="group" aria-label={`${region} ${year}`}
            onKeyDown={e => {
              const columns = getComputedStyle(e.currentTarget).gridTemplateColumns.split(' ').length
              const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }
              if (!steps[e.key]) return
              e.preventDefault()
              const cells = [...e.currentTarget.querySelectorAll('button')]
              let i = cells.indexOf(e.target as HTMLButtonElement) + steps[e.key]
              while (cells[i]?.disabled) i += steps[e.key]
              cells[i]?.focus()
            }}>
            {names.map((name, i) => {
              const option = months.find(o => o.month === i + 1)
              return (
                <button key={name} type="button" data-month-id={option?.id} disabled={!option}
                  aria-pressed={option?.id === value} aria-label={`${name} ${year}, ${!option ? 'unavailable' : option.complete ? 'complete' : 'partial coverage'}${option?.rawMismatch ? ', Raw mismatch' : ''}`}
                  onPointerMove={() => { if (option && option !== preview) setPreview(option) }} onFocus={() => setPreview(option)}
                  onClick={() => { if (option) { dialog.current?.close(); onChange(option.id) } }}>
                  {name}
                  {option && <i className={option.complete ? 'is-complete' : 'is-partial'} />}
                </button>
              )
            })}
          </div>
          <div className="month-dialog__key"><i className="is-complete" />Complete <i className="is-partial" />Partial coverage</div>
          {months.some(o => o.details) && <div className="month-dialog__detail">
            {preview?.details && <>{names[preview.month - 1].slice(0, 3)} · {preview.details}{preview.rawMismatch && ' · Raw mismatch'}</>}
          </div>}
        </div>
      </dialog>
    </>
  )
}
