import PageTour from '../components/PageTour'
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useT, useTextDir } from '../i18n'
import SiteHeader from '../components/SiteHeader'
import './methods.css'

/** Real 404 page: unknown URLs no longer bounce silently to the home page (and its intro film). */
export default function NotFound() {
  const t = useT()
  const { pathname } = useLocation()
  useEffect(() => {
    document.title = 'Page not found — The Third Eye'
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])
  return (
    <div className="doc">
      <SiteHeader />
      <main className="notfound" {...useTextDir()}>
        <div>
          <svg className="notfound__eye" viewBox="-60 -90 120 180" aria-hidden="true">
            <path d="M0 -84 Q46 0 0 84 Q-46 0 0 -84 Z" fill="none" stroke="#e5a43b" strokeWidth="4" />
            <circle r="16" fill="none" stroke="#e5d9bc" strokeWidth="4" strokeDasharray="6 6" />
          </svg>
          <h1>{t('This page fell through a satellite gap.')}</h1>
          <p>
            {t('Professor Orez looked everywhere, but this address was never observed:')} <code dir="ltr">{pathname}</code>.{' '}
            {t('Like a missing satellite day, we will not guess what should be here.')}
          </p>
          <div className="notfound__links">
            {window.history.length > 1 && (
              <button type="button" className="chip" onClick={() => window.history.back()}>{t('←')} {t('Back')}</button>
            )}
            <PageTour tourKey="not-found" translated steps={[
              { id: 'links', selector: '.notfound__links', title: 'Find your way back', body: 'This address is unavailable. Choose Home to start again or jump directly to a section below.' },
            ]} />
            <Link className="chip" to="/">{t('Home')}</Link>
            <Link className="chip chip--quiet" to="/story/third-eye">{t('Professor Orez')}</Link>
            <Link className="chip chip--quiet" to="/passport">{t('Check a Headline')}</Link>
            <Link className="chip chip--quiet" to="/play">{t('The Phantom Fire')}</Link>
            <Link className="chip chip--quiet" to="/mission?view=case">{t('Fire Cases')}</Link>
            <Link className="chip chip--quiet" to="/lab">{t('Research Lab')}</Link>
            <Link className="chip chip--quiet" to="/methods">{t('Methods')}</Link>
          </div>
        </div>
      </main>
    </div>
  )
}
