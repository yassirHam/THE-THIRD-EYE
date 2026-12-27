import { Link } from 'react-router-dom'
import { GROUPS, groupOf, type SiteCorner } from '../content/nav'
import { useT, useTextDir } from '../i18n'
import LangSelect from '../i18n/LangSelect'
import FeedbackLink from './FeedbackLink'

/** Plain document header. Four groups, then the other pages of the current group. */
export default function SiteHeader({ active }: { active?: SiteCorner }) {
  const t = useT()
  const current = groupOf(active)
  return (
    <header className="doc__header" {...useTextDir()}>
      <Link to="/" className="doc__brand">
        <span translate="no" className="notranslate">The Third Eye</span>
      </Link>
      <nav className="doc__nav" aria-label={t('Site')}>
        {GROUPS.map((g) => (
          <Link key={g.id} to={g.pages[0].to} aria-current={g === current ? 'true' : undefined} title={t(g.hint)}>
            {t(g.label)}
          </Link>
        ))}
        <FeedbackLink className="doc__feedback" />
        {/* The Passport and the game carry their own, larger switch. */}
        {active !== 'passport' && active !== 'play' && <LangSelect />}
      </nav>
      {current && current.pages.length > 1 && (
        <nav className="doc__subnav" aria-label={t(current.label)}>
          {current.pages.map((p) => (
            <Link key={p.id} to={p.to} aria-current={p.id === active ? 'page' : undefined} title={t(p.hint)}>{t(p.label)}</Link>
          ))}
        </nav>
      )}
    </header>
  )
}
