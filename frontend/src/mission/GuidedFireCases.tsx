import { useLang, useT, useTextDir, type T } from '../i18n'
import { dataText, useDataText } from '../i18n/data'
import { EnglishOnly } from '../i18n/LangSelect'
import type { Lang } from '../passport/lang'
import { cityStatus } from '../lab/globalCitiesLoader'
import { CityScores } from '../lab/CityAudit'
import MonthPicker from './MonthPicker'
import { benchmarkMonth } from './monthOptions'
import { coverageSummary, dateReplay } from './benchmarkLoader'
import { useEffect, useMemo, useState } from 'react'
import OrezGuide, { WhyThisResult, type WhyDetailItem } from '../components/OrezGuide'
import { FACTS } from '../content/facts'
import type { ProfessorMood } from '../story/Professor'
import {
  loadGlobalCities,
  loadRegionalTransferReport,
  type GlobalCitiesArtifact,
  type GlobalCityRecord,
  type RegionalTransferReport,
} from '../lab/globalCitiesLoader'
import type {
  BenchmarkCase,
  EqualBudgetRepairArtifact,
  EqualBudgetReplayExample,
  SensorSwitchBenchmark,
} from './benchmarkLoader'

const LABEL_PLAIN: Record<string, string> = {
  increase: 'Fire rose (increase)',
  decrease: 'Fire fell (decrease)',
  within_margin: 'Flat (within ±0.01 margin)',
  insufficient_evidence: 'Not enough proof (withheld)',
}

const SELECTOR_SHORT: Record<string, string> = {
  uncertainty_aware_spread: 'Uncertainty spread (highest net score)',
  ai_evidence_selector: 'AI selector',
  highest_activity_neighbor: 'Highest-activity neighbor',
}

const OUTCOME_BADGE: Record<string, { text: string; cls: string }> = {
  recovered_correct: { text: 'Recovered correct conclusion', cls: 'ms__tag--ok' },
  kept_correct: { text: 'Preserved correct conclusion', cls: 'ms__tag--ok' },
  lost_correct: { text: 'Withdrew correct conclusion', cls: 'ms__tag--warn' },
  new_error: { text: 'Introduced wrong conclusion', cls: 'ms__tag--warn' },
  unchanged_withheld: { text: 'Still withheld', cls: '' },
}

function fmtRate(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : v.toFixed(4)
}

/** The same five names appear in the step bar, in Professor Orez's card and in the tour. */
const GUIDED_STEP_NAMES = ['Pick a month', 'Compare the satellites', 'Read the verdict', 'Hide 9 days', 'Recover 3 days']

function monthNameOf(periodLabel: string): string {
  return periodLabel.split(' ')[0] || periodLabel
}

function blockDateLabel(periodLabel: string, days: number[], lang: Lang): string {
  const m = dataText(lang, monthNameOf(periodLabel))
  if (!days.length) return m
  const range = `${days[0]}–${days[days.length - 1]}`
  return lang === 'en' ? `${m} ${range}` : `${range} ${m}`
}

/** Coverage in the reader's language. The data file states it in English. */
function coverageText(c: BenchmarkCase, lang: Lang, t: T): string {
  if (lang === 'en') return coverageSummary(c)
  const v = c.coverage_check
  const days = t('Aqua {a}/{n} days, VIIRS {v}/{n} days.', { a: v.aqua_days_with_file, v: v.viirs_days_with_file, n: v.days_in_period })
  return v.ineligible_reasons.includes('low_processed_coverage') ? `${days} ${t('Part of the study area was not processed.')}` : days
}

function buildConclusionSentence(c: BenchmarkCase, lang: Lang, t: T): { sentence: string; detail: string; mood: ProfessorMood } {
  const ai = c.predictions.residual_ai
  const ref = c.reference_aqua_to_aqua
  const place = dataText(lang, c.region_name)
  const period = dataText(lang, c.period_label)
  if (!c.paired_comparison_eligible) {
    return {
      sentence: `${t('Insufficient coverage for {period}.', { period })} ${coverageText(c, lang, t)}`,
      detail: (lang === 'en' && dateReplay(c)) || t('The comparison requires complete daily files and a fully processed footprint.'),
      mood: 'thinking',
    }
  }
  if (ai.label === 'insufficient_evidence') {
    const gate = (c.practical_margin_tau + (ai.sigma_hat ?? 0)).toFixed(4)
    return {
      sentence: t('Evidence is insufficient for {place} in {period}: the adjusted shift stays inside the ±{gate} sensor-switch uncertainty band.', { place, period, gate }),
      detail: (lang === 'en' && ai.withhold_reason) || t('Cross-sensor calibration error could still flip the direction, so the verdict is withheld.'),
      mood: 'thinking',
    }
  }
  const rose = ai.label === 'increase'
  const agrees = ref.label === ai.label
  return {
    sentence: agrees
      ? t(rose ? 'The estimated fire detection rate in {place} rose in {period}, and same-sensor MODIS Aqua agrees.' : 'The estimated fire detection rate in {place} fell in {period}, and same-sensor MODIS Aqua agrees.', { place, period })
      : t(rose ? 'Adjusted VIIRS estimates fire rose in {place} ({period}), though same-sensor MODIS Aqua reads {label}.' : 'Adjusted VIIRS estimates fire fell in {place} ({period}), though same-sensor MODIS Aqua reads {label}.', { place, period, label: t(LABEL_PLAIN[ref.label] ?? ref.label) }),
    detail: t('Residual AI estimates {rate} vs. the {baseline} of {base} (clear of the ±{gate} gate).', { rate: fmtRate(ai.target_rate), baseline: baselineText(c, lang, t), base: fmtRate(c.observations.aqua_baseline_rate), gate: (c.practical_margin_tau + (ai.sigma_hat ?? 0)).toFixed(4) }),
    mood: agrees ? 'correct' : 'thinking',
  }
}

/** "2016–2018 Aqua September baseline". */
function baselineText(c: BenchmarkCase, lang: Lang, t: T): string {
  return lang === 'en' ? c.baseline_label : t('2016–2018 Aqua baseline for {month}', { month: dataText(lang, monthNameOf(c.period_label)) })
}

export interface GuidedFireCasesProps {
  bench: SensorSwitchBenchmark
  activeCase: BenchmarkCase
  eqRepair: EqualBudgetRepairArtifact | null
  fromStory: boolean
  step: number
  onStepChange: (next: number) => void
  paused: boolean
  onTogglePause: () => void
  selectedReplayId: string
  onSelectReplayId: (id: string) => void
  revealedBlockIdx: number | null
  onRevealBlockIdx: (idx: number | null) => void
  onSelectCase: (caseId: string) => void
  onOpenExpert: (targetTab?: 'case' | 'results') => void
  /** Opens Expert Results scrolled directly to the Counterfactual Simulator. */
  onOpenSimulator?: () => void
  /** Opens Expert mode with the headline checker visible. */
  onTestHeadline?: () => void
}

