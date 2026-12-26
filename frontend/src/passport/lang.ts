/** Languages offered on the Passport and Play pages. The rest of the site is in English. */
export type Lang = 'en' | 'fr' | 'ar'
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'fr', name: 'Français' },
  { id: 'ar', name: 'العربية' },
]
const LOCALE: Record<Lang, string> = { en: 'en-US', fr: 'fr-FR', ar: 'ar-MA-u-nu-latn' }

export function asLang(value: string | null | undefined): Lang {
  return value === 'fr' || value === 'ar' ? value : 'en'
}

export function monthYear(year: number, month: number, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALE[lang], { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, 1)))
}

export function monthName(month: number, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALE[lang], { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, month - 1, 1)))
}

const REGION: Record<string, Record<Lang, string>> = {
  'GAUL-3218': { en: 'California', fr: 'Californie', ar: 'كاليفورنيا' },
  'GAUL-826': { en: 'British Columbia', fr: 'Colombie-Britannique', ar: 'كولومبيا البريطانية' },
}
export const REGION_IDS = Object.keys(REGION)
export const regionName = (id: string, lang: Lang): string => REGION[id]?.[lang] ?? id
/** "in California" with the right preposition. */
export const inRegion = (id: string, lang: Lang): string =>
  `${lang === 'fr' ? 'en' : lang === 'ar' ? 'في' : 'in'} ${regionName(id, lang)}`

/** 0.0400 per 1,000 is easier to picture as 4 in 100,000. */
export function perHundredThousand(rate: number): string {
  const n = rate * 100
  return n >= 10 ? n.toFixed(0) : n.toFixed(1)
}
