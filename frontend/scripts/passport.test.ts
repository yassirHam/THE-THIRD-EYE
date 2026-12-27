// Trend Passport and games on the published benchmark.
// Run: node --experimental-strip-types --test scripts/passport.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { evaluateBriefingClaim, type SensorSwitchBenchmark } from '../src/mission/benchmarkLoader.ts'
import { LANGS, monthYear, perHundredThousand } from '../src/passport/lang.ts'
import { readArea } from '../src/passport/ownArea.ts'
import { noticeText } from '../src/passport/notices.ts'
import { articleText, buildPassport, claimText, passportVerdict, type Say } from '../src/passport/passport.ts'
import { T } from '../src/passport/text.ts'
import { aiCall, betPoints, CHANCE, cleanCode, duelFor, headlineFor, playable, tally, type Confidence } from '../src/play/games.ts'
import { PLAY } from '../src/play/text.ts'
// @ts-expect-error plain script without types
import { score } from './headline-score.mjs'

const bench = JSON.parse(readFileSync(new URL('../public/artifacts/ieee_benchmark/sensor_switch_benchmark.json', import.meta.url), 'utf8')) as SensorSwitchBenchmark
const byId = (id: string) => bench.cases.find((c) => c.case_id === id)!
const SAYS: Say[] = ['increase', 'decrease', 'no_change']

test('the passport and the headline checker give the same verdict for every month', () => {
  for (const c of bench.cases) for (const say of SAYS) {
    const r = evaluateBriefingClaim(claimText(c, say, 'en'), bench)
    assert.equal(r.status, 'matched', `${c.case_id} ${say}: ${r.message}`)
    assert.equal(r.matchedCase?.case_id, c.case_id)
    assert.equal(r.verdictOnClaim === 'insufficient_evidence' ? 'cannot_say' : r.verdictOnClaim, passportVerdict(c, say), `${c.case_id} ${say}`)
  }
})

test('headlines written by the site are read back correctly in the three languages', () => {
  for (const { id } of LANGS) {
    for (const c of bench.cases) for (const say of SAYS) {
      const r = evaluateBriefingClaim(claimText(c, say, id), bench)
      assert.equal(r.matchedCase?.case_id, c.case_id, `${claimText(c, say, id)} ${r.message}`)
      assert.equal(r.claimedDirection, say)
    }
    assert.equal(evaluateBriefingClaim(T[id].placeholder, bench).status, 'matched')
  }
})

test('the sentence we advise is itself supported when checked again', () => {
  let n = 0
  for (const { id } of LANGS) for (const c of bench.cases) {
    if (passportVerdict(c, 'increase') === 'cannot_say') continue
    const { sentence } = buildPassport(c, 'increase', id, '', null)
    assert.equal(evaluateBriefingClaim(sentence, bench).verdictOnClaim, 'supported', sentence)
    n += 1
  }
  assert.ok(n > 100)
})

test('headline sets: no wrong reading, and no loss of understanding', () => {
  for (const [set, least] of [['dev', 63], ['test', 62]] as const) {
    const { rows, summary } = score(set)
    assert.deepEqual(rows.filter((r) => r.outcome === 'wrong').map((r) => r.text), [])
    assert.ok(summary.all.ok >= least, `${set}: ${summary.all.ok}`)
  }
})

test('a headline without its month keeps what was understood, in the reader’s language', () => {
  const r = evaluateBriefingClaim('Les feux ont augmenté en Californie en 2024', bench)
  assert.deepEqual(r.refusal, { ok: false, code: 'no_month', regionId: 'GAUL-3218', year: 2024, month: undefined, say: 'increase' })
  assert.match(noticeText(r.refusal, r.message, 'fr'), /en Californie, 2024/)
  assert.match(noticeText(r.refusal, r.message, 'ar'), /كاليفورنيا/)
  assert.equal(noticeText(r.refusal, r.message, 'en'), r.message)
})