export default function GuidedFireCases({
  bench,
  activeCase,
  eqRepair,
  fromStory,
  step,
  onStepChange,
  paused,
  onTogglePause,
  selectedReplayId,
  onSelectReplayId,
  revealedBlockIdx,
  onRevealBlockIdx,
  onSelectCase,
  onOpenExpert,
  onOpenSimulator,
  onTestHeadline,
}: GuidedFireCasesProps) {
  const t = useT()
  const lang = useLang()
  const text = useTextDir()
  const d = useDataText()
  const english = lang === 'en' ? {} : ({ lang: 'en', dir: 'ltr' } as const)
  const place = d(activeCase.region_name)
  const period = d(activeCase.period_label)
  const [showCaseSwitcher, setShowCaseSwitcher] = useState(false)
  const [showSameSensorAqua, setShowSameSensorAqua] = useState(false)
  const [placeScope, setPlaceScope] = useState<'statewide' | 'cities' | 'transfer'>('statewide')
  const [globalCities, setGlobalCities] = useState<GlobalCitiesArtifact | null>(null)
  const [transferReport, setTransferReport] = useState<RegionalTransferReport | null>(null)
  const [selectedCityId, setSelectedCityId] = useState<string>('US-LOSANGELES')
  // Step 5 bookkeeping: which 3-day blocks the visitor has revealed, and whether they finished the case.
  const [comparedBlocks, setComparedBlocks] = useState<number[]>([])
  const [finished, setFinished] = useState(false)

  useEffect(() => {
    setComparedBlocks([])
    setFinished(false)
  }, [activeCase.case_id, selectedReplayId])

  useEffect(() => {
    if (revealedBlockIdx === null) return
    setComparedBlocks((prev) => (prev.includes(revealedBlockIdx) ? prev : [...prev, revealedBlockIdx]))
  }, [revealedBlockIdx])

  useEffect(() => {
    if (step < 5) setFinished(false)
  }, [step])

  useEffect(() => {
    const base = `${import.meta.env.BASE_URL}artifacts/`
    loadGlobalCities(base).then((res) => {
      if (res) {
        setGlobalCities(res)
        if (!res.cities.some((c) => c.city_id === 'US-LOSANGELES') && res.cities[0]) {
          setSelectedCityId(res.cities[0].city_id)
        }
      }
    }).catch(() => {})
    loadRegionalTransferReport(base).then((rep) => {
      if (rep) setTransferReport(rep)
    }).catch(() => {})
  }, [])

  const selectedCity: GlobalCityRecord | null = useMemo(() => {
    if (!globalCities) return null
    return globalCities.cities.find((c) => c.city_id === selectedCityId) ?? globalCities.cities[0] ?? null
  }, [globalCities, selectedCityId])

  const featuredCities = useMemo(() => {
    if (!globalCities) return []
    const ids = ['US-LOSANGELES', 'US-PARADISE', 'US-MAUI', 'US-MIAMI', 'US-DENVER', 'US-NEWYORK', 'MA-CASABLANCA', 'MA-TETOUAN']
    return ids
      .map((id) => globalCities.cities.find((c) => c.city_id === id))
      .filter((c): c is GlobalCityRecord => Boolean(c))
  }, [globalCities])

  const caseReplays: EqualBudgetReplayExample[] = useMemo(() => {
    const all = eqRepair?.replay_examples_2024_2025 ?? []
    return all.filter((r) => r.case_id === activeCase.case_id)
  }, [eqRepair, activeCase.case_id])

  // Known from FACTS before the replay file loads, so the step total never jumps from 3 to 5.
  const hasReplay = caseReplays.length > 0 || (FACTS.replayCaseIds as readonly string[]).includes(activeCase.case_id)
  const totalSteps = hasReplay ? 5 : 3
  const clampedStep = Math.min(step, totalSteps)

  const activeReplay: EqualBudgetReplayExample | null = useMemo(() => {
    if (!caseReplays.length) return null
    return caseReplays.find((r) => r.replay_id === selectedReplayId) ?? caseReplays[0]
  }, [caseReplays, selectedReplayId])

  const revealedBlock = useMemo(() => {
    if (!activeReplay || revealedBlockIdx === null) return null
    return activeReplay.candidate_blocks.find((b) => b.block_index === revealedBlockIdx) ?? null
  }, [activeReplay, revealedBlockIdx])

  const quickCases = useMemo(() => {
    const wanted = [
      { id: 'GAUL-826:2022-09', tag: 'Start here · raw data missed an Aqua increase' },
      { id: 'GAUL-3218:2025-06', tag: 'Includes the missing-days test' },
      { id: 'GAUL-3218:2024-07', tag: '11 satellite days missing' },
      { id: 'GAUL-826:2022-11', tag: 'Where a simple fix fails' },
      { id: 'GAUL-3218:2025-09', tag: 'Includes the missing-days test' },
    ]
    return wanted
      .map((w) => {
        const found = bench.cases.find((c) => c.case_id === w.id)
        return found ? { item: found, tag: w.tag } : null
      })
      .filter((x): x is { item: BenchmarkCase; tag: string } => x !== null)
  }, [bench.cases])

  const conclusion = useMemo(() => buildConclusionSentence(activeCase, lang, t), [activeCase, lang, t])

  // Scientific provenance derived strictly from the activeCase driving the verdict
  const verdictWhyDetails: WhyDetailItem[] = useMemo(() => {
    const ai = activeCase.predictions.residual_ai
    const cov = activeCase.coverage_check
    const sc = activeCase.reversal_analysis?.scalar_reversal
    const gate = activeCase.practical_margin_tau + (ai.sigma_hat ?? 0)
    return [
      { label: 'Sensors', value: 'MODIS Aqua (MYD14A1 · 1 km) & VIIRS SNPP (VNP14A1 · 1 km grid from 750 m observations)' },
      { label: 'Target & baseline', value: `${activeCase.period_label} vs. ${activeCase.baseline_label}` },
      { label: 'Daily file coverage', value: `VIIRS ${cov.viirs_days_with_file}/${cov.days_in_period} days · Aqua ${cov.aqua_days_with_file}/${cov.days_in_period} days` },
      { label: 'Unit', value: 'Detected fire cell-days per 1,000 usable clear land cell-days' },
      { label: 'Thresholds & gate', value: `Practical margin ±${activeCase.practical_margin_tau} · OOF error gate ±${gate.toFixed(4)} (σ=${fmtRate(ai.sigma_hat)})` },
      { label: 'Method & reversal check', value: `Residual AI (2016–2018 LOYO fit) · ${sc?.equality_factor ? `flips sign at ${sc.equality_factor.toFixed(2)}×` : 'withheld on missing days'}` },
    ]
  }, [activeCase])

  const replayWhyDetails: WhyDetailItem[] = useMemo(() => {
    if (!activeReplay || !revealedBlock) return []
    const ar = revealedBlock.after_reveal
    return [
      { label: 'Simulated gap', value: `${activeReplay.mask_label} (${activeReplay.before_masked.visible_days_count}/${activeReplay.days_in_month} visible days before reveal)` },
      { label: 'Revealed 3-day block', value: `${blockDateLabel(activeReplay.period_label, revealedBlock.days, 'en')} · ${revealedBlock.revealed_viirs_d.toLocaleString('en-US')} fire / ${revealedBlock.revealed_viirs_o.toLocaleString('en-US')} clear cell-days (VIIRS ${revealedBlock.revealed_viirs_rate.toFixed(4)})` },
      { label: 'Updated 24-day estimate', value: `VIIRS ${ar.combined_viirs_rate.toFixed(4)} → Residual AI ${ar.ai_pred_rate.toFixed(4)} (Δ ${ar.ai_effect_vs_baseline >= 0 ? '+' : ''}${ar.ai_effect_vs_baseline.toFixed(4)})` },
      { label: 'Decision gate', value: `Practical margin ±${activeReplay.practical_margin_tau} + OOF σ (${ar.ai_sigma.toFixed(4)}) = ±${ar.ai_gate_threshold.toFixed(4)}` },
      { label: 'Full-month Aqua reference', value: `${LABEL_PLAIN[activeReplay.aqua_reference_direction]} (${activeReplay.aqua_full_target_rate.toFixed(4)} vs. baseline ${activeReplay.aqua_baseline_rate.toFixed(4)})` },
      { label: 'Pre-reveal selector score', value: `Uncertainty spread ${revealedBlock.spread_score.toFixed(4)} · Selected by: ${revealedBlock.selected_by.length ? revealedBlock.selected_by.map((s) => SELECTOR_SHORT[s] ?? s).join(', ') : 'none'}` },
    ]
  }, [activeReplay, revealedBlock])

  // Build Orez's step copy and real primary action
  const orezConfig = useMemo(() => {
    const directIntro = t(fromStory
      ? 'Continuing from Story Mode — now let’s test a real NASA fire month together.'
      : 'Fire Cases checks whether an apparent fire trend still holds across a satellite switch and missing days.')

    if (placeScope === 'cities' && selectedCity) {
      const isCal = cityStatus(selectedCity) === 'calibrated_local'
      return {
        stepTitle: t('Explore 62 live NASA cities'),
        nextPreview: 'Return to a 5-step statewide investigation',
        question: t('What do real NASA satellites observe over {city} ({country})?', { city: selectedCity.name, country: t(selectedCity.country) }),
        lines: [
          isCal
            ? t('{city} is locally calibrated on its own 2016–2018 overlap ({n} paired months).', { city: selectedCity.name, n: selectedCity.audit?.n_paired_eligible ?? selectedCity.eval_2022_2025.n_paired_eligible })
            : t('{city} shows raw NASA LP DAAC observations only — we never copy California or British Columbia factors here.', { city: selectedCity.name }),
          t('Pick another US or Morocco city here, or jump back to a step-by-step California or British Columbia case.'),
        ],
        mood: (isCal ? 'explaining' : 'thinking') as ProfessorMood,
        fromStoryNote: `${t(globalCities?.auditSummary ? 'V2 city audit' : 'Historical V1 rates')} · ${t('{a} calibrated locally and {b} raw-only. No city inherits regional results.', { a: globalCities?.auditSummary?.n_calibrated ?? globalCities?.progress.n_cities_calibrated ?? '—', b: globalCities?.auditSummary?.n_raw_only ?? globalCities?.progress.n_cities_raw_only ?? '—' })}`,
        primaryAction: {
          label: `${t('Next: {name}', { name: d('British Columbia, Sep 2022') })} ${t('→')}`,
          onClick: () => {
            setPlaceScope('statewide')
            onSelectCase('GAUL-826:2022-09')
            onStepChange(2)
          },
        },
        secondaryActions: [
          {
            label: d('California, Jun 2025'),
            onClick: () => {
              setPlaceScope('statewide')
              onSelectCase('GAUL-3218:2025-06')
              onStepChange(1)
            },
          },
          { label: t('Open in Expert'), onClick: () => onOpenExpert('case') },
        ],
      }
    }

    if (placeScope === 'transfer' && transferReport) {
      return {
        stepTitle: t('Northern Australia transfer pilot'),
        nextPreview: 'Investigate a complete evaluated month',
        question: t('Can we score {place} under the frozen transfer rules?', { place: lang === 'en' ? transferReport.region.name : t('Northern Australia') }),
        lines: [
          t('Only {n} of 48 evaluation months passed paired NASA coverage — below our preregistered 24-month gate.', { n: transferReport.eligible_evaluation_months }),
          t('So test scores stay closed instead of cherry-picking partial savanna months.'),
        ],
        mood: 'thinking' as ProfessorMood,
        fromStoryNote: t('Preregistered regional transfer pilot ({cells} native 1 km cells · {version}).', { cells: transferReport.footprint_cells.toLocaleString('en-US'), version: transferReport.protocol_version ?? '' }),
        primaryAction: {
          label: `${t('Next: Investigate California missing-days case')} ${t('→')}`,
          onClick: () => {
            setPlaceScope('statewide')
            onSelectCase('GAUL-3218:2024-07')
            onStepChange(2)
          },
        },
        secondaryActions: [
          {
            label: t('Explore 62 live cities'),
            onClick: () => setPlaceScope('cities'),
          },
          { label: t('Open in Expert'), onClick: () => onOpenExpert('case') },
        ],
      }
    }

    if (clampedStep === 1) {
      return {
        stepTitle: t(GUIDED_STEP_NAMES[0]),
        nextPreview: GUIDED_STEP_NAMES[1],
        question: t('Did fire activity change in {place} in {period}?', { place, period }),
        lines: [
          t('Let’s look at {place} in {period}.', { place, period }),
          t('Can we tell whether fire activity changed, or could switching satellites explain it?'),
        ],
        mood: 'thinking' as ProfessorMood,
        fromStoryNote: directIntro,
        primaryAction: {
          label: `${t('Start with this month')} ${t('→')}`,
          onClick: () => onStepChange(2),
        },
        secondaryActions: [
          { label: t('Open in Expert'), onClick: () => onOpenExpert('case') },
        ],
      }
    }

    if (clampedStep === 2) {
      return {
        stepTitle: t(GUIDED_STEP_NAMES[1]),
        nextPreview: GUIDED_STEP_NAMES[2],
        question: t('What are the two satellites and the historical baseline showing?'),
        lines: [
          t('The top bar is the usual fire level for this month, measured by the old satellite (MODIS Aqua) in 2016–2018.'),
          t('The next bars show this month from the new satellite (VIIRS): raw, then adjusted to the old satellite’s scale. Compare each one with the dashed line.'),
        ],
        mood: 'explaining' as ProfessorMood,
        fromStoryNote: null,
        primaryAction: {
          label: `${t('Next: {name}', { name: t('Read the verdict') })} ${t('→')}`,
          onClick: () => onStepChange(3),
        },
        secondaryActions: [
          { label: t(showSameSensorAqua ? 'Hide MODIS Aqua check' : 'Show same-sensor Aqua check'), onClick: () => setShowSameSensorAqua((v) => !v) },
        ],
      }
    }

    if (clampedStep === 3) {
      const nextCaseId = activeCase.region_id === 'GAUL-3218' ? 'GAUL-826:2022-09' : 'GAUL-3218:2025-06'
      const nextCaseLabel = d(activeCase.region_id === 'GAUL-3218' ? 'British Columbia, Sep 2022' : 'California, Jun 2025')
      return {
        stepTitle: t(GUIDED_STEP_NAMES[2]),
        nextPreview: hasReplay ? GUIDED_STEP_NAMES[3] : `Try another place: ${nextCaseLabel}`,
        question: t('What can we actually conclude for this month?'),
        lines: [conclusion.sentence, conclusion.detail],
        mood: conclusion.mood,
        fromStoryNote: null,
        primaryAction: hasReplay
          ? {
              label: `${t('Next: What if 9 days were missing?')} ${t('→')}`,
              onClick: () => {
                onRevealBlockIdx(null)
                onStepChange(4)
              },
            }
          : {
              label: `${t('Next: {name}', { name: nextCaseLabel })} ${t('→')}`,
              onClick: () => {
                onSelectCase(nextCaseId)
                onStepChange(1)
              },
            },
        secondaryActions: [
          { label: t('Choose another month'), onClick: () => onStepChange(1) },
          ...(onOpenSimulator && activeCase.split === 'open_applicability_2022_2025'
            ? [{ label: `${t('Simulate outages & k*')} ${t('→')}`, onClick: onOpenSimulator }]
            : []),
          { label: t('Open in Expert'), onClick: () => onOpenExpert('case') },
        ],
      }
    }

    if (clampedStep === 4 && activeReplay) {
      const winnerBlk = activeReplay.candidate_blocks[activeReplay.winner_block_index]
      const winnerLabel = blockDateLabel(activeReplay.period_label, winnerBlk.days, lang)
      return {
        stepTitle: t(GUIDED_STEP_NAMES[3]),
        nextPreview: GUIDED_STEP_NAMES[4],
        question: t('Imagine nine days were missing from {period}. Which three days would you recover?', { period: d(activeReplay.period_label) }),
        lines: [
          t('This simulation uses the {n} visible days. Even after recovering three days, six are missing and the public calendar would still withhold the comparison.', { n: activeReplay.before_masked.visible_days_count }),
          t('Pick a block to see how it changes the estimate, or let the uncertainty-spread rule choose.'),
        ],
        mood: 'thinking' as ProfessorMood,
        fromStoryNote: null,
        primaryAction: {
          label: `${t('Pick for me: {days}', { days: winnerLabel })} ${t('→')}`,
          onClick: () => {
            onRevealBlockIdx(winnerBlk.block_index)
            onStepChange(5)
          },
        },
        secondaryActions: [
          { label: t('Open in Expert'), onClick: () => onOpenExpert('results') },
        ],
      }
    }

    // Step 5: Compare choices
    if (activeReplay && revealedBlock) {
      const ar = revealedBlock.after_reveal
      const pickedLabel = blockDateLabel(activeReplay.period_label, revealedBlock.days, lang)
      const aiPick = activeReplay.candidate_blocks.find((b) => b.selected_by.includes('ai_evidence_selector'))
      const spreadPick = activeReplay.candidate_blocks.find((b) => b.selected_by.includes('uncertainty_aware_spread'))
      const lost = aiPick?.after_reveal.outcome_vs_before === 'lost_correct'
      const selectorNote = aiPick
        ? [
            t(lost ? 'Our AI selector picked {days} here, and that was the wrong choice.' : 'Our AI selector picked {days} here.', { days: blockDateLabel(activeReplay.period_label, aiPick.days, lang) }),
            spreadPick
              ? t('The model-assisted uncertainty-spread rule had the highest net score in these trials (here it picked {days}).', { days: blockDateLabel(activeReplay.period_label, spreadPick.days, lang) })
              : t('The model-assisted uncertainty-spread rule had the highest net score in these trials.'),
            ...(lost ? [t('We show this failure on purpose.')] : []),
          ].join(' ')
        : null

      // End screen: shown after the visitor presses Finish.
      if (finished) {
        const nextCaseId = activeCase.region_id === 'GAUL-3218' ? 'GAUL-826:2022-09' : 'GAUL-3218:2024-07'
        const nextCaseLabel = d(activeCase.region_id === 'GAUL-3218' ? 'British Columbia, Sep 2022' : 'California, Jul 2024')
        return {
          stepTitle: t('Case complete'),
          nextPreview: `Try ${nextCaseLabel}, open Expert, or test a headline`,
          question: t('You audited {place}, {period}. Here is what you learned.', { place, period }),
          lines: [
            t('You compared {n} different 3-day recoveries. The same budget of three days can keep a correct verdict or lose it, depending on which days you recover.', { n: comparedBlocks.length }),
            selectorNote ?? t('The Third Eye only publishes a direction when it survives the uncertainty gate.'),
          ],
          mood: 'correct' as ProfessorMood,
          fromStoryNote: null,
          primaryAction: {
            label: `${t('Try another case: {name}', { name: nextCaseLabel })} ${t('→')}`,
            onClick: () => {
              setFinished(false)
              onRevealBlockIdx(null)
              onSelectCase(nextCaseId)
              onStepChange(1)
            },
          },
          secondaryActions: [
            ...(onOpenSimulator ? [{ label: `${t('Simulate outages & k*')} ${t('→')}`, onClick: onOpenSimulator }] : []),
            { label: t('Open in Expert'), onClick: () => onOpenExpert('case') },
            { label: t('Test a headline'), onClick: () => onTestHeadline?.() },
          ],
        }
      }

      const altBlock =
        activeReplay.candidate_blocks.find(
          (b) =>
            b.block_index !== revealedBlock.block_index &&
            !comparedBlocks.includes(b.block_index) &&
            b.after_reveal.outcome_vs_before !== ar.outcome_vs_before,
        ) ??
        activeReplay.candidate_blocks.find((b) => b.block_index !== revealedBlock.block_index && !comparedBlocks.includes(b.block_index))
      // After one comparison the visitor has seen the point; offer Finish instead of another toggle.
      const canFinish = comparedBlocks.length >= 2 || !altBlock
      const altLabel = altBlock && !canFinish ? blockDateLabel(activeReplay.period_label, altBlock.days, lang) : null

      const dir = t(activeReplay.aqua_reference_direction)
      let line1 = ''
      let line2 = ''
      let mood: ProfessorMood = 'explaining'
      if (ar.outcome_vs_before === 'kept_correct') {
        line1 = t('Revealing {days} preserved the correct {dir} conclusion (rate error {error}).', { days: pickedLabel, dir, error: ar.abs_error_vs_aqua.toFixed(4) })
        line2 = altLabel
          ? t('Now compare {days} to see why choosing different days changes the verdict.', { days: altLabel })
          : t('Try another place or open Expert to inspect the full benchmark.')
        mood = 'correct'
      } else if (ar.outcome_vs_before === 'lost_correct') {
        line1 = t('Revealing {days} pulled the estimate inside the uncertainty gate, withdrawing the correct {dir} conclusion.', { days: pickedLabel, dir })
        line2 = altLabel
          ? t('Compare {days} next to see how a different 3-day choice preserves the conclusion.', { days: altLabel })
          : t('Try another block to compare how the choice affects the conclusion.')
        mood = 'wrong'
      } else if (ar.outcome_vs_before === 'recovered_correct') {
        line1 = t('Revealing {days} pushed the shift past the uncertainty gate, recovering the correct {dir} conclusion.', { days: pickedLabel, dir })
        line2 = activeReplay.case_id === 'GAUL-3218:2025-09'
          ? t('In September 2025 any of the 3 blocks recovers the verdict; try California, June 2025 to see where choosing which block matters.')
          : t('Compare another block or explore another place.')
        mood = 'correct'
      } else {
        line1 = t('Revealing {days} left the verdict as {label}.', { days: pickedLabel, label: t(LABEL_PLAIN[ar.ai_verdict] ?? ar.ai_verdict) })
        line2 = altLabel ? t('Compare {days} to see whether another 3-day window changes the result.', { days: altLabel }) : t('Explore another place or open Expert.')
      }

      if (canFinish && selectorNote) line2 = selectorNote

      return {
        stepTitle: t(GUIDED_STEP_NAMES[4]),
        nextPreview: canFinish ? 'Finish this case' : `Compare ${altLabel}`,
        question: t('What did revealing those three days change?'),
        lines: [line1, line2],
        mood,
        fromStoryNote: null,
        primaryAction: canFinish
          ? {
              label: `${t('Finish this case')} ${t('→')}`,
              onClick: () => setFinished(true),
            }
          : {
              label: `${t('Next: Compare {days}', { days: altLabel ?? '' })} ${t('→')}`,
              onClick: () => onRevealBlockIdx(altBlock!.block_index),
            },
        secondaryActions: [
          { label: t('Choose another month'), onClick: () => { onRevealBlockIdx(null); onStepChange(1) } },
          { label: t('Open in Expert'), onClick: () => onOpenExpert('case') },
        ],
      }
    }

    return {
      stepTitle: t(GUIDED_STEP_NAMES[4]),
      nextPreview: 'Pick a 3-day block to inspect',
      question: t('Choose a 3-day block to inspect.'),
      lines: [t('Pick any 3-day block to see how it updates the verdict.')],
      mood: 'explaining' as ProfessorMood,
      fromStoryNote: null,
      primaryAction: undefined,
      secondaryActions: [{ label: t('Open in Expert'), onClick: () => onOpenExpert('case') }],
    }
  }, [
    activeCase,
    activeReplay,
    clampedStep,
    comparedBlocks,
    conclusion,
    finished,
    fromStory,
    globalCities?.auditSummary,
    globalCities?.progress.n_cities_calibrated,
    globalCities?.progress.n_cities_raw_only,
    hasReplay,
    onOpenExpert,
    onRevealBlockIdx,
    onSelectCase,
    onStepChange,
    onTestHeadline,
    placeScope,
    revealedBlock,
    selectedCity,
    showCaseSwitcher,
    showSameSensorAqua,
    transferReport,
    t,
    d,
    lang,
    place,
    period,
  ])

  const baseRate = activeCase.observations.aqua_baseline_rate
  const viirsRate = activeCase.observations.viirs_target_rate
  const aiRate = activeCase.predictions.residual_ai.target_rate ?? 0
  const aquaTargetRate = activeCase.observations.aqua_target_rate
  const maxBar = Math.max(baseRate, viirsRate, aiRate, showSameSensorAqua && aquaTargetRate !== null ? aquaTargetRate : 0, 0.02) * 1.16
  const barPct = (v: number) => `${Math.max(4, (v / maxBar) * 100).toFixed(1)}%`

  const handleBack = () => {
    if (clampedStep <= 1) return
    if (clampedStep === 5) onRevealBlockIdx(null)
    onStepChange(clampedStep - 1)
  }

  const pickCase = (id: string) => {
    setPlaceScope('statewide')
    onSelectCase(id)
    setShowCaseSwitcher(false)
    setShowSameSensorAqua(false)
    onRevealBlockIdx(null)
    onStepChange(1)
  }

  return (
    <div className={`orez-stage ${paused ? 'orez-stage--paused' : ''}`} {...text}>
      <div className="orez-stage__rail">
        <OrezGuide
          step={placeScope === 'statewide' ? clampedStep : 1}
          totalSteps={placeScope === 'statewide' ? totalSteps : 1}
          stepTitle={orezConfig.stepTitle}
          question={orezConfig.question}
          lines={orezConfig.lines}
          mood={orezConfig.mood}
          layout="rail"
          paused={paused}
          onTogglePause={onTogglePause}
          canGoBack={placeScope === 'statewide' && clampedStep > 1}
          onBack={handleBack}
          primaryAction={orezConfig.primaryAction}
          secondaryActions={orezConfig.secondaryActions}
          fromStoryNote={orezConfig.fromStoryNote}
          primaryTour="mission-next"
        />
      </div>

      <div className="orez-stage__main">
      {/* ONE NAMED STEP BAR: where am I, what comes next. Earlier steps are clickable. */}
      {placeScope === 'statewide' && (
        <ol className="gfc-steps" aria-label={t('Step {n} of {total}', { n: clampedStep, total: totalSteps })}>
          {GUIDED_STEP_NAMES.slice(0, totalSteps).map((name, i) => {
            const n = i + 1
            const state = n < clampedStep ? 'done' : n === clampedStep ? 'now' : 'todo'
            return (
              <li key={name} className={`gfc-steps__item is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
                {state === 'done' ? (
                  <button type="button" onClick={() => { if (n < 5) onRevealBlockIdx(null); onStepChange(n) }}>
                    <span className="gfc-steps__n" aria-hidden="true">✓</span>{t(name)}
                  </button>
                ) : (
                  <span><span className="gfc-steps__n" aria-hidden="true">{n}</span>{t(name)}</span>
                )}
              </li>
            )
          })}
        </ol>
      )}

      {/* PLACE CHOOSER: only when choosing a case (step 1) or browsing cities / the transfer pilot */}
      {(placeScope !== 'statewide' || clampedStep === 1) && (
      <div className="orez-scopebar" role="group" aria-label={t('Choose a place')} data-tour="mission-places">
        <span className="orez-scopebar__label">{t('Place:')}</span>
        <button
          type="button"
          className={`chip ${placeScope === 'statewide' && activeCase.region_id === 'GAUL-3218' ? '' : 'chip--quiet'}`}
          aria-pressed={placeScope === 'statewide' && activeCase.region_id === 'GAUL-3218'}
          onClick={() => pickCase('GAUL-3218:2025-06')}
        >
          {d('California')}
        </button>
        <button
          type="button"
          className={`chip ${placeScope === 'statewide' && activeCase.region_id === 'GAUL-826' ? '' : 'chip--quiet'}`}
          aria-pressed={placeScope === 'statewide' && activeCase.region_id === 'GAUL-826'}
          onClick={() => pickCase('GAUL-826:2022-09')}
        >
          {d('British Columbia')}
        </button>
        <button
          type="button"
          className={`chip ${placeScope === 'cities' ? '' : 'chip--quiet'}`}
          aria-pressed={placeScope === 'cities'}
          onClick={() => setPlaceScope('cities')}
        >
          {t('{n} cities (US & Morocco)', { n: globalCities?.progress.n_cities_completed ?? 62 })}
        </button>
        {transferReport && (
          <button
            type="button"
            className={`chip ${placeScope === 'transfer' ? '' : 'chip--quiet'}`}
            aria-pressed={placeScope === 'transfer'}
            onClick={() => setPlaceScope('transfer')}
          >
            {t('Northern Australia (pilot)')}
          </button>
        )}
      </div>
      )}

      {/* NASA LP DAAC city boxes with per-city calibration status */}
      {placeScope === 'cities' && selectedCity && (
        <section className="ms__card ms__card--main" {...english} aria-label="62 live NASA cities evaluation">
          <EnglishOnly />
          <div className="ms__headrow">
            <div>
              <span className="ms__kicker">
                NASA LP DAAC City Box · {cityStatus(selectedCity) === 'calibrated_local' ? 'Locally calibrated (2016–2018 overlap)' : 'Raw observations only (zero cross-region transfer)'}
              </span>
              <h2 className="ms__title" style={{ marginTop: 4 }}>
                {selectedCity.name} · {selectedCity.country}
              </h2>
            </div>
            <label className="ms__selectlabel">
              <span>All live cities ({globalCities?.cities.length ?? 0})</span>
              <select
                className="ms__select"
                aria-label="Choose any of the 62 live NASA cities"
                value={selectedCity.city_id}
                onChange={(e) => setSelectedCityId(e.target.value)}
              >
                {(globalCities?.cities ?? []).map((c) => (
                  <option key={c.city_id} value={c.city_id}>
                    {c.name} ({c.country}) · {cityStatus(c) === 'calibrated_local' ? 'calibrated' : 'raw only'}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="ms__btnrow">
            {featuredCities.map((c) => (
              <button
                key={c.city_id}
                type="button"
                className={`chip ${c.city_id === selectedCity.city_id ? '' : 'chip--quiet'}`}
                aria-pressed={c.city_id === selectedCity.city_id}
                onClick={() => setSelectedCityId(c.city_id)}
              >
                {c.name.split(',')[0]} ({c.country === 'Morocco' ? 'MA' : 'US'})
              </button>
            ))}
          </div>

          {selectedCity.audit && <CityScores audit={selectedCity.audit} />}
          <strong>{globalCities?.monthlyVersion === 2 ? 'V2 monthly rates' : 'Historical V1 rates and calibration'}</strong>
          <dl className="ms__kv">
            <div>
              <dt>Local status &amp; cells</dt>
              <dd>
                <strong>{selectedCity.status === 'calibrated_local' ? 'Locally calibrated' : 'Raw observations only'}</strong> · {selectedCity.n_fp.toLocaleString('en-US')} native 1 km cells
              </dd>
            </div>
            <div>
              <dt>2022–2025 complete months</dt>
              <dd>
                <strong>{selectedCity.eval_2022_2025.n_paired_eligible}/{selectedCity.eval_2022_2025.n_months_total}</strong> eligible ({selectedCity.eval_2022_2025.n_partial_withheld} withheld)
              </dd>
            </div>
            <div>
              <dt>{selectedCity.status === 'calibrated_local' ? '2022–2025 MAE (Raw / a_H / Seas / AI)' : 'Observed fire cell-days'}</dt>
              <dd>
                {selectedCity.status === 'calibrated_local' ? (
                  <strong>
                    {fmtRate(selectedCity.eval_2022_2025.raw_mae)} / {fmtRate(selectedCity.eval_2022_2025.stage_a_mae)} / {fmtRate(selectedCity.eval_2022_2025.seasonal_mae)} / {fmtRate(selectedCity.eval_2022_2025.residual_ai_mae)}
                  </strong>
                ) : (
                  <>Aqua {selectedCity.eval_2022_2025.aqua_fire_cell_days} · VIIRS {selectedCity.eval_2022_2025.viirs_fire_cell_days}</>
                )}
              </dd>
            </div>
          </dl>

          {(() => {
            const months = selectedCity.monthly_2022_2025
            const maxR = Math.max(0.01, ...months.flatMap((m) => [m.r_aqua ?? 0, m.r_viirs ?? 0, m.r_ai ?? 0]))
            return (
              <div>
                <p className="ms__sub" style={{ marginBottom: 8 }}>
                  Open 2022–2025 monthly fire rate (Amber = MODIS Aqua · Teal = VIIRS raw{selectedCity.status === 'calibrated_local' ? ' · Ivory = local Residual AI' : ''}). Peak: {maxR.toFixed(4)} / 1,000 clear cell-days.
                </p>
                <div className="orez-cityspark" role="img" aria-label={`${selectedCity.name} 2022 to 2025 monthly fire rates`}>
                  {months.map((m) => (
                    <div
                      key={m.ym}
                      className={`orez-cityspark__col ${m.elig ? '' : 'is-partial'}`}
                      title={`${m.ym} (${m.elig ? 'complete' : `partial ${m.a_days}/${m.days}d`}) · Aqua ${fmtRate(m.r_aqua)} · VIIRS ${fmtRate(m.r_viirs)}${m.r_ai !== null ? ` · AI ${fmtRate(m.r_ai)}` : ''}`}
                    >
                      <span className="orez-cityspark__bar orez-cityspark__bar--aqua" style={{ height: `${Math.min(100, ((m.r_aqua ?? 0) / maxR) * 100)}%` }} />
                      <span className="orez-cityspark__bar orez-cityspark__bar--viirs" style={{ height: `${Math.min(100, ((m.r_viirs ?? 0) / maxR) * 100)}%` }} />
                      {m.r_ai !== null && (
                        <span className="orez-cityspark__bar orez-cityspark__bar--ai" style={{ height: `${Math.min(100, (m.r_ai / maxR) * 100)}%` }} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

          {selectedCity.raw_only_reason && (
            <p className="ms__note">{selectedCity.raw_only_reason}</p>
          )}
        </section>
      )}

      {/* PREREGISTERED NORTHERN AUSTRALIA TOP END TRANSFER PILOT */}
      {placeScope === 'transfer' && transferReport && (
        <section className="ms__card ms__card--main" {...english} aria-label="Northern Australia Top End transfer pilot">
          <EnglishOnly />
          <div className="ms__card-meta">
            <span className="ms__id">{transferReport.region.id}</span>
            <span>{transferReport.footprint_cells.toLocaleString('en-US')} native 1 km cells</span>
            <span className="ms__tag ms__tag--warn">Insufficient overlap · Scores withheld</span>
          </div>
          <h2 className="ms__title">{transferReport.region.name}</h2>
          <p className="ms__sub">
            Preregistered out-of-region transfer pilot ({transferReport.protocol_version}) extracted directly from NASA LP DAAC ({transferReport.products.aqua} + {transferReport.products.viirs}).
          </p>
          <dl className="ms__kv">
            <div>
              <dt>Eligible 2022–2025 months</dt>
              <dd><strong>{transferReport.eligible_evaluation_months} / 48</strong> (preregistered minimum gate: 24)</dd>
            </div>
            <div>
              <dt>Training overlap (2016–2018)</dt>
              <dd>{Object.entries(transferReport.complete_training_weeks_by_year).map(([y, w]) => `${y}: ${w}w`).join(' · ')} (passed 26w gate)</dd>
            </div>
            <div>
              <dt>Test metrics status</dt>
              <dd><strong>Closed before scoring</strong> ({Object.keys(transferReport.excluded_months).length} months excluded by NASA gaps)</dd>
            </div>
          </dl>
          <div className="ms__banner ms__banner--warn" role="status">
            <div>
              <strong>Fail-closed governance in action</strong>
              <p style={{ margin: '4px 0 0' }}>
                Rather than cherry-picking the {transferReport.eligible_evaluation_months} complete savanna months or relaxing the preregistered 24-month coverage gate after seeing the data, The Third Eye keeps Top End test scores closed.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* STEP 1: PICK A MONTH. One title, one row of suggested months, calendar for the full record. */}
      {placeScope === 'statewide' && (clampedStep === 1 || showCaseSwitcher) && (
        <section className="ms__card" aria-label={t('Choose a fire case')} data-tour="mission-case">
          <h2 className="ms__title" style={{ margin: 0 }}>
            {place} · {period}
          </h2>
          <p className="ms__sub" style={{ margin: 0 }}>
            {activeCase.paired_comparison_eligible
              ? t('Both satellites recorded all {n} days of this month.', { n: activeCase.coverage_check.days_in_period })
              : coverageText(activeCase, lang, t)}
            {' '}{t('Compared with the usual {month} level in 2016–2018.', { month: d(monthNameOf(activeCase.period_label)) })}
          </p>

          <div className="gfc-pick">
            <span className="gfc-pick__label" id="gfc-suggested">{t('Suggested months')}</span>
            <div className="ms__btnrow" role="group" aria-labelledby="gfc-suggested">
              {quickCases.map(({ item, tag }) => (
                <button
                  key={item.case_id}
                  type="button"
                  className={`gfc-pick__chip ${item.case_id === activeCase.case_id ? 'is-active' : ''}`}
                  aria-pressed={item.case_id === activeCase.case_id}
                  onClick={() => pickCase(item.case_id)}
                >
                  <strong>{lang === 'en' && item.region_name === 'British Columbia' ? 'BC' : d(item.region_name)} · {d(item.period_label)}</strong>
                  <span>{t(tag)}</span>
                </button>
              ))}
            </div>
            <div className="gfc-pick__all">
              <span>{t('Explore all {n} months', { n: bench.cases.length })}</span>
              <MonthPicker id="guided-month" label={t('Choose a month')} options={bench.cases.map(c => benchmarkMonth(c, 'guided'))} translated
                value={activeCase.case_id} onChange={pickCase} />
            </div>
          </div>

          {clampedStep === 1 && (
            <div className="ms__barlist" style={{ marginTop: 12 }} role="img" aria-label={t('Starting comparison of historical MODIS Aqua baseline and raw VIIRS for the selected month')}>
              <div className="ms__baritem">
                <div className="ms__barlbl">
                  <strong>{t('Usual level · old satellite (MODIS Aqua)')}</strong>
                  <span>{baselineText(activeCase, lang, t)} ({t('1 km grid')})</span>
                </div>
                <div className="ms__track">
                  <div className="ms__fill ms__fill--base" style={{ width: barPct(baseRate) }} />
                  <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
                </div>
                <span className="ms__num">{fmtRate(baseRate)}</span>
              </div>
              <div className="ms__baritem">
                <div className="ms__barlbl">
                  <strong>{t('This month · new satellite (VIIRS), raw')}</strong>
                  <span>{period} ({t('1 km grid')} · {t('unadjusted')})</span>
                </div>
                <div className="ms__track">
                  <div className="ms__fill ms__fill--viirs" style={{ width: barPct(viirsRate) }} />
                  <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
                </div>
                <span className="ms__num">{fmtRate(viirsRate)}</span>
              </div>
            </div>
          )}
        </section>
      )}

      {/* STEPS 2 & 3: COMPARISON CHART; AT STEP 3 THE VERDICT LEADS */}
      {placeScope === 'statewide' && (clampedStep === 2 || clampedStep === 3) && (
        <section className="ms__card ms__card--main" aria-label={t('Satellite comparison evidence')}>
          {clampedStep === 3 && (
            <div className={`gfc-verdict gfc-verdict--${activeCase.predictions.residual_ai.label === 'insufficient_evidence' ? 'hold' : 'ok'}`} role="status">
              <span className="gfc-verdict__label">{t('Verdict')}</span>
              <strong>{t(LABEL_PLAIN[activeCase.predictions.residual_ai.label] ?? activeCase.predictions.residual_ai.label)}</strong>
              <p>{conclusion.sentence}</p>
            </div>
          )}

          <h2 className="ms__title" style={{ margin: 0 }}>
            {t('{place}, {period}: compared with the usual level', { place, period })}
          </h2>
          <p className="ms__sub" style={{ margin: 0 }}>
            {t('Bars show fire cell-days per 1,000 clear land cell-days. The dashed line is the usual 2016–2018 level ({rate}).', { rate: fmtRate(baseRate) })}
          </p>

          <div className="ms__barlist" role="img" aria-label={t('Labeled comparison of historical MODIS Aqua baseline, raw VIIRS, and sensor-switch adjusted Residual AI')}>
            <div className="ms__baritem">
              <div className="ms__barlbl">
                <strong>{t('Usual level · old satellite (MODIS Aqua)')}</strong>
                <span>{baselineText(activeCase, lang, t)} ({t('1 km grid')})</span>
              </div>
              <div className="ms__track">
                <div className="ms__fill ms__fill--base" style={{ width: barPct(baseRate) }} />
                <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
              </div>
              <span className="ms__num">{fmtRate(baseRate)}</span>
            </div>

            <div className="ms__baritem">
              <div className="ms__barlbl">
                <strong>{t('This month · new satellite (VIIRS), raw')}</strong>
                <span>{period} ({t('1 km grid')} · {t('{n}% usable', { n: (activeCase.observations.viirs_usable_fraction * 100).toFixed(0) })})</span>
              </div>
              <div className="ms__track">
                <div className="ms__fill ms__fill--viirs" style={{ width: barPct(viirsRate) }} />
                <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
              </div>
              <span className="ms__num">{fmtRate(viirsRate)}</span>
            </div>

            <div className="ms__baritem">
              <div className="ms__barlbl">
                <strong>{t('This month · VIIRS adjusted (Residual AI)')}</strong>
                <span>{t('Rescaled to the old satellite’s scale (typical error ±{error})', { error: fmtRate(activeCase.predictions.residual_ai.sigma_hat) })}</span>
              </div>
              <div className="ms__track">
                <div className="ms__fill ms__fill--ai" style={{ width: barPct(aiRate) }} />
                <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
              </div>
              <span className="ms__num">{fmtRate(aiRate)}</span>
            </div>

            {(showSameSensorAqua || clampedStep === 3) && aquaTargetRate !== null && (
              <div className="ms__baritem">
                <div className="ms__barlbl">
                  <strong>{t('This month · old satellite (check)')}</strong>
                  <span>{t('MODIS Aqua, same satellite as the usual level: the answer we compare against')}</span>
                </div>
                <div className="ms__track">
                  <div className="ms__fill ms__fill--aqua" style={{ width: barPct(aquaTargetRate) }} />
                  <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
                </div>
                <span className="ms__num">{fmtRate(aquaTargetRate)}</span>
              </div>
            )}
          </div>

          {clampedStep === 3 && (
            <div className="ms__reveal">
              <WhyThisResult
                summary={conclusion.detail}
                details={verdictWhyDetails}
                note={`Benchmark artifact SHA-256: ${bench._manifest?.sha256 ?? 'verified locally'}. Aqua MODIS is a same-sensor satellite reference, not ground-truth fire count; NASA FIRMS point hotspots are excluded.`}
              />
            </div>
          )}
        </section>
      )}

      {/* STEPS 4 & 5: SIMULATED 9-DAY GAP ARCHIVE REPLAY (ONLY FOR CASES WITH REAL REPLAY DATA) */}
      {placeScope === 'statewide' && (clampedStep === 4 || clampedStep === 5) && activeReplay && (
        <section className="ms__card ms__card--main" aria-label={t('Simulated 9-day gap archive replay')}>
          <div className="ms__headrow">
            <h2 className="ms__title" style={{ margin: 0 }}>
              {t('{place}, {period}: {n} days hidden', { place: d(activeReplay.region_name), period: d(activeReplay.period_label), n: activeReplay.before_masked.hidden_days.length || 9 })}
            </h2>
            {caseReplays.length > 1 && (
              <div className="ms__btnrow" role="group" aria-label={t('Which days are hidden')}>
                <span className="ms__note" style={{ alignSelf: 'center' }}>{t('Hidden days:')}</span>
                {caseReplays.map((rp) => (
                  <button
                    key={rp.replay_id}
                    type="button"
                    className={`chip ${rp.replay_id === activeReplay.replay_id ? '' : 'chip--quiet'}`}
                    aria-pressed={rp.replay_id === activeReplay.replay_id}
                    onClick={() => {
                      onSelectReplayId(rp.replay_id)
                      onRevealBlockIdx(null)
                      onStepChange(4)
                    }}
                  >
                    {t(rp.mask_id === 'mid_month_9d' ? 'One gap mid-month' : rp.mask_id === 'split_jul2024_9d' ? 'Two separate gaps' : 'Late-month gap')}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="ms__replay-before">
            <span className="ms__vlabel">{t('Simulated decision with {a} of {n} days visible', { a: activeReplay.before_masked.visible_days_count, n: activeReplay.days_in_month })}</span>
            <p className="gfc-before">
              <strong>{t(LABEL_PLAIN[activeReplay.before_masked.ai_verdict] ?? activeReplay.before_masked.ai_verdict)}</strong>
              <span>
                {t('Adjusted change {change}; a direction is published only beyond ±{gate}.', { change: `${activeReplay.before_masked.ai_effect_vs_baseline >= 0 ? '+' : ''}${activeReplay.before_masked.ai_effect_vs_baseline.toFixed(4)}`, gate: activeReplay.before_masked.ai_gate_threshold.toFixed(4) })}
              </span>
            </p>
          </div>

          <p className="gfc-pick__label" id="gfc-blocks" style={{ margin: 0 }}>
            {t(revealedBlockIdx === null ? 'Choose 3 days to recover:' : 'Try another block to compare:')}
          </p>
          <div className="ms__replay-blocks" role="group" aria-labelledby="gfc-blocks">
            {activeReplay.candidate_blocks.map((blk) => {
              const isWin = blk.block_index === activeReplay.winner_block_index
              const isPicked = revealedBlockIdx === blk.block_index
              const tried = comparedBlocks.includes(blk.block_index)
              const dateRange = blockDateLabel(activeReplay.period_label, blk.days, lang)
              // Benchmark hints stay hidden until the visitor has made a first choice.
              const showHints = revealedBlockIdx !== null
              const out = OUTCOME_BADGE[blk.after_reveal.outcome_vs_before]
              return (
                <button
                  key={blk.block_index}
                  type="button"
                  className={`ms__rblock ${showHints && isWin ? 'is-winner' : ''} ${isPicked ? 'is-picked' : ''}`}
                  aria-pressed={isPicked}
                  onClick={() => {
                    onRevealBlockIdx(blk.block_index)
                    onStepChange(5)
                  }}
                >
                  <div className="ms__rblock-head">
                    <strong>{dateRange}</strong>
                    {showHints && isWin && <span className="ms__tag ms__tag--ok">{t('Best choice here')}</span>}
                  </div>
                  {tried && out && <span className={`ms__tag ${out.cls}`} style={{ alignSelf: 'flex-start' }}>{t(out.text)}</span>}
                  {showHints && (
                    <span className="ms__rblock-meta">
                      {t('Picked by: {names}', { names: blk.selected_by.length ? blk.selected_by.map((s) => t(SELECTOR_SHORT[s] ?? s)).join(t(', ')) : t('no method') })}
                    </span>
                  )}
                  <span className="ms__rblock-cta">
                    {isPicked ? t('Shown below ↓') : `${t('Recover {days}', { days: dateRange })} ${t('→')}`}
                  </span>
                </button>
              )
            })}
          </div>

          {clampedStep === 5 && revealedBlock && (() => {
            const ar = revealedBlock.after_reveal
            const out = OUTCOME_BADGE[ar.outcome_vs_before] ?? { text: ar.outcome_vs_before, cls: '' }
            const dateRange = blockDateLabel(activeReplay.period_label, revealedBlock.days, lang)
            return (
              <div className="ms__replay-after" role="region" aria-label={t('Before and after reveal comparison')}>
                <div className="ms__headrow">
                  <strong>{t('You recovered {days}: now {a} of {n} days are visible', { days: dateRange, a: ar.combined_days_count, n: activeReplay.days_in_month })}</strong>
                  <span className={`ms__tag ${out.cls}`}>{t(out.text)}</span>
                </div>
                <div className="ms__briefcard" style={{ marginTop: 10 }}>
                  <div className="ms__briefcol">
                    <span className="ms__vlabel">{t('Before ({n} days)', { n: activeReplay.before_masked.visible_days_count })}</span>
                    <p style={{ margin: 0, color: 'var(--ivory)' }}>
                      <strong>{t(LABEL_PLAIN[activeReplay.before_masked.ai_verdict])}</strong>
                    </p>
                    <span className="ms__note">
                      {t('Distance from the full-month answer:')} {activeReplay.before_masked.abs_error_vs_aqua.toFixed(4)}
                    </span>
                  </div>
                  <div className="ms__briefcol ms__briefcol--def">
                    <span className="ms__vlabel">{t('After ({n} days)', { n: ar.combined_days_count })}</span>
                    <p style={{ margin: 0, color: 'var(--ivory)' }}>
                      <strong>{t(LABEL_PLAIN[ar.ai_verdict])}</strong>
                    </p>
                    <span className="ms__note">
                      {t('Distance from the full-month answer:')} <strong>{ar.abs_error_vs_aqua.toFixed(4)}</strong>. {t('The full month really was: {label}.', { label: t(LABEL_PLAIN[activeReplay.aqua_reference_direction]) })}
                    </span>
                  </div>
                </div>

                <WhyThisResult
                  summary={t('Revealing {days} added {fire} fire cell-days across {clear} clear cell-days, moving the Residual AI shift from {a} to {b} against the ±{gate} gate.', { days: dateRange, fire: revealedBlock.revealed_viirs_d.toLocaleString('en-US'), clear: revealedBlock.revealed_viirs_o.toLocaleString('en-US'), a: activeReplay.before_masked.ai_effect_vs_baseline.toFixed(4), b: ar.ai_effect_vs_baseline.toFixed(4), gate: ar.ai_gate_threshold.toFixed(4) })}
                  details={replayWhyDetails}
                  note="This simulated 9-day outage replay is separate from the 2019 historical calibration-week diagnostic in Expert mode."
                />
              </div>
            )
          })()}
        </section>
      )}

      </div>
    </div>
  )
}
