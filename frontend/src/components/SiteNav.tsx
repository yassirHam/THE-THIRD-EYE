import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useT, useTextDir } from '../i18n'
import LangSelect from '../i18n/LangSelect'
import { playSfx } from '../lib/sfx'
import FeedbackLink from './FeedbackLink'

import { GROUPS, groupOf, HOME, NAV as CORNERS, type SiteCorner } from '../content/nav'

export type { SiteCorner }

const STORAGE_KEY = 'the-third-eye-visited-corners'

function readVisited(): SiteCorner[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SiteCorner[]) : []
  } catch {
    return []
  }
}

function markVisited(id: SiteCorner): SiteCorner[] {
  const cur = readVisited()
  if (cur.includes(id)) return cur
  const next = [...cur, id]
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota errors
  }
  return next
}

function detectCorner(pathname: string, search: string): SiteCorner {
  if (pathname.startsWith('/story/')) return 'professor'
  if (pathname === '/story') return 'story-scroll'
  if (pathname.startsWith('/briefing')) return 'briefing'
  if (pathname.startsWith('/mission')) return 'mission'
  if (pathname.startsWith('/lab')) return 'lab'
  if (pathname.startsWith('/pilot')) return 'pilot'
  if (pathname.startsWith('/passport')) return 'passport'
  if (pathname.startsWith('/play')) return 'play'
  if (pathname.startsWith('/methods')) return 'methods'
  const params = new URLSearchParams(search)
  if (params.get('mode') === 'story') return 'story-scroll'
  if (params.get('mode') === 'lab') return 'lab'
  return 'home'
}

export default function SiteNav({ active }: { active?: SiteCorner }) {
  const t = useT()
  const text = useTextDir()
  const { pathname, search } = useLocation()
  const current = active ?? detectCorner(pathname, search)
  const visited = markVisited(current)
  const group = groupOf(current)
  const currentItem = CORNERS.find((c) => c.id === current) ?? CORNERS[0]

  useEffect(() => {
    markVisited(current)
  }, [current])

  return (
    <nav className="sitenav" {...text} aria-label={t('Explore every part of the site')} data-tour="site-nav">
      <span className="sitenav__here" aria-live="polite">
        <span className="sitenav__dot" aria-hidden="true" />
        <span className="sitenav__here-label">{t('You are in:')}</span>
        <strong>{t(currentItem.label)}</strong>
      </span>
      <div className="sitenav__links">
        <Link to={HOME.to} className="sitenav__link" title={t(HOME.hint)} onClick={() => playSfx('mode')}>{t(HOME.label)}</Link>
        {GROUPS.map((g) => (
          <Link
            key={g.id}
            to={g.pages[0].to}
            className={`sitenav__link ${g === group ? 'is-current' : ''}`}
            aria-current={g === group ? 'true' : undefined}
            title={t(g.hint)}
            onClick={() => playSfx('mode')}
          >
            {t(g.label)}
          </Link>
        ))}
        {group && group.pages.length > 1 && (
          <span className="sitenav__pages" role="group" aria-label={t(group.label)}>
            {group.pages.map((item) => {
              const isCurrent = item.id === current
              const isVisited = !isCurrent && visited.includes(item.id)
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className={`sitenav__link sitenav__link--page ${isCurrent ? 'is-here' : ''} ${isVisited ? 'is-visited' : ''}`}
                  aria-current={isCurrent ? 'page' : undefined}
                  title={t(item.hint)}
                  onClick={() => playSfx('mode')}
                >
                  <span>{t(item.label)}</span>
                  {isVisited && <span className="sitenav__check" aria-label={t('visited')}>✓</span>}
                </Link>
              )
            })}
          </span>
        )}
        <FeedbackLink className="sitenav__link sitenav__feedback" />
        <LangSelect />
      </div>
    </nav>
  )
}
