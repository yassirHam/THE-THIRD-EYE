import { useMemo, useState } from 'react'
import { useT, useTextDir } from '../i18n'
import { useDataText } from '../i18n/data'
import OrezGuide, { WhyThisResult, type WhyDetailItem } from '../components/OrezGuide'
import type { ProfessorMood } from '../story/Professor'
import { SENSOR_LABEL, type AreaView, type CalendarEntry, type Sensor } from './model'
import { cellState, formatValue, highest, tally } from './view'

export type LabExperimentId = 'sensor-eye' | 'time-step' | 'region-shift'

const EXPERIMENT_ORDER: LabExperimentId[] = ['sensor-eye', 'time-step', 'region-shift']

/** One name per guided step, shown in the step bar and in Professor Orez's card. */
const LAB_STEPS = ['Look at the start', 'Change one thing', 'Compare side by side', 'What it means']

function meanObserved(entries: CalendarEntry[]): number | null {
  const vals = entries
    .filter((e) => cellState(e) === 'value' && typeof e.value === 'number')
    .map((e) => e.value as number)
  if (!vals.length) return null
  return vals.reduce((a, b) => a + b, 0) / vals.length
}

function SameScaleMiniChart({
  title,
  tag,
  entries,
  sharedMax,
  sensorTone,
  highlighted = false,
}: {
  title: string
  tag: string
  entries: CalendarEntry[]
  sharedMax: number
  sensorTone: Sensor
  highlighted?: boolean
}) {
  const t = useT()
  const d = useDataText()
  const counts = tally(entries)
  const top = highest(entries)
  const mean = meanObserved(entries)
  const firstLabel = entries[0]?.period ?? ''
  const lastLabel = entries[entries.length - 1]?.period ?? ''
  const [hovered, setHovered] = useState<CalendarEntry | null>(null)
  const activeEntry = hovered ?? top ?? null

  return (
    <section className={`orez-labpanel ${highlighted ? 'orez-labpanel--updated' : ''}`} aria-label={`${tag}: ${title}`}>
      <div className="orez-labpanel__head">
        <h2>{title}</h2>
        <span className="orez-labpanel__tag">{tag}</span>
      </div>

      <div className="orez-samechart">
        <div className="orez-samechart__scale">
          <span>{t('Shared scale max: {max}', { max: formatValue(sharedMax) })}</span>
          <span className="orez-samechart__readout" aria-live="polite">
            {activeEntry
              ? `${t(hovered ? 'Inspecting' : 'Peak')} · ${d(activeEntry.label)}: ${
                  cellState(activeEntry) === 'value' && typeof activeEntry.value === 'number'
                    ? formatValue(activeEntry.value)
                    : t(cellState(activeEntry))
                }`
              : t('Hover or focus a bar to inspect')}
          </span>
        </div>
        <div
          className="orez-samechart__bars"
          role="img"
          aria-label={t('{title} bar chart on shared 0 to {max} scale', { title, max: formatValue(sharedMax) })}
          onMouseLeave={() => setHovered(null)}
        >
          {entries.map((entry) => {
            const st = cellState(entry)
            const isPeak = top?.period === entry.period && st === 'value'
            const hPct =
              st === 'value' && typeof entry.value === 'number'
                ? Math.max(3, Math.min(100, (entry.value / Math.max(sharedMax, 0.01)) * 100))
                : 0
            return (
              <span
                key={entry.period}
                className="orez-samechart__slot"
                tabIndex={0}
                title={`${d(entry.label)}: ${st === 'value' && typeof entry.value === 'number' ? formatValue(entry.value) : t(st)}`}
                onMouseEnter={() => setHovered(entry)}
                onFocus={() => setHovered(entry)}
                onBlur={() => setHovered(null)}
              >
                {st === 'sealed' ? (
                  <span className="orez-samechart__bar orez-samechart__bar--sealed" />
                ) : st === 'value' ? (
                  <span
                    className={`orez-samechart__bar ${sensorTone === 'VIIRS' ? 'orez-samechart__bar--viirs' : ''} ${isPeak ? 'orez-samechart__bar--peak' : ''}`}
                    style={{ height: `${hPct.toFixed(1)}%` }}
                  />
                ) : (
                  <span className="orez-samechart__bar orez-samechart__bar--missing" />
                )}
              </span>
            )
          })}
        </div>
        <div className="orez-samechart__scale">
          <span>{d(firstLabel)}</span>
          <span>{t('Hatched = 2020–2021 sealed · Dashed = partial/missing')}</span>
          <span>{d(lastLabel)}</span>
        </div>
      </div>

      <dl className="ms__kv">
        <div>
          <dt>{t('Peak observed')}</dt>
          <dd>{top ? <><strong>{formatValue(top.value as number)}</strong> ({d(top.label)})</> : t('None')}</dd>
        </div>
        <div>
          <dt>{t('Mean observed')}</dt>
          <dd>{mean !== null ? formatValue(mean) : '—'}</dd>
        </div>
        <div>
          <dt>{t('Observed / partial')}</dt>
          <dd>{t('{a} complete · {b} partial', { a: counts.observed, b: counts.partial })}</dd>
        </div>
      </dl>
    </section>
  )
}

