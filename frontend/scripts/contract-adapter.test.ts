// Contract 1.6.0 adapter tests on [SYNTHETIC DEV FIXTURE] data.
// Run: node --experimental-strip-types --test scripts/contract-adapter.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { cityEvidence, evidenceLevel, regionalEvidence, transferEvidence } from '../src/lab/locationEvidence.ts'
import { CSV_HEADER, analyzeBytes, MAX_BYTES, parseDailyCsv, sampleCsv } from '../src/lab/analystCsv.ts'
import { evidenceReport } from '../src/lab/analystReport.ts'
import {
  ArtifactCache,
  COVERAGE_TEXT,
  EVIDENCE_FORMAT,
  IdentityMismatch,
  areaFromArtifacts,
  cacheKeyOf,
  calendarEntries,
  comparisonViewFromClaimAudit,
  counterexampleView,
  evidenceFromDocument,
  findingVisible,
  footprintStatus,
  inactivePlatforms,
} from '../src/lab/adapter.ts'

const dir = new URL('../test-fixtures/contract-1.6.0/', import.meta.url)
const load = (name: string) => JSON.parse(readFileSync(new URL(name, dir), 'utf8'))
const cal = () => load('sample_calendar.json')
const unverified = () => load('sample_calendar_unverified_footprint.json')
const sealedCal = () => load('sample_calendar_sealed_boundary.json')
const selector = () => load('sample_region_selector.json')
const option = (id: string) => selector().options.find((o: { geometry_id: string }) => o.geometry_id === id)
const PRIMARY = 'geo-synthetic-primary'

test('missing values stay null and are never shown as zero', () => {
  const e = calendarEntries(cal())
  const noFile = e.find((x) => x.period === '2023-09' && x.sensor === 'VIIRS')!
  assert.equal(noFile.value, null)
  assert.equal(noFile.availability, 'missing')
  assert.match(noFile.detail!, /no satellite file/)
  const zeroSupport = e.find((x) => x.period === '2023-08' && x.sensor === 'VIIRS')!
  assert.equal(zeroSupport.value, null)
  assert.match(zeroSupport.detail!, /not a zero-fire result/)
  const validZero = e.find((x) => x.period === '2023-06' && x.sensor === 'VIIRS')!
  assert.equal(validZero.value, 0) // a processed zero stays a real zero
})

test('partial periods carry null labels as plain words and their coverage reason', () => {
  const e = calendarEntries(cal())
  const gap = e.find((x) => x.period === '2023-11' && x.sensor === 'VIIRS')!
  assert.equal(gap.coverage, 'partial')
  assert.equal(gap.unusualLabel, 'No label: incomplete period')
  assert.match(gap.detail!, /25 of 30 days have a file/)
  assert.equal(gap.comparisonEligible, false)
  const clipped = e.find((x) => x.period === '2012-W03' && x.sensor === 'VIIRS')!
  assert.match(clipped.detail!, new RegExp(COVERAGE_TEXT.period_clipped))
  assert.equal(clipped.criticalLabel, 'No label: incomplete period')
})

test('a period before the satellite record is unavailable, not zero', () => {
  const pre = calendarEntries(cal()).find((x) => x.period === '2011-12')!
  assert.equal(pre.value, null)
  assert.match(pre.detail!, /not operating/)
})

test('series stay single-sensor and reserved platforms are listed, not invented', () => {
  const e = calendarEntries(cal())
  assert.ok(e.every((x) => x.sensor === 'MODIS' || x.sensor === 'VIIRS'))
  assert.deepEqual(inactivePlatforms(cal()), ['NOAA-20 VIIRS', 'NOAA-21 VIIRS'])
})

test('no internal schema terms leak into on-screen text', () => {
  const text = JSON.stringify(calendarEntries(unverified()).map((x) => [x.label, x.detail, x.unusualLabel, x.criticalLabel]))
  for (const term of ['coverage_state', 'missing_days_or_tiles', 'sensor_not_operating', 'insufficient_baseline', 'source_not_available', 'period_clipped']) {
    assert.ok(!text.includes(term), term)
  }
})

test('evaluated area with eligible comparison and certified footprint shows a finding', () => {
  const area = areaFromArtifacts(option(PRIMARY), cal(), load('sample_comparison_normal.json'))
  assert.equal(area.access, 'evaluated')
  assert.ok(findingVisible(area))
  assert.deepEqual(area.comparison!.cacheKey, ['synthetic-v1', PRIMARY, 'synthetic-2023', 'stage_a_finite_factors', 'own_support_eligible'])
})