test('words that look like a place, a month or a direction are not mistaken', () => {
  const read = (t: string) => evaluateBriefingClaim(t, bench).claimedDirection
  for (const t of [
    'Ça chauffe : les feux augmentent en juillet 2024', // "ca" without its accent
    'Baja California fires rose in July 2024',
    'Colombie : les feux augmentent en juillet 2024',
    'The Park Fire grows in California in July 2024', // one named fire
    'Le feu progresse en Californie en juillet 2024',
    'California fires rose in early July 2024',
    'California fires rose since July 2024',
    'Northern B.C. fire activity rose in September 2022',
    'Les feux n’augmentent plus en Californie en juillet 2024',
    'Les feux augmenteront en Californie en juillet 2025',
    'California fires may rise in July 2025',
    'It is false that California fires rose in July 2024',
    'سترتفع الحرائق في كاليفورنيا في يوليو 2025',
    'قد ترتفع الحرائق في كاليفورنيا في يوليو 2025',
  ]) assert.equal(read(t), undefined, t)
  assert.equal(read('لقد ارتفع نشاط الحرائق في كاليفورنيا في يوليو 2024'), 'increase')
  assert.equal(read('California fire activity fell in July 2024'), 'decrease')
})

test('an incomplete month never gives a direction, in any language', () => {
  const c = byId('GAUL-3218:2024-07')
  for (const { id } of LANGS) {
    const p = buildPassport(c, 'decrease', id, 'a'.repeat(64), 35)
    assert.equal(p.verdict, 'cannot_say')
    assert.ok(p.why.some((w) => w.includes('20') && w.includes('31')))
    assert.ok(p.why.some((w) => w.includes('59')))
    assert.ok(p.limits.some((w) => w.includes('35')))
    assert.ok(p.why.length && p.sentence && !p.sentence.includes('undefined'))
    assert.match(p.id, /^TTE-3218-202407-DOWN-a{8}$/)
  }
})

test('the share of missing days is shown only when it can be read as a share', () => {
  for (const c of bench.cases.filter((x) => !x.paired_comparison_eligible)) {
    const share = c.matched_date_diagnostic?.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent
    const shown = buildPassport(c, 'decrease', 'en', '', null).why.some((w) => w.includes('% of the gap'))
    assert.equal(shown, share != null && share >= 1 && share <= 100, c.case_id)
  }
})

test('dates and rates are readable', () => {
  assert.equal(monthYear(2024, 7, 'en'), 'July 2024')
  assert.equal(monthYear(2024, 7, 'fr'), 'juillet 2024')
  assert.match(monthYear(2024, 7, 'ar'), /2024/)
  assert.equal(perHundredThousand(0.04), '4.0')
  assert.equal(perHundredThousand(0.145546), '15')
})

test('own area: size is right, and broken files are refused', () => {
  const box = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] } }
  const a = readArea(JSON.stringify(box))
  assert.ok(!('error' in a) && Math.abs(a.km2 - 12364) < 10, JSON.stringify(a))
  assert.deepEqual(readArea('{'), { error: 'json' })
  assert.deepEqual(readArea('{"type":"Point","coordinates":[0,0]}'), { error: 'polygon' })
  assert.deepEqual(readArea('{"type":"Polygon","coordinates":[[[0,0],[500,0],[1,1],[0,0]]]}'), { error: 'coordinates' })
  assert.deepEqual(readArea('{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1]]]}'), { error: 'coordinates' })
})

test('honest confidence gives the best expected score', () => {
  const levels = Object.keys(CHANCE).map(Number) as Confidence[]
  for (const honest of levels) {
    const expected = (c: Confidence) => CHANCE[honest] * betPoints(c, true) + (1 - CHANCE[honest]) * betPoints(c, false)
    const best = levels.reduce((a, b) => (expected(b) > expected(a) ? b : a))
    assert.equal(best, honest)
  }
})

