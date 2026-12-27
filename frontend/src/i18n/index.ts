import { useCallback, useSyncExternalStore } from 'react'
import { asLang, type Lang } from '../passport/lang'

/* The interface text lives in the components, in English. French and Arabic are looked up by the
   English sentence in ./strings, which loads only when one of them is chosen. A sentence with no
   translation stays in English and is listed in window.__i18nMissing, which the site checks read. */

export type Vars = Record<string, string | number>
/** English, French, Arabic. {name} marks a value and must appear in all three. */
export type Entry = readonly [en: string, fr: string, ar: string]
export type T = (english: string, vars?: Vars) => string

declare global { interface Window { __i18nMissing?: Set<string> } }

const KEY = 'the-third-eye-lang'
let current: Lang = 'en'
let table: Map<string, Entry> | null = null
const listeners = new Set<() => void>()

/** The language of a shared link first, then the one chosen before, then English. */
function firstChoice(): Lang {
  const asked = new URLSearchParams(window.location.search).get('lang')
  if (asked) return asLang(asked)
  try { return asLang(localStorage.getItem(KEY)) } catch { return 'en' }
}

export async function setLang(next: Lang): Promise<void> {
  if (next !== 'en' && !table) {
    try { table = new Map((await import('./strings')).STRINGS.map((entry) => [entry[0], entry])) }
    catch { return } // offline: keep the language on screen
  }
  current = next
  try { localStorage.setItem(KEY, next) } catch { /* private browsing */ }
  listeners.forEach((notify) => notify())
}

/** Called once before the first render, so a returning reader never sees a flash of English. */
export const startLang = (): Promise<void> => {
  const first = firstChoice()
  return first === 'en' ? Promise.resolve() : setLang(first)
}

export function translate(lang: Lang, english: string, vars?: Vars): string {
  let text = english
  if (lang !== 'en') {
    const entry = table?.get(english)
    if (entry) text = entry[lang === 'fr' ? 1 : 2]
    else (window.__i18nMissing ??= new Set()).add(english)
  }
  if (vars) text = text.replace(/\{(\w+)\}/g, (whole, name: string) => String(vars[name] ?? whole))
  // In right-to-left text a sign would jump to the far side of its number (0.0231-): keep them together.
  return lang === 'ar' ? text.replace(/(^|[\s(\u200f])([±+\u2212-]\d[\d.,]*\d|[±+\u2212-]\d)/g, '$1\u2066$2\u2069') : text
}

const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify) } }
export const useLang = (): Lang => useSyncExternalStore(subscribe, () => current)

export function useT(): T {
  const lang = useLang()
  return useCallback((english, vars) => translate(lang, english, vars), [lang])
}

/** Attributes for a block whose text is translated. */
export const textDir = (lang: Lang) => ({ lang, dir: lang === 'ar' ? 'rtl' : 'ltr' } as const)
export const useTextDir = () => textDir(useLang())