test('uncertified footprint blocks the comparison and the finding alike', () => {
  const c = unverified()
  assert.equal(footprintStatus(c), 'not_certified')
  const area = areaFromArtifacts(option(PRIMARY), c, load('sample_comparison_normal.json'))
  assert.equal(area.access, 'blocked')
  assert.ok(!findingVisible(area))
  assert.match(area.limitation, /not certified/)
})

for (const name of ['sample_comparison_missing_evidence.json', 'sample_comparison_stable_failed_applicability.json', 'sample_comparison_out_of_domain.json']) {
  test(`ineligible conclusion blocks the finding: ${name}`, () => {
    const comp = load(name)
    const area = areaFromArtifacts(option(PRIMARY), cal(), comp)
    assert.equal(area.access, 'blocked')
    assert.ok(!findingVisible(area))
    assert.equal(area.comparison!.statusLabel, comp.reviewed_summary.status_label) // compound label kept
  })
}

test('within-margin opposite-sign keeps its signs and magnitude', () => {
  const area = areaFromArtifacts(option(PRIMARY), cal(), load('sample_comparison_within_margin_opposite_sign.json'))
  assert.deepEqual(area.comparison!.practicalChange.observedSigns, ['increase', 'decrease'])
  assert.equal(area.comparison!.practicalChange.magnitude, 0.3)
})

test('raw-only area is distinct from a blocked comparison and never inherits one', () => {
  const sub = option('geo-synthetic-sub-a')
  const area = areaFromArtifacts(sub)
  assert.equal(area.access, 'raw_only')
  assert.equal(area.rawOnly, true)
  const parent = load('sample_comparison_normal.json')
  assert.throws(() => areaFromArtifacts(sub, undefined, parent), IdentityMismatch)
  assert.throws(() => areaFromArtifacts(sub, undefined, { ...parent, geometry_id: sub.geometry_id }), IdentityMismatch)
})

test('calendar for another area is refused', () => {
  assert.throws(() => areaFromArtifacts(option('geo-synthetic-sub-a'), cal()), IdentityMismatch)
})

test('comparison with a different method, policy or period is refused', () => {
  for (const change of [{ method_id: 'other' }, { policy_id: 'other' }, { period_spec: 'other' }]) {
    assert.throws(() => areaFromArtifacts(option(PRIMARY), cal(), { ...load('sample_comparison_normal.json'), ...change }), IdentityMismatch)
  }
})

test('cache serves only an exact five-field match', () => {
  const cache = new ArtifactCache<string>()
  const key = cacheKeyOf(load('sample_comparison_normal.json'))
  cache.set('comparison', key, 'a')
  assert.equal(cache.get('comparison', key), 'a')
  for (let i = 0; i < 5; i++) {
    const other = [...key] as typeof key
    other[i] = 'other'
    assert.equal(cache.get('comparison', other), undefined)
  }
  assert.equal(cache.get('calendar', key), undefined)
  assert.throws(() => cache.set('comparison', key, 'b'), IdentityMismatch)
})

test('wrong or missing contract version is refused', () => {
  assert.throws(() => calendarEntries({ ...cal(), contract_version: '1.4.0' }), IdentityMismatch)
  const { contract_version: _v, ...versionless } = cal()
  assert.throws(() => calendarEntries(versionless), IdentityMismatch)
  const old = { ...load('sample_comparison_normal.json'), contract_version: '1.1.0' }
  assert.throws(() => areaFromArtifacts(option(PRIMARY), cal(), old), IdentityMismatch)
})

// --- Contract 1.6.0 sealed_window tests ---

