// How well does the site read a press headline?
// Usage (from frontend/): node --experimental-strip-types scripts/headline-score.mjs dev|test [--list]
// A wrong reading (a verdict on something the headline does not say) is worse than a refusal, so they are counted apart.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { evaluateBriefingClaim } from '../src/mission/benchmarkLoader.ts'

const REGION = { CA: 'GAUL-3218', BC: 'GAUL-826' }
const bench = JSON.parse(readFileSync(new URL('../public/artifacts/ieee_benchmark/sensor_switch_benchmark.json', import.meta.url), 'utf8'))

export function loadHeadlines(set) {
  const lines = readFileSync(new URL(`../../benchmark/headlines/${set}.tsv`, import.meta.url), 'utf8').trim().split(/\r?\n/).slice(1)
  return lines.map((l) => { const [lang, label, text] = l.split('\t'); return { lang, label, text } })
}

/** ok = read correctly, refused = correctly refused, missed = refused although readable, wrong = read incorrectly. */
export function grade({ label, text }) {
  const r = evaluateBriefingClaim(text, bench)
  const refuse = label.startsWith('refuse:')
  if (r.status !== 'matched') return { outcome: refuse ? 'refused' : 'missed', got: r.status }
  const got = `${r.matchedCase.case_id} ${r.claimedDirection}`
  if (refuse) return { outcome: 'wrong', got }
  const [region, period, say] = label.split(' ')
  return { outcome: got === `${REGION[region]}:${period} ${say}` ? 'ok' : 'wrong', got }
}

export function score(set) {
  const rows = loadHeadlines(set).map((h) => ({ ...h, ...grade(h) }))
  const count = (list, o) => list.filter((r) => r.outcome === o).length
  const sum = (list) => ({ readable: list.filter((r) => !r.label.startsWith('refuse:')).length, ok: count(list, 'ok'), missed: count(list, 'missed'),
    to_refuse: list.filter((r) => r.label.startsWith('refuse:')).length, refused: count(list, 'refused'), wrong: count(list, 'wrong') })
  return { rows, summary: { en: sum(rows.filter((r) => r.lang === 'en')), fr: sum(rows.filter((r) => r.lang === 'fr')), ar: sum(rows.filter((r) => r.lang === 'ar')), all: sum(rows) } }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const set = process.argv[2] ?? 'dev'
  const { rows, summary } = score(set)
  console.table(summary)
  if (process.argv.includes('--list')) for (const r of rows) if (r.outcome === 'missed' || r.outcome === 'wrong') console.log(`${r.outcome}\t${r.lang}\t${r.label}\t${r.got}\t${r.text}`)
}