test('games avoid pilot months, repeat for the same seed and mix the three answers', () => {
  const pilot = new Set([...bench.pilot_study!.set_1, ...bench.pilot_study!.set_2].map((c) => c.case_id))
  const seen: Record<string, number> = {}
  for (let i = 0; i < 365; i += 1) {
    const day = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)
    const h = headlineFor(bench, day)
    assert.equal(headlineFor(bench, day).case.case_id, h.case.case_id)
    assert.ok(!pilot.has(h.case.case_id) && h.case.year >= 2022)
    seen[h.answer] = (seen[h.answer] ?? 0) + 1
  }
  for (const k of ['supported', 'contradicted', 'cannot_say']) assert.ok(seen[k] > 80, JSON.stringify(seen))
  assert.ok(playable(bench).every((c) => c.year !== 2020 && c.year !== 2021))
})

test('a duel uses distinct complete months and counts mistakes against Aqua', () => {
  for (const rounds of [6, 8]) for (const seed of ['a', 'b', 'class ATLAS7']) {
    const cases = duelFor(bench, seed, rounds)
    assert.equal(new Set(cases.map((c) => c.case_id)).size, rounds)
    assert.ok(cases.every((c) => c.paired_comparison_eligible))
    const ai = tally(cases, cases.map(aiCall))
    assert.deepEqual(ai, { published: rounds / 2, wrong: 0, missed: Math.ceil(rounds / 4) })
    const loud = tally(cases, cases.map(() => 'decrease' as const))
    assert.equal(loud.published, rounds)
    assert.equal(loud.missed, 0)
    assert.ok(loud.wrong >= 1)
  }
  assert.equal(cleanCode(' atlas-7! long code'), 'ATLAS7LO')
})

test('each episode has one right answer, and every language has the same structure', () => {
  const shape = (v: unknown): unknown => Array.isArray(v) ? v.map(shape)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v
  for (const { id } of LANGS) {
    assert.deepEqual(shape(PLAY[id]), shape(PLAY.en))
    assert.deepEqual(shape(T[id]), shape(T.en))
    for (const e of PLAY[id].episodes) assert.equal(e.choices.filter((c) => c.right).length, 1)
    assert.deepEqual(PLAY[id].episodes.map((e) => e.choices.findIndex((c) => c.right)), PLAY.en.episodes.map((e) => e.choices.findIndex((c) => c.right)))
  }
})

test('the text for an article keeps the verdict, every limit, the source and the link', () => {
  const c = byId('GAUL-3218:2024-07')
  for (const { id } of LANGS) {
    const p = buildPassport(c, 'decrease', id, 'abcdef0123', 12)
    const text = articleText(p, id, 'https://example.test/passport?x=1', '2026-12-27', ['MYD14A1.061', 'VNP14A1.002'])
    for (const part of [p.claim, T[id].verdicts[p.verdict], p.sentence, ...p.limits, p.id, 'MYD14A1.061', 'https://example.test/passport?x=1']) assert.ok(text.includes(part), `${id}: ${part}`)
  }
})

test('numbers quoted in the story match the data', () => {
  const c = byId('GAUL-3218:2024-07')
  assert.equal(Math.round(100 * (1 - c.observations.viirs_target_rate / c.observations.aqua_baseline_rate)), 21)
  assert.equal(c.matched_date_diagnostic!.missing_viirs_dates.length, 11)
  assert.equal(Math.round(c.matched_date_diagnostic!.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent!), 59)
  assert.equal(c.reference_aqua_to_aqua.label, 'increase')
  assert.equal(c.predictions.stage_a_point.a_h!.toFixed(1), '1.5')
  const nov = byId('GAUL-826:2022-11')
  assert.ok(nov.predictions.residual_ai.effect! > 0 && nov.reference_aqua_to_aqua.effect! < 0 && nov.predictions.residual_ai.is_abstention)
})