test('the declared sealed window is shown as sealed, never as missing, zero or no file', () => {
  const c = sealedCal()
  assert.deepEqual([c.sealed_window.start, c.sealed_window.end], ['2020-01-01', '2021-12-31'])
  const weeks = calendarEntries(c).filter((x) => x.sensor === 'MODIS' && x.resolution === 'week')
  const sealed = weeks.filter((x) => x.availability === 'sealed')
  assert.equal(sealed.length, 1)
  const s = sealed[0]
  assert.equal(s.sealedPeriod, true)
  assert.equal(s.value, null) // no value is shown for the sealed window
  assert.equal(s.label, '2020-01-01 to 2021-12-31')
  assert.match(s.detail!, /not missing data/)
  assert.doesNotMatch(s.detail!, /no satellite file|zero-fire|Unavailable:/)
  // Placed between the last week before the window and the first week after it starts.
  const order = weeks.map((x) => x.period)
  assert.deepEqual(order.slice(order.indexOf('2020-W01'), order.indexOf('2020-W01') + 3), ['2020-W01', s.period, '2021-W52'])
  // Straddling weeks keep their own values and say part of them is held back.
  for (const p of ['2020-W01', '2021-W52']) {
    const w = weeks.find((x) => x.period === p)!
    assert.equal(w.availability, 'available')
    assert.equal(w.sealedPeriod, undefined)
    assert.match(w.detail!, new RegExp(COVERAGE_TEXT.partition_boundary))
  }
  // Nothing in this artifact is rendered as missing because of the window.
  assert.ok(weeks.every((x) => x.availability !== 'missing'))
})

test('every series that spans the window gets its own sealed row; others get none', () => {
  const e = calendarEntries(sealedCal())
  const rows = e.filter((x) => x.availability === 'sealed').map((x) => `${x.sensor}/${x.resolution}`).sort()
  // MODIS weekly (2015-2022), MODIS monthly (2002-2023), VIIRS monthly (2011-2023) span the window.
  assert.deepEqual(rows, ['MODIS/month', 'MODIS/week', 'VIIRS/month'])
  const proposed = sealedCal()
  proposed.sealed_window = { start: '2020-01-01', end: '2021-12-31', registration_status: 'proposed_unregistered', registration_ref: null, decision_date: null }
  const p = calendarEntries(proposed).find((x) => x.availability === 'sealed')!
  assert.match(p.detail!, /proposed and not yet registered/)
})

test('a record wholly inside the sealed window is refused, so its value never reaches the screen', () => {
  const c = sealedCal()
  const series = c.weekly_series[0]
  series.records.push({ ...series.records[0], year: 2020, week_number: 30, start_date: '2020-07-20', end_date: '2020-07-26' })
  assert.throws(() => calendarEntries(c), IdentityMismatch)
})

test('calendar with no sealed_window produces no sealed entries', () => {
  const e = calendarEntries(cal())
  assert.ok(e.every((x) => !x.sealedPeriod && x.availability !== 'sealed'), 'no sealed entries when sealed_window is null')
})

// --- Contract 1.6.0 counterexample_interpretations tests ---


test('claim audit record counterexample_interpretations are passed through verbatim', () => {
  const record = load('sample_claim_audit_record.json')
  assert.ok(Array.isArray(record.counterexample_interpretations))
  assert.ok(record.counterexample_interpretations.length > 0)
  const view = comparisonViewFromClaimAudit(record)
  assert.ok(Array.isArray(view.counterexampleInterpretations))
  assert.equal(view.counterexampleInterpretations!.length, record.counterexample_interpretations.length)
  // Values are identical objects, not recomputed
  const ex = view.counterexampleInterpretations![0]
  assert.equal(ex['counterexample_id'], 'geo_composition_shift_section_4b')
  // 8.2 / 2.8 composition shift (plan Section 4B mandatory fixture)
  const p1 = ex['period_1'] as Record<string, unknown>
  const p2 = ex['period_2'] as Record<string, unknown>
  assert.equal(p1['regional_index_R'], 8.2)
  assert.equal(p2['regional_index_R'], 2.8)
  // Fixed-weight standardization: both periods give R_std = 5.5
  const std = ex['fixed_weight_standardization'] as Record<string, unknown>
  assert.equal(std['R_std_period_1'], 5.5)
  assert.equal(std['R_std_period_2'], 5.5)
  assert.equal(std['standardized_change_percent'], 0.0)
})

test('comparisonViewFromClaimAudit refuses wrong contract version', () => {
  const record = load('sample_claim_audit_record.json')
  assert.throws(() => comparisonViewFromClaimAudit({ ...record, contract_version: '1.5.0' }), IdentityMismatch)
})


