import { useRef } from 'react'

interface Choice {
  id: string
  title: string
  description: string
  short?: string
}

interface Props {
  id: string
  label: string
  title: string
  value: string
  options: Choice[]
  onChange: (id: string) => void
}

export default function SimulatorChoice({ id, label, title, value, options, onChange }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const active = options.find(option => option.id === value)!
  return (
    <>
      <button type="button" id={id} className="cf-setting" aria-haspopup="dialog" aria-controls={id + '-dialog'}
        onClick={() => {
          dialog.current?.showModal()
          dialog.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
        }}>
        <span>{label}</span>
        <strong>{active.short ?? active.title}</strong>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 6l5 5 5-5" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </button>
      <dialog className="cf-choice" ref={dialog} id={id + '-dialog'} aria-labelledby={id + '-title'}
        onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close() }}>
        <div>
          <header>
            <h3 id={id + '-title'}>{title}</h3>
            <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
          </header>
          {options.map(option => (
            <button key={option.id} type="button" data-choice={option.id} aria-pressed={option.id === value}
              onClick={() => {
                dialog.current?.close()
                if (value !== option.id) onChange(option.id)
              }}>
              <strong>{option.title}</strong>
              <span>{option.description}</span>
            </button>
          ))}
        </div>
      </dialog>
    </>
  )
}
