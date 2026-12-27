import { useCallback } from 'react'
import type { Lang } from '../passport/lang'
import { monthName } from '../passport/lang'
import { useLang } from '.'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTH = new RegExp(`\\b(${MONTHS.join('|')}|${MONTHS.map((m) => m.slice(0, 3)).join('|')})\\b`, 'g')
const PLACES: Record<string, Record<'fr' | 'ar', string>> = {
  California: { fr: 'Californie', ar: 'كاليفورنيا' },
  'British Columbia': { fr: 'Colombie-Britannique', ar: 'كولومبيا البريطانية' },
}

/** Dates and region names that come from the data files: "September 2022", "Sep 2022", "California". */
export function dataText(lang: Lang, text: string): string {
  if (lang === 'en') return text
  return Object.entries(PLACES).reduce((s, [en, name]) => s.replaceAll(en, name[lang]), text)
    .replace(/\bWeek (\d+), (\d{4})(?: \((\S+) to (\S+)\))?/, (_, week, year, from, to) => {
      const days = from ? (lang === 'fr' ? ` (du ${from} au ${to})` : ` (من ${from} إلى ${to})`) : ''
      return `${lang === 'fr' ? 'semaine' : 'الأسبوع'} ${week}, ${year}${days}`
    })
    .replace(MONTH, (m) => monthName(MONTHS.findIndex((full) => full.startsWith(m)) + 1, lang))
}

export function useDataText(): (text: string) => string {
  const lang = useLang()
  return useCallback((text: string) => dataText(lang, text), [lang])
}