test('claim-audit counterexample normalises to 8.2/2.8 observed and 5.5/5.5 fixed-weight', () => {
  const [item] = load('sample_claim_audit_record.json').counterexample_interpretations
  const v = counterexampleView(item)!
  assert.equal(v.kind, 'synthetic')
  assert.deepEqual(v.observed, { first: 8.2, second: 2.8, changePercent: -65.85 })
  assert.deepEqual(v.standardized, { first: 5.5, second: 5.5, changePercent: 0, weights: 'A 0.5, B 0.5' })
  assert.deepEqual(v.blockRates, [{ id: 'A', rate: 10 }, { id: 'B', rate: 1 }])
  assert.ok(!v.text!.startsWith('[SYNTHETIC DEV FIXTURE]'))
})

test('a counterexample with missing numbers stays unavailable, never zero', () => {
  const [item] = load('sample_claim_audit_record.json').counterexample_interpretations
  const v = counterexampleView({ ...item, period_2: { observation_shares: {} }, fixed_weight_standardization: undefined })!
  assert.equal(v.observed, undefined)
  assert.equal(v.standardized, undefined)
})

// --- Static bundle from artifact_pipeline/ (public/artifacts) ---

const artifacts = new URL('../public/artifacts/', import.meta.url)
const pipelineBundle = new URL('../../artifact_pipeline/build/bundle/', import.meta.url)
const bundleIndex = () => JSON.parse(readFileSync(new URL('bundle_index.json', artifacts), 'utf8'))

test('public/artifacts is a byte-for-byte copy of the latest artifact_pipeline bundle', { skip: !existsSync(new URL('bundle_index.json', pipelineBundle)) && 'artifact_pipeline bundle not in this checkout' }, () => {
  const index = bundleIndex()
  const files = ['bundle_index.json', ...index.evidence_entries.flatMap((e: { path: string; gzip_path: string }) => [e.path, e.gzip_path]), ...index.entries.map((e: { path: string }) => e.path)]
  for (const f of files) assert.ok(readFileSync(new URL(f, artifacts)).equals(readFileSync(new URL(f, pipelineBundle))), `stale copy: ${f}`)
})

test('bundle evidence matches its sha256 and contract 1.6.0', () => {
  const index = bundleIndex()
  assert.equal(index.bundle_format, 'tte-static-bundle-v1')
  assert.equal(index.contract_version, '1.6.0')
  assert.ok(index.evidence_entries.length > 0)
  for (const e of index.evidence_entries) {
    assert.equal(createHash('sha256').update(readFileSync(new URL(e.path, artifacts))).digest('hex'), e.sha256)
  }
})

test('bundle evidence shows the Section 4B illustration and withholds unreleased real-data checks', () => {
  const entry = bundleIndex().evidence_entries.find((e: { evidence_format: string }) => e.evidence_format === EVIDENCE_FORMAT)
  const doc = JSON.parse(readFileSync(new URL(entry.path, artifacts), 'utf8'))
  const view = evidenceFromDocument(doc)
  assert.equal(view.released, false) // document says not_released
  assert.equal(view.inference, 'Not established')
  const fixture = view.counterexamples.find((x) => x.id === 'geo_composition_shift_section_4b')!
  assert.equal(fixture.kind, 'illustration')
  assert.deepEqual([fixture.observed!.first, fixture.observed!.second], [8.2, 2.8])
  assert.deepEqual([fixture.standardized!.first, fixture.standardized!.second], [5.5, 5.5])
  assert.equal(fixture.standardized!.changePercent, 0)
  // Real-data items are counted but never rendered before approval.
  const real = doc.counterexample_interpretations.filter((x: { data_kind: string }) => x.data_kind.startsWith('real_data'))
  assert.equal(view.withheldCount, real.length)
  assert.equal(view.counterexamples.length, doc.counterexample_interpretations.length - real.length)
  assert.ok(!JSON.stringify(view.counterexamples).includes('British Columbia'))
})

test('evidence with another format or contract version is refused', () => {
  const entry = bundleIndex().evidence_entries[0]
  const doc = JSON.parse(readFileSync(new URL(entry.path, artifacts), 'utf8'))
  assert.throws(() => evidenceFromDocument({ ...doc, evidence_format: 'other' }), IdentityMismatch)
  assert.throws(() => evidenceFromDocument({ ...doc, contract_version_installed: '1.5.0' }), IdentityMismatch)
})


// Real published cases exercise the same claim and coverage logic as the jury views.
import { coverageSummary, dateReplay, evaluateBriefingClaim } from '../src/mission/benchmarkLoader.ts'

const published = JSON.parse(readFileSync(new URL('../public/artifacts/ieee_benchmark/sensor_switch_benchmark.json', import.meta.url), 'utf8'))

