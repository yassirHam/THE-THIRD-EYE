import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { useGSAP } from '@gsap/react'
import Lenis from 'lenis'

import LandingScene from '../three/LandingScene'
import Loader from '../components/Loader'
import Arrival from '../components/Arrival'
import Cursor from '../components/Cursor'
import { landing, type PortalKey } from '../three/state'
import { prefersReducedMotion } from '../lib/random'
import { markHomeSeen, openingSpeed, wantsArrival } from '../lib/firstVisit'
import { playSfx, preloadSfx } from '../lib/sfx'
import { menuMusicScroll, setMenuSound, soundOn, startMenuMusic, stopMenuMusic } from '../lib/menuMusic'
import { prefetchRoutes } from '../routes'
import { blink } from '../lib/pointer'
import { LabPreview, MissionPreview, StoryPreview } from '../components/ModePreviews'
import { Animated } from '../components/Keep'
import { GROUPS } from '../content/nav'
import { useLang, useT, useTextDir } from '../i18n'
import LangSelect from '../i18n/LangSelect'
import './landing.css'
import { setPageTitle } from '../content/pageTitles'

gsap.registerPlugin(ScrollTrigger, SplitText)

interface Mode {
  key: Exclude<PortalKey, ''>
  to: string
  /** keyboard shortcut on the first screen */
  hotkey: string
  name: string
  what: string
  action: string
  state?: string
  secondary: { to: string; label: string }
}

/** The three ways in, ordered from easiest starting point to deepest data view. */
const MODES: Mode[] = [
  {
    key: 'story', to: '/?mode=story', hotkey: '1', name: 'Start the Story',
    what: 'Meet Professor Orez and see in 3 minutes how a satellite switch can fake a fire trend.',
    action: 'Start here', state: 'Best first step',
    secondary: { to: '/play', label: 'Or solve the Phantom Fire' },
  },
  {
    key: 'mission', to: '/passport', hotkey: '2', name: 'Check a Headline',
    what: 'Type a fire headline. Get a verdict, the reasons and a sentence you can defend.',
    action: 'Get a passport', state: 'Tool',
    secondary: { to: '/mission?view=case', label: 'Try a Fire Case' },
  },
  {
    key: 'lab', to: '/lab', hotkey: '3', name: 'Research Lab',
    what: 'Inspect 23-year calendars, 62 US & Morocco cities, and verify your own CSV records.',
    action: 'Open the Lab', state: 'Data',
    secondary: { to: '/methods#judges', label: 'Judges: 3-min tour' },
  },
]

const PREVIEW = { story: StoryPreview, lab: LabPreview, mission: MissionPreview }

