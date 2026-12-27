import type { Refusal, RefusalCode } from '../mission/headline.ts'
import { inRegion, type Lang } from './lang.ts'

/** Why a sentence got no verdict. English comes from the claim checker itself (benchmarkLoader.ts). */
const NOTICES: Record<Exclude<Lang, 'en'>, Record<RefusalCode, string>> = {
  fr: {
    empty: 'Écrivez d’abord un titre.',
    unreadable: 'Je n’ai pas compris ce titre. Exemple : « Baisse des feux en Californie en juillet 2024 ».',
    no_region: 'Je ne trouve pas de région évaluée dans ce titre. Les verdicts existent seulement pour la Californie et la Colombie-Britannique.',
    morocco: 'Le nord du Maroc (Rif et Moyen Atlas) est évalué à part, dans le Research Lab. Ces résultats ne valent pas pour tout le pays. Ici, les verdicts existent pour la Californie et la Colombie-Britannique.',
    australia: 'Le nord de l’Australie était un essai : 22 mois utilisables sur 48, sous le minimum de 24. Aucun verdict n’y est donné.',
    elsewhere: 'Ce lieu n’est pas évalué. Une correction n’est jamais copiée d’un lieu à un autre. Les verdicts existent seulement pour la Californie et la Colombie-Britannique.',
    sealed: '2020 et 2021 sont gardées secrètes pour le test final. Choisissez un mois de 2019 ou de 2022 à 2025.',
    one_place: 'Un seul lieu à la fois. Les autres lieux demandent leur propre évaluation.',
    several: 'Un seul lieu et un seul mois à la fois.',
    outcome: 'Cette vérification porte seulement sur les feux détectés par satellite. Elle ne dit rien des surfaces brûlées, de la fumée, des coûts ou du danger.',
    comparison: 'Chaque mois est comparé au même mois de 2016–2018. Une autre comparaison ne peut pas être vérifiée ici.',
    quantity: 'Cette vérification donne un sens (hausse ou baisse), pas une quantité. Retirez le nombre ou le pourcentage.',
    subregion: 'Les verdicts valent pour la région entière. Une ville ou une partie de la région ne peut pas être vérifiée.',
    part_month: 'Les verdicts valent pour un mois entier. Un jour, une semaine ou un début de mois ne peut pas être vérifié.',
    year_out: '{year} n’est pas dans la période évaluée. Choisissez 2019 ou une année de 2022 à 2025.',
    no_year: 'J’ai compris que ce titre parle de feux {place}, mais il manque l’année.',
    no_month: 'J’ai compris : {place}, {year}. Il manque le mois, car les verdicts sont mensuels.',
    no_fire: 'Ce titre ne parle pas clairement de l’activité des feux. Exemple : « L’activité des feux a baissé… ».',
    not_a_statement: 'Écrivez une affirmation sur un mois passé, pas une question ni une prévision.',
    direction: 'Dites clairement un seul sens : hausse, baisse ou aucun changement.',
  },
  ar: {
    empty: 'اكتب عنوانًا أولًا.',
    unreadable: 'لم أفهم هذا العنوان. مثال: «انخفاض نشاط الحرائق في كاليفورنيا في يوليو 2024».',
    no_region: 'لم أجد منطقة مُقيَّمة في هذا العنوان. الأحكام متاحة لكاليفورنيا وكولومبيا البريطانية فقط.',
    morocco: 'شمال المغرب (الريف والأطلس المتوسط) مُقيَّم على حدة في Research Lab، ولا تنطبق نتائجه على البلد كله. الأحكام هنا متاحة لكاليفورنيا وكولومبيا البريطانية.',
    australia: 'كان شمال أستراليا تجربة: 22 شهرًا صالحًا من 48، أي أقل من الحد الأدنى 24. لا يصدر أي حكم هناك.',
    elsewhere: 'هذا المكان غير مُقيَّم. لا نَنقل تصحيحًا من مكان إلى آخر. الأحكام متاحة لكاليفورنيا وكولومبيا البريطانية فقط.',
    sealed: 'سنتا 2020 و2021 محجوبتان للاختبار النهائي. اختر شهرًا من 2019 أو من 2022 إلى 2025.',
    one_place: 'مكان واحد في كل مرة. الأماكن الأخرى تحتاج إلى تقييم خاص بها.',
    several: 'مكان واحد وشهر واحد في كل مرة.',
    outcome: 'يخص هذا التحقق الحرائق التي ترصدها الأقمار الصناعية فقط، ولا يقول شيئًا عن المساحات المحروقة أو الدخان أو التكاليف أو الخطر.',
    comparison: 'يُقارن كل شهر بالشهر نفسه من 2016–2018. لا يمكن التحقق هنا من مقارنة أخرى.',
    quantity: 'يعطي هذا التحقق اتجاهًا (ارتفاع أو انخفاض) لا كمية. احذف العدد أو النسبة.',
    subregion: 'تخص الأحكام المنطقة كلها. لا يمكن التحقق من مدينة أو جزء من المنطقة.',
    part_month: 'تخص الأحكام شهرًا كاملًا. لا يمكن التحقق من يوم أو أسبوع أو جزء من شهر.',
    year_out: '{year} خارج الفترة المُقيَّمة. اختر 2019 أو سنة من 2022 إلى 2025.',
    no_year: 'فهمت أن العنوان يتحدث عن الحرائق {place}، لكن السنة ناقصة.',
    no_month: 'فهمت: {place}، {year}. الشهر ناقص، والأحكام شهرية.',
    no_fire: 'لا يتحدث هذا العنوان بوضوح عن نشاط الحرائق. مثال: «انخفض نشاط الحرائق…».',
    not_a_statement: 'اكتب جملة خبرية عن شهر مضى، لا سؤالًا ولا توقعًا.',
    direction: 'اذكر اتجاهًا واحدًا بوضوح: ارتفاع أو انخفاض أو عدم تغير.',
  },
}

export function noticeText(refusal: Refusal | undefined, english: string, lang: Lang): string {
  if (lang === 'en' || !refusal) return english
  return NOTICES[lang][refusal.code]
    .replace('{place}', refusal.regionId ? inRegion(refusal.regionId, lang) : '')
    .replace('{year}', String(refusal.year ?? ''))
}
