import { useEffect } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { asLang, LANGS } from '../passport/lang'
import { setLang, useLang } from '.'
import './i18n.css'

/** Language menu for the site bars. */
export default function LangSelect() {
  const lang = useLang()
  const [params, setParams] = useSearchParams()
  return (
    <select
      className="langselect notranslate" translate="no" dir="ltr" aria-label="Language / Langue / اللغة" value={lang}
      onChange={(e) => {
        const next = asLang(e.target.value)
        void setLang(next)
        if (!params.has('lang')) return
        const p = new URLSearchParams(params)
        p.set('lang', next)
        setParams(p, { replace: true, preventScrollReset: true })
      }}
    >
      {LANGS.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.name}</option>)}
    </select>
  )
}

/** A link such as /passport?lang=fr sets the language for the rest of the visit. */
export function LangFromUrl() {
  const { search } = useLocation()
  useEffect(() => {
    const asked = new URLSearchParams(search).get('lang')
    if (asked) void setLang(asLang(asked))
  }, [search])
  return null
}

/** Shown above the parts that exist only in English. */
export function EnglishOnly() {
  const lang = useLang()
  if (lang === 'en') return null
  return lang === 'fr'
    ? <p className="englishonly" lang="fr">Cette partie est en anglais.</p>
    : <p className="englishonly" lang="ar" dir="rtl">هذا الجزء بالإنجليزية.</p>
}
