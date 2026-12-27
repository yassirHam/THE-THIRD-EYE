import type { BenchmarkCase } from '../mission/benchmarkLoader'
import { inRegion, monthYear, type Lang } from './lang.ts'
import { T } from './text.ts'

export type Say = 'increase' | 'decrease' | 'no_change'
export type Verdict = 'supported' | 'contradicted' | 'cannot_say'

export const asSay = (v: string | null | undefined): Say => (v === 'increase' || v === 'no_change' ? v : 'decrease')

/** Same rule as evaluateBriefingClaim. scripts/passport.test.ts compares the two on every open month. */
export function passportVerdict(c: BenchmarkCase, say: Say): Verdict {
  const ai = c.predictions.residual_ai
  if (!c.paired_comparison_eligible || ai.is_abstention || (ai.label !== 'increase' && ai.label !== 'decrease')) return 'cannot_say'
  return ai.label === say ? 'supported' : 'contradicted'
}

export interface Passport {
  id: string
  claim: string
  verdict: Verdict
  why: string[]
  sentence: string
  limits: string[]
}

const CLAIM: Record<Lang, Record<Say, (where: string, when: string) => string>> = {
  en: {
    increase: (r, m) => `Fire activity rose ${r} in ${m}.`,
    decrease: (r, m) => `Fire activity fell ${r} in ${m}.`,
    no_change: (r, m) => `Fire activity did not change ${r} in ${m}.`,
  },
  fr: {
    increase: (r, m) => `Les feux ont augmenté ${r} en ${m}.`,
    decrease: (r, m) => `Les feux ont diminué ${r} en ${m}.`,
    no_change: (r, m) => `Les feux n’ont pas changé ${r} en ${m}.`,
  },
  ar: {
    increase: (r, m) => `ارتفع نشاط الحرائق ${r} في ${m}.`,
    decrease: (r, m) => `انخفض نشاط الحرائق ${r} في ${m}.`,
    no_change: (r, m) => `لم يتغير نشاط الحرائق ${r} في ${m}.`,
  },
}

export const claimText = (c: { region_id: string; year: number; month: number }, say: Say, lang: Lang): string =>
  CLAIM[lang][say](inRegion(c.region_id, lang), monthYear(c.year, c.month, lang))