test('CSV uses summed counts and distinguishes missing calendar months from zero rates', () => {
  const data = parseDailyCsv([
    '\uFEFF' + CSV_HEADER,
    '2016-03-02,"Valley, ""A""",VNP14A1.002,cell-days,0,0,9,10',
    '2016-01-01,"Valley, ""A""",MYD14A1.061,cell-days,1,2,10,10',
    '2016-01-02,"Valley, ""A""",MYD14A1.061,cell-days,0,8,10,10',
    '2016-01-01,"Valley, ""A""",VNP14A1.002,cell-days,0,4,10,10',
  ].join('\r\n'))
  assert.equal(data.region, 'Valley, "A"')
  assert.equal(data.months.length, 3)
  assert.equal(data.months[0].totals[0].rate, 100)
  assert.equal(data.months[0].totals[1].rate, 0)
  assert.equal(data.months[1].totals[0].missing.length, 29)
  assert.equal(data.months[1].totals[1].rate, null)
  assert.equal(data.months[2].totals[1].rate, null)
  assert.deepEqual(data.months[2].totals[1].partial, ['02'])
  assert.deepEqual(data.months[2].totals[1].noSupport, ['02'])
  assert(data.months.every(m => !m.eligible))
})

test('CSV rejects invalid dates, counts, schema, products, inconsistent footprints and malformed quoting', async () => {
  const valid = '2019-01-01,Site,MYD14A1.061,cell-days,1,4,8,10'
  for (const bad of [
    '2019-02-29', '2019-01-00', '2009-01-01', '2027-02-01', '19-01-03',
  ]) assert.throws(() => parseDailyCsv(CSV_HEADER + '\n' + valid.replace('2019-01-01', bad)), /Line 2/)
  for (const counts of ['1,0,1,1','0,2,1,2','0,1,2,1','0,0,0,0','-1,4,8,10','1.1,4,8,10',',4,8,10','0,0,0,9999999999'])
    assert.throws(() => parseDailyCsv(CSV_HEADER + '\n' + valid.replace('1,4,8,10', counts)), /Line 2/)
  for (const bad of [valid.replace('MYD14A1.061','FIRMS'), valid.replace('cell-days','percent'),
    valid.replace('Site','"Area"oops'),valid.replace('Site','"Area'),valid.replace('Site','Si"te'),
    valid + ',',valid.replace('Site','')]) assert.throws(() => parseDailyCsv(CSV_HEADER + '\n' + bad), /Line 2/)
  for (const bad of [valid, valid.replace('Site','Other'),valid.replace(',10',',20')])
    assert.throws(() => parseDailyCsv([CSV_HEADER, valid, bad].join('\n')), /Line 3/)
  assert.throws(() => parseDailyCsv(CSV_HEADER.replace('date','day') + '\n' + valid), /Line 1/)
  assert.throws(() => parseDailyCsv(CSV_HEADER), /Add daily/)
  await assert.rejects(analyzeBytes(new ArrayBuffer(MAX_BYTES + 1)), /2 MB/)
  await assert.rejects(analyzeBytes(new Uint8Array([255]).buffer), /UTF-8/)
})

test('report preserves raw file fingerprint, synthetic sample scope, and escapes untrusted labels', async () => {
  const sample = sampleCsv()
  const data = await analyzeBytes(new TextEncoder().encode(sample).buffer)
  assert.equal(data.sha256, createHash('sha256').update(sample).digest('hex'))
  assert.deepEqual(data.months.map(m => m.eligible), [true, false])
  assert.deepEqual(data.months[1].totals[1].missing, ['06'])
  assert.deepEqual(data.months[1].totals[0].partial, ['11'])
  assert.match(evidenceReport(data), /Synthetic demonstration/)
  const label = 'California <script>alert(1)</script>'
  const report = evidenceReport(await analyzeBytes(new TextEncoder().encode(sample.replaceAll('Synthetic valley',label)).buffer))
  assert.match(report, /&lt;script&gt;/)
  assert.doesNotMatch(report, /<script/i)
  assert.match(report, /No model applied/)
  assert.match(report, /provenance unverified/)
  assert.match(report, /default-src 'none'/)
})

