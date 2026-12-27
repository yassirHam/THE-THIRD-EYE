import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { markScienceBriefingSeen, wantsScienceBriefing } from '../lib/firstVisit'
import { prefersReducedMotion } from '../lib/random'
import Hud from '../components/Hud'
import { useT, useTextDir } from '../i18n'
import { EnglishOnly } from '../i18n/LangSelect'
import SiteNav from '../components/SiteNav'
import { Name } from '../components/Keep'
import { ModeSwitch, arrivedFromStory, useExperienceMode } from '../components/OrezGuide'
import SpotlightTour, { type TourStep } from '../components/SpotlightTour'
import AreaMap from '../lab/AreaMap'
import BeforeAfter from '../lab/BeforeAfter'
import BurnCalendar from '../lab/BurnCalendar'
import Calendar from '../lab/Calendar'
import Chart from '../lab/Chart'
import Comparison from '../lab/Comparison'
import Composition from '../lab/Composition'
import EvidenceLevel from '../lab/EvidenceLevel'
import EvidencePanel from '../lab/EvidencePanel'
import GuidedLab, { type LabExperimentId } from '../lab/GuidedLab'
import LongCaliforniaCalendar from '../lab/LongCaliforniaCalendar'
import PeriodDetail from '../lab/PeriodDetail'
import { loadGlobalCities, loadRegionalTransferReports } from '../lab/globalCitiesLoader'
import { benchmarkMonths } from '../lab/correction'
import { loadBenchmark, type SensorSwitchBenchmark } from '../mission/benchmarkLoader'
import { evidenceLevel } from '../lab/locationEvidence'
import { labPlaces, type LabPlace } from '../lab/places'
import { findingVisible } from '../lab/adapter'
import { loadBundle } from '../lab/loader'
import { SENSOR_LABEL, labView as placeholderView, type LabView, type Sensor } from '../lab/model'
import { cellState, formatValue, highest, tally, yearOf, yearsOf } from '../lab/view'
import './lab.css'
import './workbench.css'
import './evidence.css'
import { setPageTitle } from '../content/pageTitles'

const AnalystWorkspace = lazy(() => import('../lab/AnalystWorkspace'))
const ReliabilityLabPanel = lazy(() => import('../lab/ReliabilityLabPanel'))
type LabTab = 'calendar' | 'history' | 'evidence' | 'limits' | 'csv'
const VALID_LAB_TABS: readonly LabTab[] = ['calendar', 'history', 'evidence', 'limits', 'csv']
type GuidePresetId = 'compare-eyes' | 'sealed-window' | 'peak-month' | 'partial-days' | null

