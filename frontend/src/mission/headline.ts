// Reads a press headline in English, French or Arabic: which place, which month, which direction.
// Fixed word lists, no language model: the same sentence always gives the same reading, offline.
// When a sentence says anything the check cannot judge, it is refused. A refusal costs a rewrite; a wrong reading misleads.
// Measured by scripts/headline-score.mjs on benchmark/headlines/*.tsv.

export type Say = 'increase' | 'decrease' | 'no_change'
export type RefusalCode =
  | 'empty' | 'unreadable' | 'no_region' | 'morocco' | 'australia' | 'elsewhere' | 'sealed' | 'one_place' | 'several'
  | 'outcome' | 'comparison' | 'quantity' | 'subregion' | 'part_month' | 'year_out' | 'no_year' | 'no_month'
  | 'no_fire' | 'not_a_statement' | 'direction'
export type Reading =
  | { ok: true; regionId: string; year: number; month: number; say: Say }
  | Refusal
/** What was understood before the sentence was refused, so that a page can ask only for the missing part. */
export interface Refusal { ok: false; code: RefusalCode; regionId?: string; year?: number; month?: number; say?: Say }

/** Lower-level spelling differences removed: accents, Arabic vowel marks and hamza, Arabic digits, dashes, quotes. */
export function normalize(text: string): string {
  return text.trim().normalize('NFD')
    .replace(/[\u0300-\u036f\u0610-\u061a\u0640\u064b-\u0655\u0670]/g, '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/\u0649/g, '\u064a')
    .replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
}

/** Whole Arabic words, with the usual attached prefixes (and, in, for, the). */
const ar = (words: string) => new RegExp(`(?<![\u0621-\u064a])(?:[وفبكل]?(?:ال|لل)?)(?:${normalize(words)})(?![\u0621-\u064a])`)
const any = (...res: RegExp[]) => (s: string) => res.some((re) => re.test(s))

const MONTHS: Array<[RegExp, string]> = [
  [/\b(?:jan(?:uary)?|janv(?:ier)?)\b/i, 'يناير|جانفي|كانون الثاني'],
  [/\b(?:feb(?:ruary)?|fevr?(?:ier)?)\b/i, 'فبراير|فيفري|شباط'],
  [/\b(?:mar(?:ch)?|mars)\b/i, 'مارس|آذار'],
  [/\b(?:apr(?:il)?|avr(?:il)?)\b/i, 'أبريل|أفريل|نيسان'],
  [/\b(?:may|mai)\b/i, 'ماي|مايو|أيار'],
  [/\b(?:june?|juin)\b/i, 'يونيو|يونيه|جوان|حزيران'],
  [/\b(?:july?|juil(?:let)?)\b/i, 'يوليو|يوليوز|يوليه|جويلية|تموز'],
  [/\b(?:aug(?:ust)?|aout)\b/i, 'أغسطس|غشت|أوت|آب'],
  [/\b(?:sept?(?:ember)?|septembre)\b/i, 'سبتمبر|شتنبر|أيلول'],
  [/\b(?:oct(?:ober|obre)?)\b/i, 'أكتوبر|تشرين الأول'],
  [/\b(?:nov(?:ember|embre)?)\b/i, 'نوفمبر|نونبر|تشرين الثاني'],
  [/\b(?:dec(?:ember|embre)?)\b/i, 'ديسمبر|دجنبر|كانون الأول'],
]
const MONTH_TESTS = MONTHS.map(([latin, arabic]) => any(latin, ar(arabic)))
const NUMERIC_DATE_RE = /\b(?:20\d{2}[-/.](0?[1-9]|1[0-2])|(0?[1-9]|1[0-2])[-/.]20\d{2})\b/g

const isUp = any(
  /\b(?:increas\w*|higher|rose|risen|ris(?:e|es|ing)|up|upswing|uptick|upturn|surg\w*|soar\w*|spik\w*|jump\w*|leap\w*|climb\w*|grew|grow\w*|swell\w*|swollen|intensif\w*|escalat\w*|accelerat\w*|heighten\w*|elevated|flar(?:e|es|ed|ing)|explod\w*|stronger|more active|more (?:wild)?fire activity)\b/i,
  /\b(?:augment\w*|acceler\w*|hausse|mont(?:e|ent|ee|ees|ait|aient)|progress(?:e|es|ent|ees|ion|ait|aient)|grimp\w*|bond(?:i\w*|s)?|flamb(?:e|ee|ees|ent)|explos\w*|regain|recrudescence|envol\w*|accru\w*|croissant\w*|redoubl\w*|plus (?:actif|active|fort|forte|eleve|elevee|soutenu|soutenue)s?)\b/i,
  ar('ارتفاعا?|ارتفعت?|[يت]رتفع|مرتفعة?|ازديادا?|ازدادت?|[يت]زداد|زيادة|زادت?|[يت]زيد|تزايدا?|تزايدت|[يت]تزايد|متزايدة?|تصاعدا?|تصاعدت|[يت]تصاعد|متصاعدة?|اشتدادا?|اشتدت?|[يت]شتد|قفزة|قفزت?|[يت]قفز|نموا?|نمت|[يت]نمو|تفاقما?|تفاقمت|[يت]تفاقم|تسارعا?|تسارعت|[يت]تسارع|أعلى|أقوى|أكثر نشاطا'),
)
const isDown = any(
  /\b(?:decreas\w*|lower\w*|fell|fallen|fall(?:s|ing)?|down|downturn|drop\w*|declin\w*|shr[aiu]nk\w*|reduc\w*|eas(?:e|es|ed|ing)|dip(?:s|ped|ping)?|plung\w*|plummet\w*|tumbl\w*|slid(?:e|es|ing)?|slow\w*|subsid\w*|abat\w*|wan(?:e|es|ed|ing)|weak\w*|diminish\w*|dwindl\w*|taper\w*|cool(?:s|ed|er|ing)?|calm\w*|quiet\w*|lull|sank|sink(?:s|ing)?|less active|less (?:wild)?fire activity)\b/i,
  /\b(?:baiss\w*|diminu\w*|recul\w*|chut\w*|effondr\w*|accalmie|ralenti\w*|repli\w*|faibli\w*|affaibli\w*|redui\w*|regress\w*|decroi\w*|retomb\w*|moins (?:actif|active|fort|forte|eleve|elevee|soutenu|soutenue)s?|moins d'activite|plus (?:bas|basse|basses|faibles?))\b/i,
  ar('انخفاضا?|انخفضت?|[يت]نخفض|منخفضة?|تراجعا?|تراجعت|[يت]تراجع|هبوطا?|هبطت?|[يت]هبط|تقلصا?|تقلصت|[يت]تقلص|انحسارا?|انحسرت?|[يت]نحسر|تناقصا?|تناقصت|[يت]تناقص|ضعفا?|هدوءا?|هدأت?|[يت]هدأ|أهدأ|خمودا?|خمدت?|تباطؤا?|تباطأت?|[يت]تباطأ|أقل|أدنى|أضعف'),
)
// These carry their own negation ("did not change"), so they are read, then removed, before looking for other negations.
const FLAT_PHRASES = [
  /\b(?:(?:did|does|do|has|have)(?: not|n't)|not|barely|hardly|scarcely) (?:really |significantly |much )?(?:chang|mov|budg)\w*/gi,
  /\b(?:no|little|without) (?:\w+ )?chang\w*/gi,
  /\b(?:aucun|pas de|peu de|sans) (?:\w+ )?changements?/gi,
  /\bn(?:'|e )(?:ont |a |avaient |avait )?(?:presque |quasiment )?(?:pas|guere|peu) (?:vraiment )?(?:chang|evolu|boug|vari)\w*/gi,
  /\bne (?:chang|evolu|boug|vari)\w* (?:pas|guere|presque pas)/gi,
  new RegExp(normalize('(?:لا|بلا|بدون|دون|لم يطرأ|لم تطرأ|لم يحدث)(?: أي)? تغي(?:ي)?ر'), 'g'),
  new RegExp(normalize('(?:لم|لا) [يت]تغير'), 'g'),
]
const isFlatWord = any(
  /\b(?:unchanged|flat|stable|steady|constant|similar|same|plateau\w*|inchang\w*|stagn\w*|constante?s?|meme niveau)\b/i,
  ar('استقرارا?|استقرت?|[يت]ستقر|مستقرة?|ثابتة?|ثباتا?|على حالها?|على حاله|نفس المستوى|المستوى نفسه'),
)
const isNegated = any(
  /\b(?:not|never|neither|nor|without|no|pas|aucune?|jamais|sans|ni|guere)\b|n't\b|\bn(?:e\b|')/i,
  /\b(?:fail\w*|stop\w*|ceas\w*|halt\w*|false|falsely|myth|hoax|untrue|cess\w*|arret\w*|faux|fausse\w*)\b/i,
  ar('لم|لا|لن|ليس|ليست|ما|دون|بدون|بلا|غير|توقفت?|توقف|كاذبة?|خاطئة?'),
)
const isNotStatement = any(
  /[?\u061f]/,
  /\b(?:will|would|could|might|should|expected|likely|forecast\w*|predict\w*|warn\w*|fear\w*|if|whether)\b/i,
  /\b(?:va|vont|pourrai\w*|pourront|devrai\w*|devront|risquent|prevoi\w*|prevu\w*|prevision\w*|craint\w*|craign\w*|si)\b/i,
  /\b(?:augment|diminu|recul|progress|baiss|mont|grimp|chut|explos|flamb)e(?:ra|ront|rait|raient)\b/i,
  ar('هل|ربما|يمكن|سوف|متوقعة?|توقعات?|[يت]توقع|يتوقعون|إذا|تحذيرا?ت?|[يت]حذر'),
  new RegExp(normalize('(?<![ء-ي])قد [يت]')),
)

// Explicit mention of the comparison this check really makes. Removed first, so that "same" is not read as "no change"
// and 2016–2018 is not read as the month under test.
const BASELINES = [
  /\b(?:compared? (?:to|with|against)|relative to|versus|vs\.?|against|than|from) (?:the )?(?:same (?:calendar )?month (?:in|of|during|from) (?:the )?)?(?:2016 *- *2018 (?:modis )?aqua (?:([a-z]+) )?baseline|(?:modis )?aqua baseline (?:for |from |of )?2016 *- *2018)(?: for the same (?:calendar )?month)?\b/i,
  /\b(?:compared? (?:to|with)|than|versus|vs\.?) (?:in )?(?:the )?same (?:calendar )?month (?:in|of|during) 2016 *- *2018\b/i,
  /\b(?:que|par rapport)(?: durant| pendant| en| a| au)*(?: le)? meme mois (?:de |en |durant )?2016 *- *2018\b/i,
  new RegExp(normalize('(?:منه في |مقارنة ب|مقارنة مع ?)(?:ال)?شهر نفسه من 2016 *- *2018')),
]
const isOtherComparison = any(
  /\b(?:month[-\s]+(?:over|on|to)[-\s]+month|year[-\s]+(?:over|on|to)[-\s]+year|m\/?o\/?m|y\/?o\/?y|(?:previous|prior|preceding|last|earlier|before)\s+(?:month|year|season)|(?:same|equivalent)\s+(?:month|period)\s+last\s+year|compared?\s+(?:to|with|against)|relative\s+to|versus|vs|than|par\s+rapport\s+a|comparee?\s+a|d'un\s+mois\s+a\s+l'autre|(?:mois|annee|saison|an)\s+(?:precedent\w*|dernier|derniere|passee?))\b/i,
  /\b(?:(?:month|year|season) (?:ago|earlier|before|prior)|mois sur mois|en glissement (?:mensuel|annuel)|par rapport aux?|que (?:l'an|l'annee|le mois)|since|until|before|after (?!correct)|depuis|jusqu'\w*|avant|apres (?!correct))/i,
  ar('مقارنة|قياسا|الماضي|الماضية|السابق|السابقة|المنصرم|منذ|حتى|قبل'),
)
const isQuantity = any(
  /\b(?:counts?|totals?|tall(?:y|ies)|numbers?|incidents?|occurrences?|ignitions?|events?|nombre|departs? de feu|(?:more|fewer|less|additional|new) (?:wildfires|fires|hotspots|detections)|(?:plus|moins|davantage) d(?:e |')(?:feux|incendies))\b/i,
  /%|\b(?:doubl\w*|tripl\w*|quadrupl\w*|halv\w*|half|twice|moitie|tiers|quarter|third|twofold|threefold|fois|times|per ?cent\w*|pour ?cent|hundreds?|thousands?|dozens?|millions?|centaines?|milliers?|dizaines?)\b/i,
  ar('عدد|أعداد|تضاعفا?|تضاعفت|[يت]تضاعف|ضعفي|ضعفين|أضعاف|نصف|ثلث|ربع|مئات|آلاف|عشرات|مليون|بالمئة|بالمائة|المئة|المائة'),
  /\u0627\u0644\u0636\u0639\u0641(?![\u0621-\u064a])/, // "the double"; without its article the same word means "weakened"
)
/** Subjects near fires that satellite detection rates say nothing about. */
const isOtherOutcome = any(
  /\b(?:burnt|burned|area|acres?|acreage|hectares?|size|severity|severe|intensity|fatalit\w*|emissions?|carbon|co2|smoke|pollution|air quality|temperatures?|rainfall|rain|drought|heat|heatwaves?|winds?|weather|deaths?|injur\w*|victims?|evacu\w*|homes?|hous\w*|buildings?|damages?|loss(?:es)?|costs?|prices?|budgets?|spending|funding|insur\w*|premiums?|claims?|jobs?|unemployment|crews?|firefight\w*|staff\w*|suppression|containment|arson\w*|arrests?|risks?|danger\w*|threats?|hazards?|season length)\b/i,
  /\b(?:superficies?|surfaces?|brulee?s?|gravite|violence|intensite|fumees?|pollution|qualite de l'air|chaleur|canicule|secheresse|vents?|pluies?|meteo|morts?|deces|bless\w*|victimes|maisons|logements|batiments|degats|pertes|couts?|prix|loyers?|depenses|assuranc\w*|primes?|emplois?|chomage|pompiers?|anti-incendies?|lutte|effectifs|arrestations?|criminel\w*|risques?|menaces?)\b/i,
  ar('مساحة|مساحات|هكتارا?|هكتارات|محروقة|دخان|انبعاثات|تلوث|هواء|حرارة|جفاف|رياح|أمطار|طقس|قتلى|وفيات|ضحايا|جرحى|إصابات|إجلاء|منازل|مباني|أضرار|خسائر|تكلفة|تكاليف|كلفة|أسعار|سعر|ميزانية|تمويل|تأمين|بطالة|إطفاء|مكافحة|إخماد|شدة|حدة|خطر|خطورة|مخاطر|اعتقالات?'),
)
const isSubregion = any(
  /\b(?:(?:north|south|east|west)\w*|central|coast\w*|interior|inland|county|counties|city|cities|bay area|valley|island|los angeles|san (?:diego|francisco|bernardino|jose)|sacramento|fresno|malibu|palisades|napa|sonoma|shasta|butte|sierra nevada|vancouver|victoria|kelowna|okanagan|kamloops|prince george|fraser)\b/i,
  /\b(?:nord\w*|sud\w*|ouest|cote|cotier\w*|littoral|interieur|comtes?|ville|vallee|ile|baie)\b|\b(?:l'|a l'|dans l'|de l')est\b/i,
  ar('شمالي?|جنوبي?|شرقي?|غربي?|وسط|ساحل|مقاطعة|مدينة|وادي|جزيرة|خليج|لوس أنجلوس|لوس أنجليس|سان فرانسيسكو|سان دييغو|ساكرامنتو|فانكوفر'),
)
const isPartMonth = any(
  /\b(?:weeks?|weekly|weekends?|days?|daily|overnight|today|yesterday|early|mid|late|first half|second half|start of|end of|semaines?|jours?|hier|aujourd'hui|debut|mi|fin|quinzaine)\b/i,
  ar('أسبوعا?|أسابيع|يوما?|أيام|اليوم|أمس|بداية|أوائل|مطلع|منتصف|أواخر|نهاية'),
)

const isCalifornia = any(/\bcaliforni(?:a|ans?|e|ens?|ennes?)\b|\bGAUL-3218\b/i, ar('كاليفورنيا'))
const isBC = any(/\bbritish\s+columbia(?:ns?)?\b|\bcolombie[-\s]britannique\b|\bb\.?c\.?(?![a-z])|\bGAUL-826\b/i, ar('كولومبيا البريطانية|بريتيش كولومبيا'))
const isMorocco = any(/\b(?:morocco|moroccan|maroc\w*|casablanca|tetouan|rabat|marrakech|tangier|tanger|fes|agadir)\b/i, ar('مغرب|تطوان|طنجة|الدار البيضاء|الرباط|مراكش|فاس|أكادير'))
const isAustralia = any(/\b(?:australian?|australie\w*|top\s*end|darwin|queensland|new\s+south\s+wales|nsw)\b/i, ar('أستراليا'))
const isElsewhere = any(
  /\b(?:baja|basse-californie|oregon|washington|arizona|colorado|texas|florida|hawaii|maui|nevada|idaho|montana|utah|new mexico|alaska|alberta|saskatchewan|manitoba|ontario|quebec|yukon|mexi(?:co|que)|gree(?:ce|k)|grece|portug\w*|spa(?:in|nish)|espagne|fran(?:ce|cais\w*)|ital(?:y|ie)|turke?y|turquie|alger\w*|tunis\w*|bra[sz]il\w*|amazon\w*|siberia|russi\w*|indonesi\w*|chil[ei]|bolivi\w*|angola|africa|afrique|europe)\b/i,
  ar('باخا|أوريغون|واشنطن|أريزونا|تكساس|فلوريدا|هاواي|نيفادا|ألاسكا|ألبرتا|أونتاريو|كيبيك|المكسيك|اليونان|البرتغال|إسبانيا|فرنسا|إيطاليا|تركيا|جزائر|تونس|ليبيا|مصر|لبنان|سوريا|البرازيل|أمازون|روسيا|سيبيريا|إندونيسيا|تشيلي|أفريقيا|إفريقيا|أوروبا'),
)
const isCountry = any(/\b(?:canada|usa|united\s+states|etats-unis)\b/i, ar('كندا|الولايات المتحدة'))

/** Plural fires, or fire followed by a word such as "activity": one named fire growing is not regional activity. */
const isFire = any(
  /\b(?:(?:wild|bush)?fires|hot ?spots?|(?:wild)?fire[- ](?:activity|detections?|rates?|levels?|trends?|signals?|season)|feux|incendies|activite du feu)\b/i,
  ar('حرائق|نيران|بؤر حرارية'),
)
const OPEN_YEARS = [2019, 2022, 2023, 2024, 2025]

export function readHeadline(text: string): Reading {
  let s = normalize(text)
  let baselineMonth: string | undefined
  for (const re of BASELINES) {
    const m = s.match(re)
    if (m) { baselineMonth ??= m[1]; s = s.replace(re, ' ') }
  }
  if (!s.trim()) return { ok: false, code: 'empty' }

  // Uppercase only: "ça" loses its cedilla above and must not become California.
  const ca = isCalifornia(s) || /\bCA\b/.test(text)
  const bc = isBC(s)
  const regionId = ca ? 'GAUL-3218' : bc ? 'GAUL-826' : undefined
  const years = Array.from(s.matchAll(/(?<!\d)((?:19|20)\d{2})(?!\d)/g)).map((m) => Number(m[1]))
  const months = new Set(MONTH_TESTS.flatMap((test, i) => (test(s) ? [i + 1] : [])))
  for (const m of s.matchAll(NUMERIC_DATE_RE)) months.add(Number(m[1] ?? m[2]))
  const [month] = months

  const stripped = FLAT_PHRASES.reduce((out, re) => out.replace(re, ' '), s)
  // The autumn, not a decrease.
  const body = stripped.replace(/\b(?:in|this|last|early|late) (?:the )?fall\b|\bfall (?:of )?(?=20\d\d)/gi, ' ')
  const says: Say[] = []
  if (isUp(body)) says.push('increase')
  if (isDown(body)) says.push('decrease')
  if (stripped !== s || isFlatWord(body)) says.push('no_change')

  const say = says.length === 1 && !isNegated(body) && !isNotStatement(s) ? says[0] : undefined
  const no = (code: RefusalCode): Reading => ({ ok: false, code, regionId, year: years[0], month, say })
  if (!regionId) {
    if (isMorocco(s)) return no('morocco')
    if (isAustralia(s)) return no('australia')
    if (isElsewhere(s) || isCountry(s)) return no('elsewhere')
    return no(!years.length && !month && !says.length ? 'unreadable' : 'no_region')
  }
  if (years.some((y) => y === 2020 || y === 2021)) return no('sealed')
  // The Sierra Nevada is in California, Nevada is not.
  if (isMorocco(s) || isAustralia(s) || isElsewhere(s.replace(/sierra nevada/gi, ' '))) return no('one_place')
  if ((ca && bc) || new Set(years).size > 1 || months.size > 1) return no('several')
  if (isOtherOutcome(s)) return no('outcome')
  if ((baselineMonth && !(month && MONTH_TESTS[month - 1](baselineMonth))) || isOtherComparison(body)) return no('comparison')
  const withoutDates = s.replace(NUMERIC_DATE_RE, ' ').replace(/(?<!\d)20\d{2}(?!\d)|\bGAUL-(?:826|3218)\b/gi, ' ')
  if (isQuantity(s) || /\d/.test(withoutDates)) return no('quantity')
  if (isSubregion(s)) return no('subregion')
  if (isPartMonth(s)) return no('part_month')
  const year = years.find((y) => OPEN_YEARS.includes(y))
  if (!year) return no(years.length ? 'year_out' : 'no_year')
  if (!month) return no('no_month')
  if (!isFire(s)) return no('no_fire')
  if (isNotStatement(s)) return no('not_a_statement')
  if (!say) return no('direction')
  return { ok: true, regionId, year, month, say }
}