test('map labels reflect published evidence scope, independent of the winning estimator', () => {
  const cities = JSON.parse(readFileSync(new URL('../public/artifacts/global_cities/global_cities_summary.json', import.meta.url), 'utf8')).cities
  const profiles = cities.map(cityEvidence)
  assert.equal(profiles.filter(p => p?.kind === 'city').length, 41)
  assert.equal(profiles.filter(p => p?.kind === 'raw').length, 21)
  const morocco = cities.filter(c => c.country === 'Morocco').map(cityEvidence)
  assert.deepEqual(morocco.filter(p => p?.calibration === 'Calibrated locally').map(p => p.id).sort(),
    ['MA-CASABLANCA', 'MA-FES', 'MA-KENITRA', 'MA-LARACHE', 'MA-MEKNES', 'MA-TANGIER', 'MA-TETOUAN'])
  assert.equal(morocco.filter(p => p?.calibration === 'Raw observations only').length, 14)
  for (const [i, p] of profiles.entries()) {
    assert.equal(p.eligible, cities[i].eval_2022_2025.n_paired_eligible)
    assert.equal(p.byYear.reduce((a, b) => a + b, 0), p.eligible)
  }
  assert.match(profiles[0].detail, /3 of 33 paired/)
  const pilot = JSON.parse(readFileSync(new URL('../public/artifacts/ieee_benchmark/regional_transfer_top_end.json', import.meta.url), 'utf8'))
  assert.equal(transferEvidence(pilot)?.kind, 'insuff')
  assert.equal(transferEvidence(pilot)?.eligible, 22)
  assert.equal(transferEvidence({ ...pilot, status: 'eligible_for_evaluation' }), null)
  const moroccoRif = JSON.parse(readFileSync(new URL('../public/artifacts/ieee_benchmark/regional_transfer_morocco_rif.json', import.meta.url), 'utf8'))
  assert.equal(transferEvidence(moroccoRif)?.kind, 'eval')
  assert.equal(transferEvidence(moroccoRif)?.eligible, 28)
  assert.match(transferEvidence(moroccoRif)?.detail ?? '', /3 correct directions with 0 wrong/)
  assert.equal(regionalEvidence(published, 'GAUL-3218')?.eligible, 37)
  assert.equal(regionalEvidence(published, 'GAUL-826')?.eligible, 35)
  assert.equal(regionalEvidence(published, 'unknown'), null)
  assert.deepEqual(['GAUL-3218', 'GAUL-826', 'MA-RIF-MIDDLE-ATLAS-V1'].map((id) => evidenceLevel(id, true)), ['A', 'A', 'B'])
  assert.equal(evidenceLevel(pilot.region.id, transferEvidence(pilot)?.kind === 'eval'), 'C')
  const city = cities[0]
  assert.equal(cityEvidence({ ...city, calibration: null }), null)
  city.monthly_2022_2025[0].ym = city.monthly_2022_2025[1].ym
  assert.equal(cityEvidence(city), null)
})

test('ambiguous, negated and out-of-scope claims receive no verdict', () => {
  for (const claim of [
    'BC fires did not increase in September 2022',
    'BC fires rose and fell in September 2022',
    'BC fires in September 2022',
    'BC burned area increased in September 2022',
    'BC wildfire severity increased in September 2022',
    'BC and California fires rose in September 2022',
    'BC fires rose in September and October 2022',
    'BC fires rose in September 2022 and 2023',
    'BC unemployment rose in September 2022',
  ]) assert.equal(evaluateBriefingClaim(claim, published).verdictOnClaim, undefined, claim)
  assert.equal(evaluateBriefingClaim('BC fires rose in September 2022', published).verdictOnClaim, 'supported')
  assert.equal(evaluateBriefingClaim('BC fires did not increase in 2021', published).status, 'sealed_refused')
})

test('claim checker rejects an alternate baseline, quantity or subregion', () => {
  for (const claim of [
    'BC fire activity rose month over month in September 2022',
    'BC fire activity rose compared to last month in September 2022',
    'BC wildfire counts rose in September 2022',
    'BC number of wildfire incidents rose in September 2022',
    'BC fires doubled in September 2022',
    'BC fires rose by 50% in September 2022',
    'Northern California fire activity rose in June 2025',
    'Colombie-Britannique hausse de 20 % des feux en septembre 2022',
    'Colombie-Britannique hausse des feux par rapport au mois precedent en septembre 2022',
    'Colombie-Britannique hausse du nombre de feux en septembre 2022',
    'Colombie-Britannique hausse d’un mois à l’autre des feux en septembre 2022',
  ]) {
    const result = evaluateBriefingClaim(claim, published)
    assert.equal(result.status, 'out_of_scope', claim)
    assert.equal(result.verdictOnClaim, undefined, claim)
  }
  for (const claim of [
    'BC satellite fire detection rates rose in September 2022',
    'Colombie-Britannique hausse des feux en septembre 2022',
  ]) assert.equal(evaluateBriefingClaim(claim, published).verdictOnClaim, 'supported', claim)
})

