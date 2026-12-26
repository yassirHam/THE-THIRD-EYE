import { Link } from 'react-router-dom'
import { GROUPS, groupOf, type SiteCorner } from '../content/nav'
import FeedbackLink from './FeedbackLink'

/** Plain document header. Four groups, then the other pages of the current group. */
export default function SiteHeader({ active }: { active?: SiteCorner }) {
  const current = groupOf(active)
  return (
    <header className="doc__header">
      <Link to="/" className="doc__brand">
        <span translate="no" className="notranslate">The Third Eye</span>
      </Link>
      <nav className="doc__nav" aria-label="Site">
        {GROUPS.map((g) => (
          <Link key={g.id} to={g.pages[0].to} aria-current={g === current ? 'true' : undefined} title={g.hint}>
            {g.label}
          </Link>
        ))}
        <FeedbackLink className="doc__feedback" />
      </nav>
      {current && current.pages.length > 1 && (
        <nav className="doc__subnav" aria-label={current.label}>
          {current.pages.map((p) => (
            <Link key={p.id} to={p.to} aria-current={p.id === active ? 'page' : undefined} title={p.hint}>{p.label}</Link>
          ))}
        </nav>
      )}
    </header>
  )
}
