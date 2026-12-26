import type { BenchmarkCase, SensorSwitchBenchmark } from '../mission/benchmarkLoader'
import { mulberry32 } from '../lib/random.ts'
import { passportVerdict, type Say, type Verdict } from '../passport/passport.ts'

export type Confidence = 1 | 2 | 3 | 4 | 5
/** What each bet means: "I think I have this chance of being right". Three answers, so a guess is 33%. */
export const CHANCE: Record<Confidence, number> = { 1: 0.33, 2: 0.5, 3: 0.65, 4: 0.8, 5: 0.95 }

/** Quadratic score. Over many answers, honest confidence gives the best total. Range −90 to +100. */
export function betPoints(confidence: Confidence, right: boolean): number {
  const p = CHANCE[confidence]
  return Math.round(100 * (2 * p * (right ? 1 : 0) - p * p))
}

export function seedOf(text: string): number {
  let h = 0x811c9dc5
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193)
  return h >>> 0
}

/** Open months only. Blind Pilot months stay out, so the games do not reveal more of its answers. */
export function playable(b: SensorSwitchBenchmark): BenchmarkCase[] {
  const pilot = new Set([...(b.pilot_study?.set_1 ?? []), ...(b.pilot_study?.set_2 ?? [])].map((c) => c.case_id))
  return b.cases.filter((c) => c.year >= 2022 && !pilot.has(c.case_id))
}

export interface Headline { case: BenchmarkCase; say: Say; answer: Verdict }

export function headlineFor(b: SensorSwitchBenchmark, day: string): Headline {
  const rnd = mulberry32(seedOf(`headline ${day}`))
  const kind = Math.floor(rnd() * 3)
  const months = playable(b).filter((c) => (passportVerdict(c, 'increase') === 'cannot_say') === (kind === 2))
  const c = months[Math.floor(rnd() * months.length)]
  const ai = c.predictions.residual_ai.label
  const raw = c.predictions.raw_handover.label
  const say: Say = kind === 2 ? (raw === 'increase' || raw === 'decrease' ? raw : rnd() < 0.5 ? 'increase' : 'decrease')
    : (ai === 'increase') === (kind === 0) ? 'increase' : 'decrease'
  return { case: c, say, answer: passportVerdict(c, say) }
}

function shuffled<T>(items: T[], rnd: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Complete months only, so Aqua can referee. Half have an AI answer, half do not. */
export function duelFor(b: SensorSwitchBenchmark, seed: string, rounds: number): BenchmarkCase[] {
  const rnd = mulberry32(seedOf(`duel ${seed}`))
  const months = shuffled(playable(b).filter((c) => c.paired_comparison_eligible), rnd)
  const spoke = months.filter((c) => passportVerdict(c, 'increase') !== 'cannot_say')
  const silent = months.filter((c) => passportVerdict(c, 'increase') === 'cannot_say')
  const clear = silent.filter((c) => c.reference_aqua_to_aqua.label !== 'within_margin')
  const flat = silent.filter((c) => c.reference_aqua_to_aqua.label === 'within_margin')
  const quiet = Math.floor(rounds / 2)
  const missed = Math.ceil(quiet / 2)
  return shuffled([...spoke.slice(0, rounds - quiet), ...clear.slice(0, missed), ...flat.slice(0, quiet - missed)], rnd)
}

export type Call = 'increase' | 'decrease' | 'none'
export interface Tally { published: number; wrong: number; missed: number }

export function tally(cases: BenchmarkCase[], calls: Call[]): Tally {
  const out: Tally = { published: 0, wrong: 0, missed: 0 }
  cases.forEach((c, i) => {
    const aqua = c.reference_aqua_to_aqua.label
    if (calls[i] === 'none') { if (aqua === 'increase' || aqua === 'decrease') out.missed += 1 }
    else { out.published += 1; if (calls[i] !== aqua) out.wrong += 1 }
  })
  return out
}

export const aiCall = (c: BenchmarkCase): Call => {
  const label = c.predictions.residual_ai.label
  return passportVerdict(c, 'increase') !== 'cannot_say' && (label === 'increase' || label === 'decrease') ? label : 'none'
}

export const cleanCode = (v: string): string => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