export default function Lab() {
  const t = useT()
  const text = useTextDir()
  const location = useLocation()
  const navigate = useNavigate()

  // The Science Film is optional: a dismissible banner replaces the old forced redirect.
  const [showFilmBanner, setShowFilmBanner] = useState(() => wantsScienceBriefing(location.search) && !arrivedFromStory(location.search))
  const dismissFilmBanner = () => {
    markScienceBriefingSeen()
    setShowFilmBanner(false)
  }
  const [mode, setMode] = useExperienceMode(location.search)
  const [fromStory] = useState(() => arrivedFromStory(location.search))
  const [guideStep, setGuideStep] = useState(1)
  // A direct link to the annex opens it; otherwise it stays folded and loads nothing.
  const [researchOpen, setResearchOpen] = useState(() => location.hash === '#reliability-lab')
  const [guidePaused, setGuidePaused] = useState(false)
  const [experimentId, setExperimentId] = useState<LabExperimentId>('sensor-eye')
  const [tourNonce, setTourNonce] = useState(0)

  const [labTab, setLabTab] = useState<LabTab>(() => {
    const t = new URLSearchParams(location.search).get('tab')
    return t && (VALID_LAB_TABS as readonly string[]).includes(t) ? (t as LabTab) : 'calendar'
  })
  const [historyEra, setHistoryEra] = useState<string>('all')
  const [view, setView] = useState<'month' | 'week'>('month')
  const [areaId, setAreaId] = useState(placeholderView.areas[0]?.id ?? '')
  // Northern Morocco or a city chosen in the expert calendar; null means a full evaluated region.
  const [placeId, setPlaceId] = useState<string | null>(null)
  const [places, setPlaces] = useState<LabPlace[]>([])
  const [bench, setBench] = useState<SensorSwitchBenchmark | null>(null)
  const [sensor, setSensor] = useState<Sensor>('MODIS')
  const [showTable, setShowTable] = useState(false)
  const [chart, setChart] = useState<'calendar' | 'bars' | 'correction'>('calendar')
  const [year, setYear] = useState<'all' | number>('all')
  const [period, setPeriod] = useState<string | undefined>()
  const [liveView, setLiveView] = useState<LabView>(placeholderView)
  const [loaded, setLoaded] = useState(false)
  const [activeGuide, setActiveGuide] = useState<GuidePresetId>(null)
  const [showUnitHelp, setShowUnitHelp] = useState(false)

  const area = liveView.areas.find((item) => item.id === areaId)
  const place = places.find((item) => item.id === placeId)
  const shown = place ?? area
  // Cities and northern Morocco only have monthly values.
  const step = place ? 'month' : view
  const series = useMemo(() => shown?.entries.filter((entry) => entry.sensor === sensor && entry.resolution === step) ?? [], [shown, sensor, step])
  const years = useMemo(() => yearsOf(series), [series])
  const correction = useMemo(() => place?.correction ?? benchmarkMonths(bench, areaId), [place, bench, areaId])
  const entries = useMemo(() => (year === 'all' ? series : series.filter((entry) => yearOf(entry) === year)), [series, year])
  const counts = useMemo(() => tally(entries), [entries])
  const top = useMemo(() => highest(entries), [entries])

  // Auto-select the highest observed period if nothing is picked so PeriodDetail starts useful.
  const effectivePeriod = period ?? top?.period
  const sealedYear = year === 2020 || year === 2021
  const canCompare = correction.length > 0 && step === 'month' && (year === 'all' || year >= 2022)
  // One chart at a time. A place without a tested correction falls back to its calendar.
  const chartShown = chart === 'correction' && !canCompare ? 'calendar' : chart
  const selected = entries.find((entry) => entry.period === effectivePeriod)

  useEffect(() => {
    const base = `${import.meta.env.BASE_URL}artifacts/`
    loadBundle(base).then((res) => {
      if (res.areas.length > 0 || (res.evidence?.length ?? 0) > 0) {
        setLiveView(res)
        if (res.areas.length > 0) setAreaId(res.areas[0]?.id ?? '')
      }
    }).catch(() => {}).finally(() => setLoaded(true))
  }, [])

  useEffect(() => {
    const base = `${import.meta.env.BASE_URL}artifacts/`
    Promise.all([loadGlobalCities(base), loadRegionalTransferReports(base)])
      .then(([cities, transfers]) => setPlaces(labPlaces(cities, transfers))).catch(() => {})
    loadBenchmark(base).then(setBench).catch(() => {})
  }, [])

  useEffect(() => { setPageTitle('/lab') }, [])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const t = params.get('tab')
    const nextTab: LabTab = t && (VALID_LAB_TABS as readonly string[]).includes(t) ? (t as LabTab) : 'calendar'
    setLabTab((prev) => (prev === nextTab ? prev : nextTab))
    if (nextTab !== 'calendar' && mode === 'guided') {
      setMode('expert')
    }
  }, [location.search, mode, setMode])

  useEffect(() => {
    if (labTab !== 'evidence' || location.hash !== '#reliability-lab') return
    const target = document.getElementById('reliability-lab') ?? document.getElementById('reliability-lab-anchor')
    if (target) {
      target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    }
  }, [labTab, location.hash, loaded])

  const pickArea = (id: string) => {
    setPlaceId(null)
    setAreaId(id)
    setPeriod(undefined)
    setYear('all')
  }

  // The map calls this for every city; only the places in the menu have a calendar.
  const pickPlace = useCallback((id: string) => {
    if (!places.some((item) => item.id === id)) return
    setPlaceId(id)
    setPeriod(undefined)
    setYear('all')
    setActiveGuide(null)
  }, [places])

  const switchSensor = (next: Sensor) => {
    setSensor(next)
    setPeriod(undefined)
  }

  const runGuide = (id: Exclude<GuidePresetId, null>) => {
    setActiveGuide(id)
    setView('month')
    setYear('all')
    const currentArea = area ?? liveView.areas[0]
    if (!currentArea) return

    if (id === 'compare-eyes') {
      setSensor('MODIS')
      const modisMonths = currentArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
      const peak = highest(modisMonths)
      setPeriod(peak?.period)
    } else if (id === 'sealed-window') {
      const sealed = currentArea.entries.find((e) => e.sensor === sensor && e.resolution === 'month' && cellState(e) === 'sealed')
      if (sealed) setPeriod(sealed.period)
      else setPeriod(undefined)
    } else if (id === 'peak-month') {
      const targetSeries = currentArea.entries.filter((e) => e.sensor === sensor && e.resolution === 'month')
      const peak = highest(targetSeries)
      setPeriod(peak?.period)
    } else if (id === 'partial-days') {
      const viirsMonths = currentArea.entries.filter((e) => e.sensor === 'VIIRS' && e.resolution === 'month')
      const partial = viirsMonths.find((e) => e.coverage === 'partial' || cellState(e) === 'partial' || cellState(e) === 'unavailable')
      setSensor('VIIRS')
      setPeriod(partial?.period)
    }
  }

  /** The period buttons sit below the chart they change. */
  const showCalendar = () => {
    setChart('calendar')
    document.getElementById('calendar-title')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }

  const guideBanner = useMemo(() => {
    if (!activeGuide) return null
    if (activeGuide === 'compare-eyes') {
      return {
        title: `Comparing the two satellite eyes for ${area?.name ?? 'this region'}`,
        text: sensor === 'MODIS'
          ? 'You are viewing MODIS Aqua. Switch to VIIRS to compare detection rates on the same 1 km grid.'
          : 'VIIRS uses 750 m observations to build its daily 1 km grid. Even on the same grid the sensors can detect different fires.',
        actionLabel: sensor === 'MODIS' ? 'Switch eye to VIIRS →' : 'Switch back to MODIS Aqua →',
        onAction: () => switchSensor(sensor === 'MODIS' ? 'VIIRS' : 'MODIS'),
      }
    }
    if (activeGuide === 'sealed-window') {
      return {
        title: 'Inspecting the 2020–2021 sealed evaluation window',
        text: 'Hatched bars and "S" cells mark 2020–2021: held back for independent blind evaluation. They are neither zero fire nor missing satellite files.',
        actionLabel: 'Open Stage A evidence →',
        onAction: () => switchLabTab('evidence'),
      }
    }
    if (activeGuide === 'peak-month') {
      return {
        title: `Inspecting peak observed month (${top?.label ?? 'selected'})`,
        text: 'The highest-rate period is highlighted in the calendar and in the bars. See Selected Period below to inspect its seasonal label and comparison eligibility.',
        actionLabel: null,
        onAction: null,
      }
    }
    return {
      title: 'Inspecting partial & incomplete satellite coverage',
      text: 'Split cells and dashed bars indicate months where daily satellite files were incomplete. THE THIRD EYE never fills missing days with zero.',
      actionLabel: 'Open missing-days case in Mission →',
      onAction: null,
    }
  }, [activeGuide, area?.name, sensor, top?.label])

  const switchLabTab = (next: LabTab) => {
    setLabTab(next)
    const nextMode = next !== 'calendar' && mode === 'guided' ? 'expert' : mode
    if (nextMode !== mode) {
      setMode(nextMode)
    }
    const params = new URLSearchParams(location.search)
    params.set('mode', nextMode)
    if (next === 'calendar') {
      params.delete('tab')
    } else {
      params.set('tab', next)
    }
    const nextHash = next === 'evidence' ? location.hash : ''
    const searchStr = params.toString()
    navigate({ pathname: location.pathname, search: searchStr ? `?${searchStr}` : '', hash: nextHash }, { replace: true })
  }

  const handleModeChange = (next: 'guided' | 'expert') => {
    setMode(next)
    const nextTab: LabTab = next === 'guided' ? 'calendar' : labTab
    if (next === 'guided') {
      setLabTab('calendar')
    }
    const params = new URLSearchParams(location.search)
    params.set('mode', next)
    if (nextTab === 'calendar') {
      params.delete('tab')
    } else {
      params.set('tab', nextTab)
    }
    const nextHash = nextTab === 'evidence' ? location.hash : ''
    const searchStr = params.toString()
    navigate({ pathname: location.pathname, search: searchStr ? `?${searchStr}` : '', hash: nextHash }, { replace: true })
  }

  const effectiveMode = labTab !== 'calendar' ? 'expert' : mode

  const labTourKey = labTab === 'calendar' ? (effectiveMode === 'guided' ? 'lab' : 'lab-expert') : 'lab-' + labTab
  const labTourSteps: TourStep[] = useMemo(() => {
    if (labTab === 'history') return [
      { id: 'years', selector: '.wb__orientation', title: 'Read the long record', body: 'Follow California from July 2002 through December 2025. Watch for changes in the available satellites.' },
      { id: 'filter', selector: '.wb__eras', title: 'Choose an era', body: 'Filter the calendar to a period of interest. Check which instrument supplied the observations before comparing months.' },
    ]
    if (labTab === 'csv') return [
      { id: 'daily', selector: '.csv-audit__head', title: 'Explore daily observations', body: 'Start with the synthetic sample to see how daily observations become monthly comparisons.' },
      { id: 'sample', selector: '.csv-audit__actions', title: 'Use your own data', body: 'Download the template for the expected columns. Keep missing observations separate from observed days with zero detections.' },
    ]
    if (labTab === 'evidence') return [
      { id: 'proof', selector: '.wb__orientation', title: 'Check the calibration', body: 'The multiplier comes from overlapping observations in 2016–2018. Check how it performs on 2019, a different year.' },
      { id: 'sources', selector: '[data-tour="lab-tabs"]', title: 'Follow the evidence', body: 'Read the regional checks below, then open Limits to see which conclusions the data can support.' },
    ]
    if (labTab === 'limits') return [
      { id: 'limits', selector: '.wb__limits .wb__orientation', title: 'Before using a result', body: 'Read the limits on coverage, geography and interpretation. A detected fire signal does not measure the area burned.' },
    ]
    if (effectiveMode === 'guided') {
      return [
        {
          id: 'lab-mode',
          selector: '[data-tour="lab-mode"]',
          title: 'Guided experiments or Full Lab + Map',
          body: 'Start in Guided to change one variable at a time with Professor Orez, or click Expert for the interactive 62-city Leaflet map and full fire calendars.',
          actionHint: 'Your selected region, satellite, and resolution stay preserved when you switch.',
        },
        {
          id: 'lab-experiments',
          selector: '[data-tour="lab-experiments"]',
          title: 'Pick one controlled experiment',
          body: 'Click here to test switching satellites (MODIS → VIIRS), switching time step (Monthly → Weekly), or comparing California vs. British Columbia.',
        },
        {
          id: 'lab-graph',
          selector: '[data-tour="lab-graph"]',
          title: 'How to read the fire graph',
          body: 'Each vertical bar is one month (or week) of real NASA fire rate: detected fire cell-days per 1,000 usable land cell-days. Amber = MODIS Aqua (1 km), Teal = VIIRS (1 km grid), and the white top cap marks the peak period.',
          actionHint: 'Hatched 2020–2021 bars are sealed holdout test years (never zero); dashed stubs mark missing/partial days. Hover any bar to read its exact value.',
        },
        {
          id: 'lab-control',
          selector: '[data-tour="lab-control"]',
          title: 'Flip this live Lab control',
          body: 'Click the highlighted option right here to see Original and Updated graphs side by side on the exact same vertical scale.',
          actionHint: 'Try clicking VIIRS · 1 km grid directly or press Next →.',
          advanceOnTargetClick: true,
        },
        {
          id: 'lab-next',
          selector: '[data-tour="lab-next"]',
          title: 'This is the only button you need',
          body: 'The amber button under Professor Orez always takes you to the next step. The step bar above the chart shows where you are.',
          advanceOnTargetClick: true,
        },
        {
          id: 'lab-sitenav',
          selector: '[data-tour="site-nav"]',
          title: 'Navigate across the entire app',
          body: 'Use this bottom bar anytime to jump between Home, Story Intro, Prof. Orez, Fire Cases, Research Lab, and the 8-case Blind Pilot. Checkmarks track where you have been.',
          actionHint: 'Click "? Tour" in the top bar whenever you want to replay this walkthrough.',
        },
      ]
    }
    return [
      {
        id: 'lab-expert-mode',
        selector: '[data-tour="lab-mode"]',
        title: 'Switch Guided or Expert anytime',
        body: 'You are in Full Lab & Map mode. Switch back to Guided anytime for Professor Orez’s one-variable experiments.',
      },
      {
        id: 'lab-expert-map',
        selector: '[data-tour="lab-map"]',
        title: 'Interactive Global Map & 62 Live Cities',
        body: 'Click California, British Columbia, Northern Australia Top End, or search/click any of the 62 US & Morocco cities. Northern Morocco and the cities where fire is detected regularly also have their own calendar.',
        actionHint: 'What was tested there appears below the map. Open “Full results and limits” for the details.',
      },
      {
        id: 'lab-expert-chart',
        selector: '[data-tour="lab-expert-chart"]',
        title: 'One chart at a time',
        body: 'The calendar shows fire detections per 1,000 clear-sky squares: brighter means more. The buttons above it switch to bars, or to the view before and after correction. Click a month to see its exact numbers below.',
        actionHint: 'Hatched "S" cells are the 2020–2021 sealed test years; split cells and dashed bars are incomplete months (never treated as zero).',
      },
      {
        id: 'lab-expert-controls',
        selector: '[data-tour="lab-expert-controls"]',
        title: 'Switch region, satellite eye, or time step',
        body: 'Compare one satellite eye at a time (MODIS Aqua 1 km vs. VIIRS 1 km grid), filter by year, or switch between Monthly and Weekly resolution.',
      },
      {
        id: 'lab-expert-sitenav',
        selector: '[data-tour="site-nav"]',
        title: 'Jump anywhere in The Third Eye',
        body: 'Use this bottom bar to move between Home, Story Intro, Prof. Orez, Fire Cases, Research Lab, and Blind Pilot — and click "? Tour" in the top bar anytime to replay.',
      },
    ]
  }, [effectiveMode, labTab])

  return (
    <Hud
      className="lab"
      objective={{
        title: t('Research Lab'),
        hint: t(labTab === 'csv' ? 'Check daily coverage, compare raw rates and export an evidence report.' : effectiveMode === 'guided'
          ? 'Change one control at a time with Professor Orez and compare before vs. after.'
          : 'Pick a place and a satellite, then click any month.'),
      }}
      top={
        <div className="orez-topbar">
          <div data-tour="lab-mode">
            <ModeSwitch mode={effectiveMode} onChange={handleModeChange} label="Lab view mode" />
          </div>
          {effectiveMode === 'expert' && (
          <nav className="ms__tabs" aria-label="Lab sections" data-tour="lab-tabs">
            <button type="button" className="chip" aria-pressed={labTab === 'calendar'} onClick={() => switchLabTab('calendar')}>Fire calendar</button>
            <button type="button" className="chip" aria-pressed={labTab === 'history'} onClick={() => { setHistoryEra('all'); switchLabTab('history') }}>California 2002–2025</button>
            <button type="button" className="chip" aria-pressed={labTab === 'evidence'} onClick={() => switchLabTab('evidence')}>Calibration proof</button>
            <button type="button" className="chip" aria-pressed={labTab === 'csv'}
              onClick={e => { switchLabTab('csv'); e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest' }) }}>
              Analyze CSV
            </button>
            <button type="button" className="chip" aria-pressed={labTab === 'limits'} onClick={() => switchLabTab('limits')}>Limits</button>
          </nav>
          )}
          {labTourSteps.length > 0 && (
            <button
              type="button"
              className="stour__replaybtn"
              onClick={() => setTourNonce((n) => n + 1)}
              title="Replay interactive walkthrough"
            >
              {t('? Tour')}
            </button>
          )}
          <Link
            className="stour__replaybtn"
            to="/briefing?next=lab"
            style={{ textDecoration: 'none' }}
            title="Watch the 2-minute narrated Science Briefing film"
          >
            ▶ {t('Science Film')}
          </Link>
        </div>
      }
      bottom={<SiteNav active="lab" />}
    >
      <SpotlightTour
        key={labTourKey}
        tourKey={labTourKey}
        steps={labTourSteps}
        ready={loaded && liveView.areas.length > 0 && !(labTab === 'evidence' && location.hash === '#reliability-lab' && tourNonce === 0)}
        replayNonce={tourNonce}
        translated={labTab === 'calendar' && effectiveMode === 'guided'}
      />
      <div className="lab__scroll">
        {effectiveMode === 'expert' && <EnglishOnly />}
        {showFilmBanner && (
          <aside className="ms__filmbanner" {...text} aria-label={t('Science Film suggestion')}>
            <p>{t('New here? The 2-minute Science Film explains the satellite switch first.')}</p>
            <Link className="chip" to="/briefing?next=lab" onClick={() => markScienceBriefingSeen()}>▶ {t('Watch')}</Link>
            <button type="button" className="chip chip--quiet" onClick={dismissFilmBanner}>{t('Dismiss')}</button>
          </aside>
        )}
        {labTab === 'calendar' && effectiveMode === 'guided' && (
          liveView.areas.length === 0 ? (
            <section className="lab__empty wb__none" aria-live="polite" {...text}>
              <h2>{t(loaded ? 'No area calendars in this bundle yet' : 'Loading the artifact bundle')}</h2>
              <p>{t(loaded ? 'Monthly and weekly calendars appear here once published for an area.' : 'Reading the published artifacts.')}</p>
            </section>
          ) : (
            <div className="lab__guidedwrap">
              <GuidedLab
                areas={liveView.areas}
                areaId={areaId}
                sensor={sensor}
                view={view}
                fromStory={fromStory}
                experimentId={experimentId}
                onSelectExperiment={setExperimentId}
                step={guideStep}
                onStepChange={setGuideStep}
                paused={guidePaused}
                onTogglePause={() => setGuidePaused((p) => !p)}
                onPickArea={pickArea}
                onSwitchSensor={switchSensor}
                onSwitchView={(v) => { setView(v); setPeriod(undefined) }}
                onOpenFullLab={() => handleModeChange('expert')}
              />
            </div>
          )
        )}

        {labTab === 'calendar' && effectiveMode === 'expert' && (
          <>
            {liveView.areas.length === 0 ? (
              <section className="lab__empty wb__none" aria-live="polite">
                <h2>{loaded ? 'No area calendars in this bundle yet' : 'Loading the artifact bundle'}</h2>
                <p>{loaded ? 'Monthly and weekly calendars appear here once published for an area.' : 'Reading the published artifacts.'}</p>
              </section>
            ) : (
              <div className="wb">
                {guideBanner && (
                  <div className="wb__guidebanner" role="status">
                    <div>
                      <strong>{guideBanner.title}</strong>
                      <p>{guideBanner.text}</p>
                    </div>
                    <div className="wb__guideactions">
                      {guideBanner.actionLabel && guideBanner.onAction && (
                        <button type="button" className="wb__guidebtn" onClick={guideBanner.onAction}>
                          {guideBanner.actionLabel}
                        </button>
                      )}
                      {activeGuide === 'partial-days' && (
                        <Link className="wb__guidebtn" to="/mission?view=case&case=GAUL-3218:2024-07">
                          Open missing-days audit →
                        </Link>
                      )}
                      <button type="button" className="chip chip--quiet" onClick={() => setActiveGuide(null)}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}

                {/* SELF-DOCUMENTING WORKBENCH CONTROL BAR */}
                <div className="wb__toolbar lab__controls" role="group" aria-label="Calendar controls" data-tour="lab-expert-controls">
                  <label>
                    Place
                    <select className="wb__place" value={place?.id ?? areaId} onChange={(e) => (places.some((item) => item.id === e.target.value) ? pickPlace : pickArea)(e.target.value)} aria-label="Area">
                      <optgroup label="Evaluated regions">
                        {liveView.areas.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        {places.filter((item) => item.kind === 'region').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </optgroup>
                      {places.some((item) => item.kind === 'helped') && (
                        <optgroup label="Cities where the correction helps">
                          {places.filter((item) => item.kind === 'helped').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </optgroup>
                      )}
                      {places.some((item) => item.kind === 'raw') && (
                        <optgroup label="Cities with observed data only">
                          {places.filter((item) => item.kind === 'raw').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </optgroup>
                      )}
                    </select>
                  </label>

                  <div className="wb__ctrlgroup">
                    <span className="wb__ctrllabel">Satellite eye (one at a time)</span>
                    <div className="wb__eyetoggle" role="group" aria-label="Choose satellite sensor">
                      <button
                        type="button"
                        className={`wb__eyebtn ${sensor === 'MODIS' ? 'is-modis' : ''}`}
                        aria-pressed={sensor === 'MODIS'}
                        onClick={() => switchSensor('MODIS')}
                      >
                        MODIS Aqua · 1 km
                      </button>
                      <button
                        type="button"
                        className={`wb__eyebtn ${sensor === 'VIIRS' ? 'is-viirs' : ''}`}
                        aria-pressed={sensor === 'VIIRS'}
                        onClick={() => switchSensor('VIIRS')}
                      >
                        VIIRS · 1 km grid
                      </button>
                    </div>
                  </div>

                  <label>
                    Year
                    <select value={String(year)} disabled={!years.length} onChange={(e) => { setYear(e.target.value === 'all' ? 'all' : Number(e.target.value)); setPeriod(undefined) }}>
                      <option value="all">All years</option>
                      {years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </label>

                  {!place && <div className="wb__ctrlgroup">
                    <span className="wb__ctrllabel">Time step</span>
                    <div className="lab__switch" role="group" aria-label="Resolution">
                      <button type="button" className="chip" aria-pressed={view === 'month'} onClick={() => { setView('month'); setPeriod(undefined) }}>Monthly</button>
                      <button type="button" className="chip" aria-pressed={view === 'week'} onClick={() => { setView('week'); setPeriod(undefined) }}>Weekly</button>
                    </div>
                  </div>}
                </div>

                <div className="wb__body">
                  <aside className="wb__side" aria-label="Region and global city map" data-tour="lab-map">
                    <p className="wb__maplead">
                      <strong>Pick a place:</strong> choose it in the menu or on the map. The search covers all 62 cities, including those with almost no fire.
                    </p>
                    <AreaMap areas={liveView.areas} selected={areaId} onSelect={pickArea} place={place?.id ?? null} onPlace={pickPlace} />
                  </aside>

                  <section className="wb__main" aria-labelledby="calendar-title">
                    <div className="lab__sectionhead">
                      <div>
                        <h2 id="calendar-title" className="wb__h2">
                          {shown?.name ?? 'Region'} · {SENSOR_LABEL[sensor]}
                        </h2>
                        <p className="wb__subtitle">
                          {chartShown === 'correction' ? 'Both satellites, 2022–2025, complete months only.' : `One satellite at a time. Click a ${step} to see its details below.`}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="chip chip--quiet"
                        aria-expanded={showUnitHelp}
                        onClick={() => setShowUnitHelp((v) => !v)}
                      >
                        {showUnitHelp ? 'Hide explanation' : 'What do these numbers mean?'}
                      </button>
                    </div>

                    {showUnitHelp && (
                      <div className="wb__unithelp" role="note">
                        <strong>Plain-English unit:</strong> how many squares showed fire out of every 1,000 clear, cloud-free squares the satellite could actually see. Counting only clear sky keeps cloudy weeks from looking like zero fire.
                      </div>
                    )}

                    {(place || area) && <EvidenceLevel key={place?.id ?? areaId} level={evidenceLevel(place?.id ?? areaId, !place || place.kind === 'region')} />}

                    {place && (
                      <div className="wb__placenote" role="note">
                        <strong>{place.status}</strong>
                        <p>{place.note} Monthly data, 2022–2025 only.</p>
                      </div>
                    )}

                    <p className="wb__summary">
                      {counts.observed} {step === 'month' ? 'months' : 'weeks'} observed
                      {counts.partial > 0 ? ` · ${counts.partial} with missing days` : ''}
                      {top ? <> · highest <strong>{formatValue(top.value as number)}</strong> in {top.label}</> : null}
                    </p>
                    {!sealedYear && (
                      <div className="lab__switch wb__views" role="group" aria-label="Chart">
                        <button type="button" className="chip" aria-pressed={chartShown === 'calendar'} onClick={() => setChart('calendar')}>Calendar</button>
                        <button type="button" className="chip" aria-pressed={chartShown === 'bars'} onClick={() => setChart('bars')}>Bars</button>
                        {canCompare && <button type="button" className="chip" aria-pressed={chartShown === 'correction'} onClick={() => setChart('correction')}>Before and after correction</button>}
                      </div>
                    )}
                    {sealedYear ? (
                      <div className="lab__empty" role="status">
                        <h4>Sealed for blind evaluation (2020–2021)</h4>
                        <p>These two years were kept out of every fit and choice, then scored once (recorded 2026-12-04). Their monthly values are not shown. See the sealed results on the Methods page.</p>
                        <Link className="chip chip--quiet" to="/methods#sealed">Sealed test results →</Link>
                      </div>
                    ) : (
                    <div data-tour="lab-expert-chart">
                      {chartShown === 'bars' && <Chart entries={entries} selected={effectivePeriod} onPick={setPeriod} />}
                      {chartShown === 'calendar' && <BurnCalendar entries={entries} selected={effectivePeriod} onPick={setPeriod} />}
                      {chartShown === 'correction' && <BeforeAfter months={correction} name={shown?.name ?? 'Region'} year={year} />}
                    </div>
                    )}
                    {chartShown !== 'correction' && !sealedYear && <PeriodDetail entry={selected} areaName={shown?.name} place={place} />}

                    <details className="foldout wb__more">
                      <summary>{place ? 'Data table' : 'Periods, data table and downloads'}</summary>
                    {!place && <div className="wb__eras" role="group" aria-label="Historical continuity eras (2002–2025)">
                      <button
                        type="button"
                        className="wb__era wb__era--modis"
                        onClick={() => { setHistoryEra('modis_only_2002_2011'); switchLabTab('history') }}
                      >
                        <strong>2002–2011 · Old satellite only</strong>
                        <span>Before VIIRS existed →</span>
                      </button>
                      <button
                        type="button"
                        className="wb__era wb__era--overlap"
                        onClick={() => { setHistoryEra('calibration_fit_2016_2018'); switchLabTab('history') }}
                      >
                        <strong>2012–2019 · Both satellites</strong>
                        <span>2016–2018 used for fitting →</span>
                      </button>
                      <button
                        type="button"
                        className="wb__era wb__era--sealed"
                        onClick={() => { runGuide('sealed-window'); showCalendar() }}
                      >
                        <strong>2020–2021 · Sealed test</strong>
                        <span>Scored once, 2026-12-04</span>
                      </button>
                      <button
                        type="button"
                        className="wb__era wb__era--live"
                        onClick={() => { setView('month'); setYear('all'); const live = area?.entries.find((e) => e.sensor === sensor && e.resolution === 'month' && yearOf(e) >= 2022); setPeriod(live?.period); showCalendar() }}
                      >
                        <strong>2022–2025 · Open test</strong>
                        <span>Where verdicts are scored</span>
                      </button>
                    </div>}
                    <div className="wb__footeractions">
                      <button type="button" className="chip chip--quiet" onClick={() => setShowTable((v) => !v)}>
                        {showTable ? 'Hide data table' : `Show full data table (${entries.length} rows)`}
                      </button>
                      {!place && area?.artifactUrl && <a className="chip chip--quiet" href={area.artifactUrl} download>Download calendar JSON</a>}
                      {!place && <Link className="chip chip--quiet" to="/mission?view=case&mode=expert">Audit a month in Fire Cases →</Link>}
                    </div>
                    {showTable && <Calendar entries={entries} />}
                    </details>
                  </section>
                </div>
              </div>
            )}
          </>
        )}

        {labTab === 'history' && <LongCaliforniaCalendar initialEra={historyEra} />}

        {labTab === 'csv' && (
          <Suspense fallback={<p role="status">Loading CSV analysis…</p>}>
            <AnalystWorkspace />
          </Suspense>
        )}

        {labTab === 'evidence' && (
          <div className="wb__tabstack">
            <section className="wb__orientation">
              <h2>Calibration proof</h2>
              <p>
                The single-factor calibration (a_H) is one multiplier per region, fitted where both satellites overlapped (2016–2018). Here we check it on 2019, and whether the conclusion would flip if any one training year were left out. 2020–2021 stays sealed.
              </p>
            </section>
            <div className="wb__lower" style={{ gridTemplateColumns: '1fr', marginTop: 0, borderTop: 0, paddingTop: 0 }}>
              <Comparison area={area} />
              <aside className="lab__aside wb__findings" aria-label="Finding summary">
                <section>
                  <p className="lab__note" style={{ margin: 0 }}>Finding for {area?.name ?? 'the selected region'}</p>
                  {area?.finding && findingVisible(area)
                    ? <><h3>{area.finding.text}</h3><a className="chip chip--quiet" href={area.finding.evidenceUrl}>Open comparison JSON</a></>
                    : <p>Select an evaluated region on the Fire Calendar tab to inspect its comparison.</p>}
                </section>
              </aside>
              <details className="foldout">
                <summary>Detailed checks, region by region</summary>
                {liveView.evidence?.map((item) => item.detail && <EvidencePanel key={item.id} evidence={item.detail} />)}
              </details>
              <details className="foldout">
                <summary>Why we never average regions</summary>
                <Composition evidence={liveView.evidence ?? []} />
              </details>
            </div>
            <div id="reliability-lab-anchor">
              <details className="foldout" open={researchOpen} onToggle={(e) => setResearchOpen(e.currentTarget.open)}>
                <summary>Research annex: city reliability experiments</summary>
                <p>Exploratory studies on 42 cities, made after the open results were known. They are not used for the verdicts on this site.</p>
                {researchOpen && (
                  <Suspense fallback={<p role="status">Loading Reliability Lab…</p>}>
                    <ReliabilityLabPanel />
                  </Suspense>
                )}
              </details>
            </div>
          </div>
        )}

        {labTab === 'limits' && (
          <div className="wb__tabstack wb__limits">
            <section className="wb__orientation">
              <h2>Limits</h2>
              <p>
                What these charts can and cannot tell you.
              </p>
            </section>

            <div className="wb__limitgrid">
              <section className="wb__limitcard">
                <h3>What the unit measures</h3>
                <p>{area?.limitation ?? 'Satellite observations measure detected fire cell-days per 1,000 usable land cell-days, not individual fires. Aqua MODIS is a same-sensor satellite reference, not ground truth.'}</p>
              </section>
              <section className="wb__limitcard">
                <h3>Coverage &amp; platform boundaries</h3>
                <p>Each calendar uses one satellite at a time. Months missing daily files or full processed coverage are marked partial and excluded from primary paired comparisons. <Name>Suomi NPP</Name> data ended 2 November 2026; NOAA-20 is a separate platform.</p>
              </section>
              <section className="wb__limitcard">
                <h3>Why NASA FIRMS is kept separate</h3>
                <p>1-km grids come from the same active-fire detection algorithms as FIRMS points and add a usable-observation denominator; point hotspots never enter D, O, baselines, calibration factors, or verdicts.</p>
                <a className="chip" href="https://firms.modaps.eosdis.nasa.gov/map/" target="_blank" rel="noreferrer">Open NASA FIRMS map</a>
              </section>
            </div>
          </div>
        )}
      </div>
    </Hud>
  )
}