test('claim checker separates explicit Aqua comparisons from alternate periods', () => {
  const target = 'BC fire detection rates rose in September 2022'
  for (const comparison of [
    'relative to the 2016–2018 Aqua baseline',
    'relative to the 2016–2018 Aqua September baseline',
    'compared with the same calendar month in the 2016-2018 Aqua baseline',
    'vs. the Aqua baseline for 2016–2018',
  ]) {
    const result = evaluateBriefingClaim(target + ' ' + comparison, published)
    assert.equal(result.verdictOnClaim, 'supported', comparison)
    assert.equal(result.matchedCase?.case_id, 'GAUL-826:2022-09')
  }
  for (const comparison of ['month‑over‑month', 'MoM', 'from a month earlier', 'since the month before', 'year-on-year', 'vs the 2016–2018 Aqua August baseline']) {
    const result = evaluateBriefingClaim(target + ' ' + comparison, published)
    assert.equal(result.status, 'out_of_scope', comparison)
    assert.equal(result.matchedCase, undefined)
    assert.equal(result.verdictOnClaim, undefined)
    assert.match(result.message, /same calendar month in the 2016–2018 Aqua baseline/)
  }
  for (const comparison of ['vs. the 2015–2018 Aqua baseline', 'vs. the 2016–2018 VIIRS baseline', 'vs. the 2016–2018 Aqua baseline and last month']) {
    assert.equal(evaluateBriefingClaim(target + ' ' + comparison, published).verdictOnClaim, undefined)
  }
})

test('claim checker distinguishes fire activity from incidents or raw counts', () => {
  for (const statement of [
    'recorded more wildfires', 'reported fewer fires', 'saw an increase in wildfire incidents',
    'wildfire-counts rose', 'fire detection totals rose', 'the number of detected fires rose',
    'a enregistré plus de feux', 'wildfire ignitions rose', 'wildfires rose to 120', 'reported a rise to 30 fires',
    'wildfires rose from 10 to 20',
  ]) {
    const result = evaluateBriefingClaim('BC ' + statement + ' in September 2022', published)
    assert.equal(result.status, 'out_of_scope', statement)
    assert.equal(result.verdictOnClaim, undefined)
    assert.equal(result.matchedCase, undefined)
  }
  assert.equal(evaluateBriefingClaim('BC saw more fire activity in September 2022', published).verdictOnClaim, 'supported')
  assert.equal(evaluateBriefingClaim('BC had 20 wildfires in September 2022, up sharply', published).status, 'out_of_scope')
  assert.equal(evaluateBriefingClaim('BC September 2022 fire activity rose', published).verdictOnClaim, 'supported')
  assert.equal(evaluateBriefingClaim('BC 2022-09 fire activity rose', published).verdictOnClaim, 'supported')
  assert.equal(evaluateBriefingClaim('BC fire detection rates fell in September 2022', published).verdictOnClaim, 'contradicted')
  assert.equal(evaluateBriefingClaim('BC wildfire counts rose in September 2021', published).status, 'sealed_refused')
})

test('incomplete footprints, missing Aqua days and negative shifts have distinct explanations', () => {
  const get = (id: string) => published.cases.find((c: {case_id: string}) => c.case_id === id)
  assert.match(coverageSummary(get('GAUL-826:2025-05')), /31\/31 days.*not processed/)
  assert.match(dateReplay(get('GAUL-3218:2022-04')), /VIIRS sample/)
  assert.match(dateReplay(get('GAUL-826:2024-07')), /offsets/)
  assert.match(dateReplay(get('GAUL-3218:2024-07')), /59[.]3%/)
})