const signed = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(4)}`

function reasons(c: BenchmarkCase, lang: Lang): string[] {
  const v = c.coverage_check
  const ai = c.predictions.residual_ai
  const raw = c.predictions.raw_handover
  const out: string[] = []
  if (!c.paired_comparison_eligible) {
    const missingNew = v.days_in_period - v.viirs_days_with_file
    const missingOld = v.days_in_period - v.aqua_days_with_file
    if (missingNew > 0) out.push({
      en: `The new satellite (VIIRS) has ${v.viirs_days_with_file} of ${v.days_in_period} days.`,
      fr: `Le nouveau satellite (VIIRS) n’a que ${v.viirs_days_with_file} jours sur ${v.days_in_period}.`,
      ar: `القمر الجديد (VIIRS) لديه ${v.viirs_days_with_file} يومًا من أصل ${v.days_in_period}.`,
    }[lang])
    if (missingOld > 0) out.push({
      en: `The old satellite (Aqua) has ${v.aqua_days_with_file} of ${v.days_in_period} days.`,
      fr: `L’ancien satellite (Aqua) n’a que ${v.aqua_days_with_file} jours sur ${v.days_in_period}.`,
      ar: `القمر القديم (Aqua) لديه ${v.aqua_days_with_file} يومًا من أصل ${v.days_in_period}.`,
    }[lang])
    if (missingNew <= 0 && missingOld <= 0) out.push({
      en: 'Part of the area was not processed on some days.',
      fr: 'Une partie de la zone n’a pas été traitée certains jours.',
      ar: 'لم تُعالَج بيانات جزء من المنطقة في بعض الأيام.',
    }[lang])
    const share = c.matched_date_diagnostic?.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent
    // Outside 0–100% the date effect and the sensor effect pull in opposite directions, so a share would mislead.
    if (share != null && share >= 1 && share <= 100) out.push({
      en: `The missing days alone explain ${share.toFixed(0)}% of the gap between the two satellites.`,
      fr: `Les jours manquants expliquent à eux seuls ${share.toFixed(0)} % de l’écart entre les deux satellites.`,
      ar: `الأيام المفقودة وحدها تفسر ${share.toFixed(0)}% من الفرق بين القمرين.`,
    }[lang])
    out.push({
      en: 'A missing day is not a day without fire.',
      fr: 'Un jour manquant n’est pas un jour sans feu.',
      ar: 'اليوم المفقود ليس يومًا بلا حرائق.',
    }[lang])
    return out
  }
  const gate = c.practical_margin_tau + (ai.sigma_hat ?? 0)
  const effect = ai.effect ?? 0
  if (passportVerdict(c, 'increase') === 'cannot_say') {
    out.push({
      en: `After correction, the change is ${signed(effect)}. It would need to pass ±${gate.toFixed(4)} to count.`,
      fr: `Après correction, l’écart est de ${signed(effect)}. Il devrait dépasser ±${gate.toFixed(4)} pour compter.`,
      ar: `بعد التصحيح يبلغ الفرق ${signed(effect)}، ويجب أن يتجاوز ±${gate.toFixed(4)} ليُعتد به.`,
    }[lang])
  } else {
    out.push({
      en: `After correction, the change is ${signed(effect)}. This passes the limit of ±${gate.toFixed(4)}.`,
      fr: `Après correction, l’écart est de ${signed(effect)}. Il dépasse la limite de ±${gate.toFixed(4)}.`,
      ar: `بعد التصحيح يبلغ الفرق ${signed(effect)}، وهو يتجاوز الحد ±${gate.toFixed(4)}.`,
    }[lang])
  }
  const rawWord = raw.label === 'increase' ? { en: 'a rise', fr: 'une hausse', ar: 'ارتفاعًا' }
    : raw.label === 'decrease' ? { en: 'a fall', fr: 'une baisse', ar: 'انخفاضًا' }
    : { en: 'no clear change', fr: 'aucun changement net', ar: 'عدم وجود تغير واضح' }
  out.push({
    en: `Without correction, the new satellite alone would show ${rawWord.en}.`,
    fr: `Sans correction, le nouveau satellite seul montrerait ${rawWord.fr}.`,
    ar: `من دون تصحيح، يُظهر القمر الجديد وحده ${rawWord.ar}.`,
  }[lang])
  out.push({
    en: 'Both satellites have every day of this month.',
    fr: 'Les deux satellites ont tous les jours de ce mois.',
    ar: 'لدى القمرين بيانات كل أيام هذا الشهر.',
  }[lang])
  return out
}

function defensible(c: BenchmarkCase, lang: Lang): string {
  const r = inRegion(c.region_id, lang)
  const m = monthYear(c.year, c.month, lang)
  const label = passportVerdict(c, 'increase') === 'cannot_say' ? null : c.predictions.residual_ai.label
  if (!label) return {
    en: `The available satellite data do not show whether fire detections ${r} rose or fell in ${m} compared with the same month of 2016–2018.`,
    fr: `Les données satellites disponibles ne permettent pas de dire si les détections de feux ${r} ont augmenté ou diminué en ${m} par rapport au même mois de 2016–2018.`,
    ar: `لا تسمح بيانات الأقمار الصناعية المتاحة بالقول إن رصد الحرائق ${r} ارتفع أو انخفض في ${m} مقارنة بالشهر نفسه من 2016–2018.`,
  }[lang]
  const up = label === 'increase'
  return {
    en: `The satellite fire-detection rate ${r} was ${up ? 'higher' : 'lower'} in ${m} than in the same month of 2016–2018, after correcting for the change of satellite.`,
    fr: `Le taux de détection des feux par satellite ${r} était plus ${up ? 'élevé' : 'bas'} en ${m} que durant le même mois de 2016–2018, après correction du changement de satellite.`,
    ar: `كان معدل رصد الحرائق بالأقمار الصناعية ${r} ${up ? 'أعلى' : 'أدنى'} في ${m} منه في الشهر نفسه من 2016–2018، بعد تصحيح أثر تغيير القمر الصناعي.`,
  }[lang]
}

/** delay: how many minutes later Aqua passed that year than in 2013–2019, when measured. */
function limits(c: BenchmarkCase, lang: Lang, delay: number | null): string[] {
  const out = [{
    en: 'This is a difference from three past years. It is not a long-term trend, a burned area or a number of fires.',
    fr: 'C’est un écart avec trois années passées. Ce n’est ni une tendance longue, ni une surface brûlée, ni un nombre de feux.',
    ar: 'هذا فرق مقارنة بثلاث سنوات سابقة، وليس اتجاهًا طويل المدى ولا مساحة محروقة ولا عدد حرائق.',
  }[lang]]
  if (delay != null) out.push({
    en: `Our reference satellite, Aqua, passed about ${delay} minutes later that year than in 2013–2019. The effect of this delay on fire rates is not proven.`,
    fr: `Notre satellite de référence, Aqua, passait environ ${delay} minutes plus tard cette année-là qu’en 2013–2019. L’effet de ce retard sur les taux de feux n’est pas prouvé.`,
    ar: `كان قمرنا المرجعي Aqua يمر متأخرًا بنحو ${delay} دقيقة في تلك السنة مقارنة بـ 2013–2019. أثر هذا التأخر على معدلات الحرائق غير مُثبت.`,
  }[lang])
  if (c.split === 'dev_2019') out.push({
    en: '2019 was used during development, so this result is not independent evidence.',
    fr: 'L’année 2019 a servi au développement : ce résultat n’est pas une preuve indépendante.',
    ar: 'استُخدمت سنة 2019 أثناء التطوير، لذلك لا تُعد هذه النتيجة دليلًا مستقلًا.',
  }[lang])
  return out
}

export function buildPassport(c: BenchmarkCase, say: Say, lang: Lang, sha256: string, delay: number | null): Passport {
  const code = { increase: 'UP', decrease: 'DOWN', no_change: 'SAME' }[say]
  return {
    id: `TTE-${c.region_id.replace('GAUL-', '')}-${c.year}${String(c.month).padStart(2, '0')}-${code}-${sha256.slice(0, 8)}`,
    claim: claimText(c, say, lang),
    verdict: passportVerdict(c, say),
    why: reasons(c, lang),
    sentence: defensible(c, lang),
    limits: limits(c, lang, delay),
  }
}

/** Plain text for an article or an e-mail: the verdict never travels without its limits and its source. */
export function articleText(p: Passport, lang: Lang, url: string, issued: string, sources: string[]): string {
  const t = T[lang]
  return [
    `${t.claim}${t.colon} ${p.claim}`,
    `${t.verdict}${t.colon} ${t.verdicts[p.verdict]}`,
    `${t.sentence}${t.colon} ${p.sentence}`,
    `${t.limits}${t.colon} ${p.limits.join(' ')}`,
    `${t.sources}${t.colon} The Third Eye, ${p.id}, ${issued}. NASA ${sources.join(', ')}.`,
    url,
  ].join('\n')
}
