// Every French and Arabic sentence must match its English one: same values, same numbers, nothing missing.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STRINGS } from '../src/i18n/strings/index.ts'
import { CHAPTERS, VERDICTS } from '../src/story/chapters.ts'

const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join()
/** Arabic writes "two minutes" as one word, without the digit. */
const dual = (s: string) => s.replace('دقيقتين', '2')
const numbers = (s: string) => (dual(s).replace(/(\d)[,\u202f\u00a0 ](?=\d{3}\b)/g, '$1').match(/\d+(\.\d+)?/g) ?? []).sort().join()

test('each sentence is listed once', () => {
  const seen = new Set<string>()
  for (const [en] of STRINGS) { assert.ok(!seen.has(en), `twice: ${en}`); seen.add(en) }
})
test('values and numbers survive translation', () => {
  for (const [en, fr, ar] of STRINGS) for (const text of [fr, ar]) {
    assert.ok(text.trim(), `empty: ${en}`)
    assert.equal(holes(text), holes(en), `values differ: ${en}`)
    assert.equal(numbers(text), numbers(en), `numbers differ: ${en} / ${text}`)
  }
})
test('the whole story is translated', () => {
  const known = new Set(STRINGS.map((entry) => entry[0]))
  const texts = CHAPTERS.flatMap((c) => [c.title, c.hint, c.caption, ...c.nodes.flatMap((n) => [
    ...n.text, ...(n.question ? [n.question] : []), ...n.choices.map((x) => x.label),
    ...(n.art?.kind === 'seam' && n.art.headline ? [n.art.headline] : []),
    ...(n.whyCards ?? []).flatMap((w) => [w.prompt, w.objectLabel, w.title, w.explanation]),
  ])]).concat(VERDICTS.flatMap((v) => [v.label, v.meaning]))
  assert.deepEqual(texts.filter((x) => !known.has(x)), [])
})