test('V2 direction counts are cohort-specific and a V1 history never pretends to match V2', async () => {
  const { pairCityAudit, cityStatus } = await import('../src/lab/globalCitiesLoader.ts')
  const root = new URL('../public/artifacts/global_cities/', import.meta.url)
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, root), 'utf8'))
  const history = read('global_cities_summary.json')
  const audit = read('city_direction_audit_open_v2.json')
  const combined = pairCityAudit({ ...history, monthlyVersion: 1 }, audit)!
  const city = combined.cities.find(c => c.city_id === 'US-NEWORLEANS')!
  assert.equal(city.status, 'raw_only')
  assert.equal(cityStatus(city), 'calibrated_local')
  assert.equal(cityEvidence(city)?.eligible, 37)
  assert.equal(combined.cities.filter(c => cityStatus(c) === 'calibrated_local').length, 42)
  const s = combined.auditSummary!
  assert.deepEqual([s.direction.raw_handover.n, s.direction.raw_handover.issued, s.direction.raw_handover.correct_issued], [1571, 745, 556])
  assert.deepEqual([s.direction.residual_ai?.n, s.direction.residual_ai?.issued, s.direction.residual_ai?.correct_issued], [1571, 722, 517])
  const raw = s.raw_only_direction.raw_handover
  assert.deepEqual([raw.n, raw.issued, raw.correct_issued], [727, 90, 55])
  assert.equal(pairCityAudit({ ...history, monthlyVersion: 2 }, audit), null)
  assert.equal(pairCityAudit(history, { ...audit, cities: audit.cities.slice(1) }), null)
  if (existsSync(new URL('global_cities_summary_v2.json', root))) {
    const current = read('global_cities_summary_v2.json')
    assert.ok(pairCityAudit({ ...current, monthlyVersion: 2 }, audit))
  }
})

test('V2 monthly summary, manifest_v2, and city_direction_audit_open_v2 pair cleanly', async () => {
  const { pairCityAudit, cityStatus } = await import('../src/lab/globalCitiesLoader.ts')
  const root = new URL('../public/artifacts/global_cities/', import.meta.url)
  const v2Bytes = readFileSync(new URL('global_cities_summary_v2.json', root))
  const manifestV2 = JSON.parse(readFileSync(new URL('manifest_v2.json', root), 'utf8'))
  const auditText = readFileSync(new URL('city_direction_audit_open_v2.json', root), 'utf8').replaceAll('\r\n', '\n')
  const audit = JSON.parse(auditText)

  assert.equal(manifestV2.artifact, 'global_cities_summary_v2.json')
  assert.equal(createHash('sha256').update(v2Bytes).digest('hex'), manifestV2.sha256.toLowerCase())
  assert.equal(createHash('sha256').update(auditText, 'utf8').digest('hex'), manifestV2.audit_sha256.toLowerCase())

  const v2 = JSON.parse(v2Bytes.toString('utf8'))
  const paired = pairCityAudit({ ...v2, monthlyVersion: 2 }, audit)
  assert.ok(paired)
  assert.equal(paired.cities.filter((c) => cityStatus(c) === 'calibrated_local').length, 42)
  assert.equal(paired.cities.filter((c) => cityStatus(c) === 'raw_only').length, 20)
  assert.equal(paired.auditSummary?.n_calibrated, 42)
  assert.equal(paired.auditSummary?.n_raw_only, 20)

  const newOrleans = paired.cities.find((c) => c.city_id === 'US-NEWORLEANS')!
  assert.equal(newOrleans.status, 'calibrated_local')
  assert.equal(cityStatus(newOrleans), 'calibrated_local')
  assert.equal(newOrleans.eval_2022_2025.n_paired_eligible, 37)

  const noEvidence = cityEvidence(newOrleans)
  assert.ok(noEvidence)
  assert.equal(noEvidence.eligible, 37)
  assert.equal(noEvidence.calibration, 'Calibrated locally')
  assert.match(noEvidence.regimeNote ?? '', /V2 monthly archive/)

  for (const city of paired.cities) {
    const ev = cityEvidence(city)
    assert.ok(ev, `missing cityEvidence for ${city.city_id}`)
    if (cityStatus(city) === 'calibrated_local') {
      assert.match(ev.regimeNote ?? '', /V2 monthly archive/)
    }
  }
})

test('numbers never depend on the visitor computer language', () => {
  const src = new URL('../src/', import.meta.url)
  const offenders = readdirSync(src, { recursive: true })
    .map(String)
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => /\.toLocale(?:Date|Time)?String\(\s*(?:\)|undefined)/.test(readFileSync(new URL(name.replaceAll('\\', '/'), src), 'utf8')))
  assert.deepEqual(offenders, [])
})
