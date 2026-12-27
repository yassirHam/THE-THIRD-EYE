import { useT } from '../i18n'

const WORDS: [string, string][] = [
  ['Residual AI + uncertainty check', 'Our careful estimate. It corrects the new satellite, then answers only if the change is large enough.'],
  ['Stage A, a_H, single factor', 'The simple correction. One number multiplies every reading of the new satellite.'],
  ['Raw VIIRS, raw handover', 'The new satellite as it is, with no correction.'],
  ['Eligible or paired month', 'A month that both satellites observed every day, over the whole area.'],
  ['Withheld', 'We cannot say.'],
  ['Unsupported claim', 'A rise or fall announced while the reference saw no clear change.'],
  ['Baseline', 'The same calendar month in 2016–2018. A result is a difference from those three years. It is not a long-term trend.'],
  ['0.04 per 1,000 usable cell-days', 'Picture 100,000 squares of land, each 1 km wide, seen without clouds. Four of them show a fire.'],
]

/** Everyday meaning of the technical labels used in tables and exports. */
export default function PlainWords() {
  const t = useT()
  return (
    <details className="plainwords">
      <summary>{t('What do these words mean?')}</summary>
      <dl>{WORDS.map(([term, meaning]) => <div key={term}><dt>{t(term)}</dt><dd>{t(meaning)}</dd></div>)}</dl>
    </details>
  )
}