export interface GuidedLabProps {
  areas: AreaView[]
  areaId: string
  sensor: Sensor
  view: 'month' | 'week'
  fromStory: boolean
  experimentId: LabExperimentId
  onSelectExperiment: (id: LabExperimentId) => void
  step: number
  onStepChange: (next: number) => void
  paused: boolean
  onTogglePause: () => void
  onPickArea: (id: string) => void
  onSwitchSensor: (next: Sensor) => void
  onSwitchView: (next: 'month' | 'week') => void
  onOpenFullLab: () => void
}

export default function GuidedLab({
  areas,
  areaId,
  sensor,
  view,
  fromStory,
  experimentId,
  onSelectExperiment,
  step,
  onStepChange,
  paused,
  onTogglePause,
  onPickArea,
  onSwitchSensor,
  onSwitchView,
  onOpenFullLab,
}: GuidedLabProps) {
  const t = useT()
  const text = useTextDir()
  const d = useDataText()
  const caArea = areas.find((a) => /california/i.test(a.name)) ?? areas[0]
  const bcArea = areas.find((a) => /british columbia/i.test(a.name)) ?? areas[1] ?? areas[0]

  const expMeta = useMemo(() => {
    if (!caArea) return null
    const ca = d(caArea.name)
    const bc = d(bcArea.name)
    const aqua = t(SENSOR_LABEL.MODIS)
    if (experimentId === 'sensor-eye') {
      const orig = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
      const upd = caArea.entries.filter((e) => e.sensor === 'VIIRS' && e.resolution === 'month')
      return {
        id: experimentId,
        question: t('How does {place}’s fire record change when we switch only the satellite sensor?', { place: ca }),
        startLine1: t('Right now you’re looking at {place} through MODIS Aqua (1 km), where the peak month reaches {peak}.', { place: ca, peak: formatValue((highest(orig)?.value as number) ?? 0) }),
        startLine2: t('Let’s change only the satellite sensor and hold the land and years constant.'),
        controlTitle: t('satellite control'),
        controlExplain1: t('Switch the sensor below from MODIS Aqua (1 km) to VIIRS (1 km grid from 750 m observations).'),
        controlExplain2: t('Same California land and calendar years — only the satellite eye changes.'),
        changeActionLabel: t('Switch to VIIRS · 1 km grid'),
        origTitle: `${ca} · ${aqua}`,
        updTitle: `${ca} · ${t(SENSOR_LABEL.VIIRS)}`,
        origSensor: 'MODIS' as Sensor,
        updSensor: 'VIIRS' as Sensor,
        origEntries: orig,
        updEntries: upd,
        applyStart: () => {
          onPickArea(caArea.id)
          onSwitchSensor('MODIS')
          onSwitchView('month')
        },
        applyChange: () => {
          onPickArea(caArea.id)
          onSwitchSensor('VIIRS')
          onSwitchView('month')
        },
      }
    }

    if (experimentId === 'time-step') {
      const orig = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
      const upd = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'week')
      return {
        id: experimentId,
        question: t('How does {place}’s fire curve change when we switch from Monthly to Weekly?', { place: ca }),
        startLine1: t('Monthly averages smooth {place}’s MODIS Aqua peak down to {peak}.', { place: ca, peak: formatValue((highest(orig)?.value as number) ?? 0) }),
        startLine2: t('Let’s change only the time step to Weekly while keeping the exact same satellite and region.'),
        controlTitle: t('time-step control'),
        controlExplain1: t('Switch the time step below from Monthly to Weekly.'),
        controlExplain2: t('Same California land and same MODIS Aqua eye — only the time window narrows.'),
        changeActionLabel: t('Switch to Weekly'),
        origTitle: `${ca} · ${t('MODIS Aqua (Monthly)')}`,
        updTitle: `${ca} · ${t('MODIS Aqua (Weekly)')}`,
        origSensor: 'MODIS' as Sensor,
        updSensor: 'MODIS' as Sensor,
        origEntries: orig,
        updEntries: upd,
        applyStart: () => {
          onPickArea(caArea.id)
          onSwitchSensor('MODIS')
          onSwitchView('month')
        },
        applyChange: () => {
          onPickArea(caArea.id)
          onSwitchSensor('MODIS')
          onSwitchView('week')
        },
      }
    }

    // region-shift
    const orig = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
    const upd = bcArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
    return {
      id: experimentId,
      question: t('How does the fire pattern change when we switch only the region ({a} → {b})?', { a: ca, b: bc }),
      startLine1: t('In {place}, MODIS Aqua peaks at {peak} across monthly fire seasons.', { place: ca, peak: formatValue((highest(orig)?.value as number) ?? 0) }),
      startLine2: t('Let’s switch only the region to {place} on the same satellite and vertical scale.', { place: bc }),
      controlTitle: t('region control'),
      controlExplain1: t('Switch the region below from {a} to {b}.', { a: ca, b: bc }),
      controlExplain2: t('Same MODIS Aqua sensor and monthly calendar — only the landscape changes.'),
      changeActionLabel: t('Switch region to {place}', { place: bc }),
      origTitle: `${ca} · ${t('MODIS Aqua (Monthly)')}`,
      updTitle: `${bc} · ${t('MODIS Aqua (Monthly)')}`,
      origSensor: 'MODIS' as Sensor,
      updSensor: 'MODIS' as Sensor,
      origEntries: orig,
      updEntries: upd,
      applyStart: () => {
        onPickArea(caArea.id)
        onSwitchSensor('MODIS')
        onSwitchView('month')
      },
      applyChange: () => {
        onPickArea(bcArea.id)
        onSwitchSensor('MODIS')
        onSwitchView('month')
      },
    }
  }, [bcArea, caArea, d, experimentId, onPickArea, onSwitchSensor, onSwitchView, t])

  if (!expMeta) {
    return (
      <section className="ms__card">
        <p className="ms__sub">{t('Loading Lab calendars…')}</p>
      </section>
    )
  }

  const origTop = highest(expMeta.origEntries)
  const updTop = highest(expMeta.updEntries)
  const origPeak = (origTop?.value as number) ?? 0
  const updPeak = (updTop?.value as number) ?? 0
  const sharedMax = Math.max(origPeak, updPeak, 0.05)
  const origCounts = tally(expMeta.origEntries)
  const updCounts = tally(expMeta.updEntries)
  const origMean = meanObserved(expMeta.origEntries)
  const updMean = meanObserved(expMeta.updEntries)

  // Plain computation (not a hook): it runs after the early return above, so it must not be useMemo.
  const conclusions = (() => {
    const ca = d(caArea?.name ?? '')
    const bc = d(bcArea?.name ?? '')
    const peaks = { a: formatValue(origPeak), b: formatValue(updPeak) }
    const when = { when1: d(origTop?.label ?? '—'), when2: d(updTop?.label ?? '—') }
    if (experimentId === 'sensor-eye') {
      const ratio = updPeak > 0 ? (origPeak / updPeak).toFixed(2) : '—'
      return {
        oz1: t('Switching from MODIS Aqua to VIIRS moved the peak bar from {a} to {b} ({ratio}× ratio) on the exact same vertical scale.', { ...peaks, ratio }),
        oz2: t('Because raw values shift with the sensor eye, you must calibrate before comparing across a satellite handover.'),
        changed: t('Peak rate shifted from {a} ({when1}) to {b} ({when2}); partial/incomplete periods changed from {n1} to {n2}.', { ...peaks, ...when, n1: origCounts.partial, n2: updCounts.partial }),
        same: t('Same {place} footprint, same late-summer fire timing, and the same hatched 2020–2021 sealed holdout window.', { place: ca }),
        conclude: t('Never plot or compare raw MODIS and VIIRS fire rates as one unbroken line — sensor-level scaling and coverage checks are required first.'),
      }
    }
    if (experimentId === 'time-step') {
      return {
        oz1: t('Switching from Monthly to Weekly raised the visible peak from {a} to {b} on the exact same scale.', peaks),
        oz2: t('Short intense burn weeks stand out sharply, while monthly averages smooth those spikes across calmer days.'),
        changed: t('Peak observed intensity rose from {a} ({when1}) to {b} ({when2}) across {n} observed weeks.', { ...peaks, ...when, n: updCounts.observed }),
        same: t('Same {place} land, same MODIS Aqua (1 km) sensor, and the same multi-year fire seasons and 2020–2021 sealed window.', { place: ca }),
        conclude: t('Monthly calendars show the usual fire season, while weekly calendars expose short acute wildfire surges.'),
      }
    }
    return {
      oz1: t('Switching from {place1} to {place2} changed the peak from {a} to {b} on the shared scale.', { ...peaks, place1: ca, place2: bc }),
      oz2: t('Different fire regimes behave differently, which is why cross-sensor calibration is fitted separately per region.'),
      changed: t('Peak monthly rate shifted from {a} ({place1}) to {b} ({place2}), with mean observed rate {m1} vs. {m2}.', { ...peaks, place1: ca, place2: bc, m1: origMean !== null ? formatValue(origMean) : '—', m2: updMean !== null ? formatValue(updMean) : '—' }),
      same: t('Same MODIS Aqua (1 km) instrument, same clear-sky denominator unit, and the same 2020–2021 sealed evaluation window.'),
      conclude: t('A calibration factor fitted in one region cannot be blindly copied to another region or uncalibrated city.'),
    }
  })()

  const whyDetails: WhyDetailItem[] = [
    { label: 'Original series', value: `${expMeta.origTitle} (${origCounts.observed} observed · ${origCounts.partial} partial · peak ${formatValue(origPeak)})` },
    { label: 'Updated series', value: `${expMeta.updTitle} (${updCounts.observed} observed · ${updCounts.partial} partial · peak ${formatValue(updPeak)})` },
    { label: 'Shared chart scale', value: `0.0000 to ${formatValue(sharedMax)} (locked identical Y-axis for both panels)` },
    { label: 'Unit', value: 'Detected fire cell-days per 1,000 usable clear land cell-days (R = 1000 · ΣD / ΣO)' },
    { label: 'Sensors & products', value: 'MODIS Aqua (MODIS/061/MYD14A1 · 1 km) & VIIRS SNPP (NASA/VIIRS/002/VNP14A1 · 1 km grid from 750 m observations)' },
    { label: 'Sealed window & limits', value: '2020–2021 hatched as sealed holdout (not zero, not missing); NASA FIRMS points excluded' },
  ]

  const nextExperiment = () => {
    const idx = EXPERIMENT_ORDER.indexOf(experimentId)
    const nextId = EXPERIMENT_ORDER[(idx + 1) % EXPERIMENT_ORDER.length]
    onSelectExperiment(nextId)
    if (caArea) {
      onPickArea(caArea.id)
      onSwitchSensor('MODIS')
      onSwitchView('month')
    }
    onStepChange(1)
  }

  const resetExperiment = () => {
    expMeta.applyStart()
    onStepChange(1)
  }

  const directIntro = t(fromStory
    ? 'Continuing from Story Mode — Lab lets you change one variable at a time and compare before vs. after.'
    : 'Lab answers “How does the result change when I change one thing?” using real NASA fire calendars.')

  const stepConfig = (() => {
    if (step === 1) {
      return {
        stepTitle: t(LAB_STEPS[0]),
        lines: [expMeta.startLine1, expMeta.startLine2],
        mood: 'thinking' as ProfessorMood,
        fromStoryNote: directIntro,
        primaryAction: {
          label: `${t('Next: change one thing')} ${t('→')}`,
          onClick: () => {
            expMeta.applyStart()
            onStepChange(2)
          },
        },
        secondaryActions: [
          { label: t('Try another experiment'), onClick: nextExperiment },
          { label: t('Open in Expert'), onClick: onOpenFullLab },
        ],
      }
    }
    if (step === 2) {
      return {
        stepTitle: t(LAB_STEPS[1]),
        lines: [expMeta.controlExplain1, expMeta.controlExplain2],
        mood: 'explaining' as ProfessorMood,
        fromStoryNote: null,
        primaryAction: {
          label: expMeta.changeActionLabel,
          onClick: () => {
            expMeta.applyChange()
            onStepChange(3)
          },
        },
        secondaryActions: [{ label: t('Open in Expert'), onClick: onOpenFullLab }],
      }
    }
    if (step === 3) {
      return {
        stepTitle: t(LAB_STEPS[2]),
        lines: [
          t('Here are your original and updated calendars side by side on the exact same vertical scale and unit.'),
          t('Compare the peak heights, seasonal timing, and missing/sealed bars before reading the takeaway.'),
        ],
        mood: 'reveal' as ProfessorMood,
        fromStoryNote: null,
        primaryAction: {
          label: `${t('Next: what it means')} ${t('→')}`,
          onClick: () => onStepChange(4),
        },
        secondaryActions: [
          { label: t('Reset experiment'), onClick: resetExperiment },
          { label: t('Open in Expert'), onClick: onOpenFullLab },
        ],
      }
    }
    return {
      stepTitle: t(LAB_STEPS[3]),
      lines: [conclusions.oz1, conclusions.oz2],
      mood: 'correct' as ProfessorMood,
      fromStoryNote: null,
      primaryAction: {
        label: `${t('Try another experiment')} ${t('→')}`,
        onClick: nextExperiment,
      },
      secondaryActions: [
        { label: t('Reset experiment'), onClick: resetExperiment },
        { label: t('Open in Expert'), onClick: onOpenFullLab },
      ],
    }
  })()

  return (
    <div className={`orez-stage ${paused ? 'orez-stage--paused' : ''}`} {...text}>
      <div className="orez-stage__rail">
        <OrezGuide
          step={step}
          totalSteps={4}
          stepTitle={stepConfig.stepTitle}
          question={expMeta.question}
          lines={stepConfig.lines}
          mood={stepConfig.mood}
          layout="rail"
          paused={paused}
          onTogglePause={onTogglePause}
          canGoBack={step > 1}
          onBack={() => {
            if (step === 3) expMeta.applyStart()
            onStepChange(Math.max(1, step - 1))
          }}
          primaryAction={stepConfig.primaryAction}
          secondaryActions={stepConfig.secondaryActions}
          fromStoryNote={stepConfig.fromStoryNote}
          primaryTour="lab-next"
        />
      </div>

      <div className="orez-stage__main">
      <ol className="orez-steps" aria-label={t('Step {n} of {total}', { n: step, total: 4 })}>
        {LAB_STEPS.map((name, i) => {
          const n = i + 1
          const state = n < step ? 'done' : n === step ? 'now' : 'todo'
          return (
            <li key={name} className={`orez-steps__item is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
              {state === 'done' ? (
                <button type="button" onClick={() => { if (n <= 2) expMeta.applyStart(); onStepChange(n) }}>
                  <span className="orez-steps__n" aria-hidden="true">✓</span>{t(name)}
                </button>
              ) : (
                <span><span className="orez-steps__n" aria-hidden="true">{n}</span>{t(name)}</span>
              )}
            </li>
          )
        })}
      </ol>
      {/* EXPERIMENT PICKER STRIP */}
      <div className="wb__quickbar" role="group" aria-label={t('Choose a controlled Lab experiment')} data-tour="lab-experiments">
        <span className="wb__quicklabel">{t('What to change:')}</span>
        <div className="wb__quickchips">
          <button
            type="button"
            className={`chip ${experimentId === 'sensor-eye' ? '' : 'chip--quiet'}`}
            aria-pressed={experimentId === 'sensor-eye'}
            onClick={() => {
              onSelectExperiment('sensor-eye')
              if (caArea) { onPickArea(caArea.id); onSwitchSensor('MODIS'); onSwitchView('month') }
              onStepChange(1)
            }}
          >
            {t('The satellite (MODIS → VIIRS)')}
          </button>
          <button
            type="button"
            className={`chip ${experimentId === 'time-step' ? '' : 'chip--quiet'}`}
            aria-pressed={experimentId === 'time-step'}
            onClick={() => {
              onSelectExperiment('time-step')
              if (caArea) { onPickArea(caArea.id); onSwitchSensor('MODIS'); onSwitchView('month') }
              onStepChange(1)
            }}
          >
            {t('The time step (monthly → weekly)')}
          </button>
          <button
            type="button"
            className={`chip ${experimentId === 'region-shift' ? '' : 'chip--quiet'}`}
            aria-pressed={experimentId === 'region-shift'}
            onClick={() => {
              onSelectExperiment('region-shift')
              if (caArea) { onPickArea(caArea.id); onSwitchSensor('MODIS'); onSwitchView('month') }
              onStepChange(1)
            }}
          >
            {t('The region (California → British Columbia)')}
          </button>
        </div>
      </div>

      {/* LIVE HIGHLIGHTED LAB CONTROL (OPERATES THE REAL LAB STATE) */}
      <section className={`wb__toolbar lab__controls ${step === 2 ? 'orez-control-spot' : ''}`} aria-label={t('Active Lab experiment control')} data-tour="lab-control">
        {experimentId === 'sensor-eye' && (
          <div className="wb__ctrlgroup">
            <span className="wb__ctrllabel">{t('Active control · Satellite eye ({place}, Monthly)', { place: d(caArea?.name ?? '') })}</span>
            <div className="wb__eyetoggle" role="group" aria-label={t('Choose satellite sensor')}>
              <button
                type="button"
                className={`wb__eyebtn ${sensor === 'MODIS' ? 'is-modis' : ''}`}
                aria-pressed={sensor === 'MODIS'}
                onClick={() => { onSwitchSensor('MODIS'); if (step >= 3) onStepChange(2) }}
              >
                MODIS Aqua · 1 km ({t('Original')})
              </button>
              <button
                type="button"
                className={`wb__eyebtn ${sensor === 'VIIRS' ? 'is-viirs' : ''} ${step === 2 ? 'orez-control-spot' : ''}`}
                aria-pressed={sensor === 'VIIRS'}
                onClick={() => { onSwitchSensor('VIIRS'); onStepChange(3) }}
              >
                {t('VIIRS · 1 km grid')}{step === 2 ? ` (${t('Click to switch')})` : ''}
              </button>
            </div>
          </div>
        )}

        {experimentId === 'time-step' && (
          <div className="wb__ctrlgroup">
            <span className="wb__ctrllabel">{t('Active control · Time step ({place}, MODIS Aqua)', { place: d(caArea?.name ?? '') })}</span>
            <div className="lab__switch" role="group" aria-label={t('Resolution')}>
              <button
                type="button"
                className="chip"
                aria-pressed={view === 'month'}
                onClick={() => { onSwitchView('month'); if (step >= 3) onStepChange(2) }}
              >
                {t('Monthly')} ({t('Original')})
              </button>
              <button
                type="button"
                className={`chip ${step === 2 ? 'orez-control-spot' : ''}`}
                aria-pressed={view === 'week'}
                onClick={() => { onSwitchView('week'); onStepChange(3) }}
              >
                {t('Weekly')}{step === 2 ? ` (${t('Click to switch')})` : ''}
              </button>
            </div>
          </div>
        )}

        {experimentId === 'region-shift' && (
          <div className="wb__ctrlgroup">
            <span className="wb__ctrllabel">{t('Active control · Region (MODIS Aqua, Monthly)')}</span>
            <div className="lab__switch" role="group" aria-label={t('Region comparison')}>
              <button
                type="button"
                className="chip"
                aria-pressed={areaId === caArea?.id}
                onClick={() => { if (caArea) onPickArea(caArea.id); if (step >= 3) onStepChange(2) }}
              >
                {d(caArea?.name ?? 'California')} ({t('Original')})
              </button>
              <button
                type="button"
                className={`chip ${step === 2 ? 'orez-control-spot' : ''}`}
                aria-pressed={areaId === bcArea?.id}
                onClick={() => { if (bcArea) onPickArea(bcArea.id); onStepChange(3) }}
              >
                {d(bcArea?.name ?? 'British Columbia')}{step === 2 ? ` (${t('Click to switch')})` : ''}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* STEPS 1 & 2: STARTING CHART VISIBLE */}
      {(step === 1 || step === 2) && (
        <div data-tour="lab-graph">
          <SameScaleMiniChart
            title={expMeta.origTitle}
            tag={t('Starting result')}
            entries={expMeta.origEntries}
            sharedMax={origPeak || 0.05}
            sensorTone={expMeta.origSensor}
          />
        </div>
      )}

      {/* STEPS 3 & 4: ORIGINAL AND UPDATED SIDE-BY-SIDE ON IDENTICAL SCALE & UNIT */}
      {(step === 3 || step === 4) && (
        <div data-tour="lab-graph" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="orez-delta-strip" role="status">
            <span>
              {t('Same vertical scale (0 to {max}). Peak changed from', { max: formatValue(sharedMax) })}{' '}
              <strong>{formatValue(origPeak)}</strong> {t('→')} <strong>{formatValue(updPeak)}</strong>
              {origPeak > 0 && updPeak > 0 ? ` (×${(origPeak / updPeak).toFixed(2)})` : ''}
            </span>
            <span>{t('Unit: fire cell-days / 1,000 clear')}</span>
          </div>
          <div className="orez-labpair">
            <SameScaleMiniChart
              title={expMeta.origTitle}
              tag={t('Original')}
              entries={expMeta.origEntries}
              sharedMax={sharedMax}
              sensorTone={expMeta.origSensor}
            />
            <SameScaleMiniChart
              title={expMeta.updTitle}
              tag={t('Updated (after 1 change)')}
              entries={expMeta.updEntries}
              sharedMax={sharedMax}
              sensorTone={expMeta.updSensor}
              highlighted
            />
          </div>

          {step === 4 && (
            <section className="ms__card" aria-label={t('Experiment conclusions')}>
              <div className="orez-takeaways">
                <div className="orez-takeaway">
                  <h4>{t('What changed')}</h4>
                  <p>{conclusions.changed}</p>
                </div>
                <div className="orez-takeaway">
                  <h4>{t('What stayed the same')}</h4>
                  <p>{conclusions.same}</p>
                </div>
                <div className="orez-takeaway">
                  <h4>{t('What you can conclude')}</h4>
                  <p>{conclusions.conclude}</p>
                </div>
              </div>
              <WhyThisResult
                summary={t('Both calendars use the identical vertical ceiling ({max}) and unit so differences reflect only the single changed variable.', { max: formatValue(sharedMax) })}
                details={whyDetails}
              />
            </section>
          )}

          {step === 3 && (
            <section className="ms__card">
              <WhyThisResult
                summary={t('Both panels are locked to the same scale, 0 to {max}, in the same unit so you can compare bar heights directly.', { max: formatValue(sharedMax) })}
                details={whyDetails}
              />
            </section>
          )}
        </div>
      )}

      </div>
    </div>
  )
}