export default function Landing() {
  const root = useRef<HTMLDivElement>(null)
  const t = useT()
  const lang = useLang()
  const text = useTextDir()
  const [ready, setReady] = useState(false)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const chosen = params.get('mode') === 'story'
  const leaving = useRef(false)
  // first visit only: the opening Arrival film plays instead of the short loader
  const [film] = useState(() => wantsArrival(params))
  const [paused, setPaused] = useState(film)
  const filmDone = useRef(false)
  const [sound, setSound] = useState(soundOn)
  const warm = useCallback(() => {
    // render the hidden page for a moment so its shaders compile while the film is dark
    setPaused(false)
    window.setTimeout(() => { if (!filmDone.current) setPaused(true) }, 500)
  }, [])
  const finishOpening = useCallback(() => {
    filmDone.current = true
    setPaused(false)
    setReady(true)
  }, [])

  useEffect(() => {
    setPageTitle('/', chosen ? 'Story' : undefined)
    if (chosen) document.title = 'Story — The Third Eye'
  }, [chosen])

  // The mode screen is a fixed page; only the Story scroll page scrolls the body.
  useEffect(() => {
    window.scrollTo(0, 0)
    landing.progress = 0
    landing.hover = ''
    landing.gate = chosen ? 0 : 1
    leaving.current = false
    if (!chosen) return
    document.body.classList.add('is-scroll')
    return () => document.body.classList.remove('is-scroll')
  }, [chosen])

  // Smooth scroll drives a single progress value that the 3D camera follows.
  useEffect(() => {
    if (!chosen) return
    const reduced = prefersReducedMotion()
    const lenis = reduced ? null : new Lenis({ lerp: 0.085, wheelMultiplier: 0.9 })
    const raf = (t: number) => { lenis?.raf(t * 1000) }
    if (lenis) { lenis.on('scroll', ScrollTrigger.update); lenis.on('scroll', (l: Lenis) => menuMusicScroll(l.velocity)); gsap.ticker.add(raf); gsap.ticker.lagSmoothing(0) }
    // without smooth scrolling, read the scroll speed from the native position
    let lastY = window.scrollY
    const onScroll = () => { menuMusicScroll(window.scrollY - lastY); lastY = window.scrollY }
    if (!lenis) window.addEventListener('scroll', onScroll, { passive: true })
    const st = ScrollTrigger.create({
      trigger: '.landing__track',
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (s) => { landing.progress = s.progress },
    })
    ScrollTrigger.refresh()
    return () => { st.kill(); window.removeEventListener('scroll', onScroll); if (lenis) { gsap.ticker.remove(raf); lenis.destroy() } }
  }, [chosen])

  const { contextSafe } = useGSAP(
    () => {
      // the fixed dock steps aside where the closing section shows the same buttons
      if (chosen) {
        ScrollTrigger.create({
          trigger: '.finale',
          start: 'top 55%',
          onToggle: (s) => root.current?.querySelector('.dock')?.classList.toggle('is-hidden', s.isActive),
        })
      }
      if (!ready || prefersReducedMotion()) return
      if (!chosen) {
        gsap.timeline({ defaults: { ease: 'expo.out' }, onComplete: markHomeSeen })
          .timeScale(openingSpeed())
          .from('.gate__head > *', { y: 26, opacity: 0, duration: 1.2, stagger: 0.08 })
          .from('.gate__choose', { scale: 0.6, opacity: 0, duration: 0.9, ease: 'back.out(2.2)' }, '-=0.8')
          .from('.mode', { y: 48, opacity: 0, duration: 1.1, stagger: 0.1 }, '-=0.7')
          .from('.preview', { clipPath: 'inset(0 0 100% 0)', duration: 1.1, stagger: 0.1, ease: 'expo.inOut', clearProps: 'clipPath' }, '-=1')
          .from('.chrome, .topbar', { opacity: 0, duration: 0.8 }, '-=1')
        return
      }
      const title = SplitText.create('.hero__title', { type: 'chars', charsClass: 'hero__char' })
      gsap.timeline({ defaults: { ease: 'expo.out' } })
        .from(title.chars, { yPercent: 110, rotate: 6, filter: 'blur(12px)', opacity: 0, duration: 1.6, stagger: 0.055 })
        .from('.hero__kicker, .hero__sub, .hero__cue, .chrome', { opacity: 0, y: 12, duration: 1, stagger: 0.12 }, '-=1.1')
        .from('.dock', { y: 30, opacity: 0, duration: 0.9 }, '-=1.2')

      gsap.utils.toArray<HTMLElement>('.chapter').forEach((el) => {
        const head = el.querySelector('.chapter__head .tx-anim')
        if (!head) return
        const split = SplitText.create(head, { type: 'lines', mask: 'lines', linesClass: 'chapter__line' })
        gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 65%', end: 'bottom 35%', toggleActions: 'play reverse play reverse' } })
          .from(split.lines, { yPercent: 105, duration: 1.1, stagger: 0.09, ease: 'expo.out' })
          .from(el.querySelectorAll('.chapter__body, .chapter__meta'), { opacity: 0, y: 18, duration: 0.8, stagger: 0.1, ease: 'power3.out' }, '-=0.7')
      })

      gsap.from('.finale > *', { scrollTrigger: { trigger: '.finale', start: 'top 60%' }, y: 40, opacity: 0, duration: 1.1, stagger: 0.1, ease: 'expo.out' })
      gsap.to('.hero', { scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true }, yPercent: -30, opacity: 0 })
      gsap.to('.chrome__bar span', { scrollTrigger: { trigger: '.landing__track', start: 'top top', end: 'bottom bottom', scrub: true }, scaleX: 1, ease: 'none' })
    },
    { scope: root, dependencies: [ready, chosen, lang], revertOnUpdate: true },
  )

  // Story stays on this page: the gate folds away and the scroll page takes its place.
  const chooseStory = contextSafe(() => {
    if (leaving.current) return
    leaving.current = true
    playSfx('mode')
    const go = () => setParams({ mode: 'story' })
    if (prefersReducedMotion()) { go(); return }
    gsap.timeline({ onComplete: go, defaults: { ease: 'power3.in' } })
      .to('.mode:not(.mode--story)', { y: 40, opacity: 0, duration: 0.45, stagger: 0.06 }, 0)
      .to('.gate__head > *, .gate__choose', { y: -20, opacity: 0, duration: 0.45, stagger: 0.04 }, 0)
      .to('.mode--story', { y: -16, opacity: 0, duration: 0.5 }, 0.2)
  })

  const backToModes = () => { playSfx('mode'); setParams({}) }

  // 1, 2, 3 pick a mode from the first screen.
  useEffect(() => {
    if (!ready || chosen) return
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.stour')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '1') chooseStory()
      else if (e.key === '2') { playSfx('mode'); navigate('/passport') }
      else if (e.key === '3') { playSfx('mode'); navigate('/lab') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ready, chosen, chooseStory, navigate])

  const scrollToStoryStart = () => {
    const firstChapter = root.current?.querySelector('.chapter')
    if (firstChapter) {
      firstChapter.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    } else {
      window.scrollTo({ top: window.innerHeight * 0.92, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    }
  }

  // Fetch the interface sounds and the other pages once this page is showing, so they do not
  // compete with the Earth maps for bandwidth, and are still ready before the first click.
  useEffect(() => { if (ready) { preloadSfx(); prefetchRoutes() } }, [ready])

  // Menu music: starts on the first click, tap or key press on this page (browsers block sound
  // before that), carries on into the Story scroll page, and fades out when the reader leaves.
  useEffect(() => {
    const go = () => startMenuMusic()
    const events = ['pointerdown', 'keydown', 'touchstart'] as const
    for (const ev of events) window.addEventListener(ev, go, { capture: true, passive: true })
    return () => {
      for (const ev of events) window.removeEventListener(ev, go, { capture: true })
      stopMenuMusic()
    }
  }, [])
  const toggleSound = () => { const next = !sound; setSound(next); setMenuSound(next) }

  const hover = (key: PortalKey) => ({
    onPointerEnter: () => { landing.hover = key },
    onPointerLeave: () => { landing.hover = '' },
    onFocus: () => { landing.hover = key },
    onBlur: () => { landing.hover = '' },
  })

  return (
    <div className={`landing ${chosen ? 'is-story' : 'is-gate'}`} ref={root} data-opening={!ready || undefined}>
      <LandingScene paused={paused} />
      {film ? <Arrival onWarm={warm} onDone={finishOpening} /> : <Loader onDone={finishOpening} />}
      <Cursor />

      <div className="chrome" aria-hidden="true">
        <span className="chrome__corner chrome__corner--tl" />
        <span className="chrome__corner chrome__corner--tr" />
        <span className="chrome__corner chrome__corner--bl" />
        <span className="chrome__corner chrome__corner--br" />
        {chosen && <div className="chrome__bar"><span /></div>}
      </div>

      <header className="topbar" {...text}>
        <Link to="/" className="topbar__mark" data-cursor="Modes" onClick={(e) => blink(e.currentTarget.querySelector('.topbar__eye'))}>
          <svg viewBox="-60 -90 120 180" aria-hidden="true"><g className="topbar__eye blink-target blink-x"><path d="M0 -84 Q46 0 0 84 Q-46 0 0 -84 Z" /><circle r="16" /></g></svg>
          <span translate="no" className="notranslate">The Third Eye</span>
        </Link>
        <nav className="topbar__nav" aria-label={t('Site')}>
          {GROUPS.map((n) => (
            <Link
              key={n.id}
              to={n.pages[0].to}
              title={t(n.hint)}
              aria-current={n.id === 'discover' && chosen ? 'page' : undefined}
              data-cursor={t(n.label)}
              onClick={() => playSfx('mode')}
            >
              {t(n.label)}
            </Link>
          ))}
          <button
            type="button"
            className="topbar__sound"
            aria-pressed={sound}
            aria-label={t(sound ? 'Turn sound off' : 'Turn sound on')}
            onClick={toggleSound}
            data-cursor={sound ? 'Mute' : 'Unmute'}
          >
            <span className="topbar__bars" aria-hidden="true"><i /><i /><i /></span>
            {t(sound ? 'Turn sound off' : 'Turn sound on')}
          </button>
          <LangSelect />
        </nav>
      </header>

      {!chosen && (
        <main className="gate" key={lang} {...text} aria-labelledby="gate-title">
          <div className="gate__head">
            <h1 className="gate__title notranslate" id="gate-title" translate="no">The Third Eye</h1>
            <p className="gate__sub">
              {t('Satellite switches can fake a wildfire trend. See which headlines survive — and when the data stays silent.')}
            </p>
          </div>

          <section className="gate__modes" aria-labelledby="gate-choose">
            {/* the idle wobble lives on the inner span so the entrance tween can move the heading itself */}
            <h2 className="gate__choose" id="gate-choose">
              <span className="gate__prompt">
                <i className="gate__pip" aria-hidden="true" />
                {t('Pick where to start')}
                <i className="gate__pip" aria-hidden="true" />
              </span>
            </h2>
            <ul className="modes">
              {MODES.map((m) => {
                const Preview = PREVIEW[m.key]
                const cardTop = (
                  <>
                    <Preview />
                    <span className="mode__copy">
                      <span className="mode__head">
                        <kbd className="mode__key" aria-hidden="true">{m.hotkey}</kbd>
                        <span className="mode__name">{t(m.name)}</span>
                        {m.state && <span className="mode__state">{t(m.state)}</span>}
                      </span>
                      <span className="mode__what">{t(m.what)}</span>
                    </span>
                  </>
                )
                return (
                  <li key={m.key}>
                    <div className={`mode ${m.key === 'story' ? 'mode--story' : 'mode--soon'}`} {...hover(m.key)}>
                      {m.key === 'story' ? (
                        <button type="button" className="mode__primary" onClick={chooseStory} data-cursor="Choose">
                          {cardTop}
                        </button>
                      ) : (
                        <Link to={m.to} className="mode__primary" data-cursor="Preview" onClick={() => playSfx('mode')}>
                          {cardTop}
                        </Link>
                      )}
                      <div className="mode__foot">
                        {m.key === 'story' ? (
                          <button type="button" className="mode__go" onClick={chooseStory} data-cursor="Choose">
                            {t(m.action)} <span aria-hidden="true">{t('→')}</span>
                          </button>
                        ) : (
                          <Link to={m.to} className="mode__go" data-cursor="Preview" onClick={() => playSfx('mode')}>
                            {t(m.action)} <span aria-hidden="true">{t('→')}</span>
                          </Link>
                        )}
                        <Link to={m.secondary.to} className="mode__sublink" data-cursor={m.secondary.label} onClick={() => playSfx('mode')}>
                          {t(m.secondary.label)} <span aria-hidden="true">{t('→')}</span>
                        </Link>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        </main>
      )}

      {chosen && (
        <>
          <div className="dock" key={`dock-${lang}`} {...text} role="group" aria-label={t('Story Mode')}>
            <button type="button" className="dock__back" onClick={backToModes} data-cursor="Modes"><span aria-hidden="true">{t('←')}</span> {t('Home')}</button>
            <Link to="/story/third-eye" className="dock__back" data-cursor="Professor Orez" onClick={() => playSfx('mode')}>{t('Prof. Orez')}</Link>
            <Link to="/story" className="dock__play" data-cursor="Watch">
              <span className="dock__tri" aria-hidden="true" />
              {t('Watch intro film')}
            </Link>
          </div>

          <main className="landing__track" key={lang} {...text}>
            <section className="hero" aria-label={t('Introduction')}>
              <p className="hero__kicker">{t('You are in: Story Intro · Scroll down to read')}</p>
              <h1 className="hero__title notranslate" translate="no">The Third Eye</h1>
              <p className="hero__sub">{t('Two satellites watch the same Earth—and tell different fire stories.')}</p>
              <button
                type="button"
                className="hero__cue"
                onClick={scrollToStoryStart}
                data-cursor="Scroll"
                aria-label={t('Scroll down to explore the story')}
              >
                <span className="hero__cue-text">{t('Scroll down to explore')}</span>
                <span className="hero__cue-arrows" aria-hidden="true">
                  <svg viewBox="0 0 28 34" width="28" height="34" fill="none">
                    <path d="M14 2V22" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                    <path d="M6 15L14 23L22 15" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M8 24L14 30L20 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.65" />
                  </svg>
                </span>
              </button>
            </section>

            <section className="chapter chapter--left">
              <p className="chapter__meta"><i className="sw sw--modis" /> {t('Old satellite (MODIS, 2002)')} <i className="sw sw--viirs" /> <span>{t('New satellite (VIIRS, 2012)')}</span></p>
              <h2 className="chapter__head"><Animated text={t('Two satellite eyes watched the same Earth burn.')} /></h2>
              <p className="chapter__body">{t('The older satellite sees big, blurry squares. The newer one zooms in sharper and catches small fires the first one missed.')}</p>
            </section>

            <section className="chapter chapter--right">
              <p className="chapter__meta">{t('The 2012 switch')}</p>
              <h2 className="chapter__head"><Animated text={t('In 2012 the chart jumps. Not all of that jump is fire.')} /></h2>
              <p className="chapter__body">{t('Glue both satellites into one chart and the line can jump up or drop at the switch, even when the fires did not change.')}</p>
            </section>

            <section className="chapter chapter--left chapter--eye">
              <p className="chapter__meta notranslate" translate="no">The Third Eye</p>
              <h2 className="chapter__head"><Animated text={t('We check the switch itself.')} /></h2>
              <p className="chapter__body">{t('The Third Eye checks how observation dates and sensor changes affect detection rates. It leaves cloudy cells out and flags comparisons with insufficient evidence.')}</p>
            </section>

            <section className="finale" aria-label={t('Start the story')}>
              <p className="finale__meta">{t('Ready to explore?')}</p>
              <h2 className="finale__head">{t('Now see it for yourself.')}</h2>
              <div className="finale__actions">
                <Link to="/story/third-eye" className="finale__play" data-cursor="Professor Orez" onClick={() => playSfx('mode')}>
                  <span className="dock__tri" aria-hidden="true" />
                  {t('Meet Professor Orez')}
                </Link>
                <Link to="/story" className="finale__film" data-cursor="Watch" onClick={() => playSfx('mode')}>
                  <span className="dock__tri" aria-hidden="true" />
                  {t('Watch intro film')}
                </Link>
              </div>
              <p className="finale__others">
                <button type="button" onClick={backToModes}>{t('←')} {t('Back to Home')}</button>
              </p>
            </section>
          </main>
        </>
      )}
    </div>
  )
}
