// Site checks from the improvement plan (§14): consistency, claim checker, guided journey end screen,
// mobile overflow, 404 page and page heads. Runs against a local server.
// Usage: npm run build && npx vite preview --port 4173   (in another terminal)
//        node scripts/site-checks.mjs [baseUrl]
import { chromium } from 'playwright'
import { checkSimulator } from './simulator-checks.mjs'

const BASE = process.argv[2] ?? 'http://localhost:4173'
const ROUTES = ['/?arrival=0', '/?mode=story&arrival=0', '/story/third-eye', '/briefing', '/mission?view=case', '/mission?view=results&mode=expert',
  '/mission?view=reproduce&mode=expert', '/lab', '/lab?mode=expert', '/pilot', '/methods', '/passport', '/play']
const FORBIDDEN = [/Professor Oz\b/i, /Prof\. Oz\b/i, /remains pending/i, /22\s*\/\s*24/, /Legacy v1/i, /Pending Colab/i,
  /not shown until (it is|they are) approved/i, /38\s*\/\s*38/, /twice as much fire/i, /41 US cities/i, /41 locally calibrated US/i]

let failures = 0
const fail = (msg) => { failures += 1; console.log(`FAIL ${msg}`) }
const pass = (msg) => console.log(`ok   ${msg}`)

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
// Skip first-visit films so checks see the page itself.
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('the-third-eye.arrival.seen', '1')
    localStorage.setItem('the-third-eye.science-briefing.seen', '1')
  } catch { /* ignore */ }
})
const page = await ctx.newPage()
// Exercise first-visit tours separately. Dismiss them when checking controls underneath.
await page.addLocatorHandler(page.locator('.stour__close'), async button => button.click())
const consoleErrors = []
page.on('pageerror', (e) => consoleErrors.push(`${page.url()}: ${e.message}`))

// 1. Consistency: forbidden strings on every route
for (const r of ROUTES) {
  await page.goto(BASE + r, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3500)
  const text = await page.evaluate(() => document.body.innerText)
  const hits = FORBIDDEN.filter((re) => re.test(text))
  if (hits.length) fail(`${r}: forbidden text ${hits.map(String).join(', ')}`)
  else pass(`${r}: no forbidden text`)
}

// Check all local comparisons against the public source, independently of generated facts.
await page.goto(BASE + '/methods', { waitUntil: 'domcontentloaded' })
// The full text is folded: the short version is what a reader sees first.
if (await page.locator('.doc__fold[open]').count()) fail('Methods: a part of the full text is open at first')
await page.getByRole('button', { name: 'Open every part' }).click()
const study = page.locator('#morocco-box')
await study.waitFor({ timeout: 20000 })
const bundle = await (await page.request.get(BASE + '/artifacts/global_cities/global_cities_summary.json')).json()
const morocco = bundle.cities.filter(c => c.country === 'Morocco' && c.status === 'calibrated_local')
const fields = ['raw_mae', 'stage_a_mae', 'seasonal_mae', 'residual_ai_mae']
for (const box of [...morocco, null]) {
  const id = box?.city_id ?? 'mean'
  await study.selectOption(id)
  const expected = fields.map(field => (box ? box.eval_2022_2025[field]
    : morocco.reduce((sum, x) => sum + x.eval_2022_2025[field], 0) / morocco.length).toFixed(6))
  const actual = await page.locator('#morocco li span:last-child').allTextContents()
  if (actual.join() !== expected.join()) fail('Moroccan comparison mismatch for ' + id)
  const best = await page.locator('#morocco li.is-low span:last-child').first().textContent()
  if (best !== [...expected].sort()[0]) fail('Wrong lowest error highlighted for ' + id)
}
if (!/withheld 3 unsupported directions and 4 that agreed/.test(await page.locator('#results .doc__scorecard').innerText())) {
  fail('Unexpected error allowance trade-off')
}

// Selecting a country must not leave the previous city's raw-only evidence on screen.
await page.goto(BASE + '/lab?mode=expert', { waitUntil: 'domcontentloaded' })
const map = page.locator('.gmap').first()
const countryButton = map.getByRole('button', { name: 'Morocco', exact: true })
await countryButton.waitFor()
const citySearch = map.locator('.gmap__search')
await citySearch.fill('New Orleans')
await citySearch.press('Enter')
await map.locator('.gmap__selection .gmap__tag--city').waitFor()
const profileV2 = await map.locator('.gmap__profile .city-audit').first().innerText()
if (!profileV2.includes('37/48') || !profileV2.includes('11/13')) fail('New Orleans V2 coverage and accuracy mismatch')
else pass('New Orleans V2 local calibration and issued direction denominator')
await map.locator('details.city-audit summary').click()
const cityScores = await map.locator('details.city-audit').innerText()
if (!cityScores.includes('556/745') || !cityScores.includes('517/722') || !cityScores.includes('55/90')) fail('Calibrated and raw-only city audit mismatch')
else pass('V2 city results separate calibrated and raw-only cohorts')
await map.locator('details.city-audit summary').click()
await citySearch.fill('Rabat')
await citySearch.press('Enter')
await map.locator('.gmap__selection .gmap__tag--raw').waitFor()
await countryButton.click()
const overview = map.locator('.gmap__overview')
const calibrated = overview.getByRole('group', { name: 'Locally calibrated Moroccan areas' })
await calibrated.waitFor()
if (await map.locator('.gmap__selection,.gmap__citycard,.gmap__evidence').count()
  || await calibrated.locator('button').count() !== 7 || await overview.locator('details button').count() !== 14) {
  fail('Morocco overview must clear old evidence and separate 7 calibrated areas from 14 raw areas')
} else pass('Morocco overview clears stale city status')
await calibrated.getByRole('button', { name: 'Casablanca' }).press('Enter')
await map.locator('.gmap__selection .gmap__tag--city').waitFor()
if (!(await map.locator('.gmap__profile').first().innerText()).includes('Calibrated locally')) fail('Calibration missing on Casablanca profile')
else pass('Casablanca has local calibration with limited evaluation scope')
if (!(await map.locator('.gmap__regime').first().innerText()).includes('2016–2018 LOYO fold spread')) fail('Lab regime fold-spread note missing on Casablanca profile')
else pass('Casablanca shows 2016–2018 LOYO fold-spread regime check')
await countryButton.click()
const rifBtn = overview.getByRole('button', { name: /Northern Morocco Rif & Middle Atlas/ })
await rifBtn.click()
await map.locator('.gmap__citycard--eval').waitFor()
if (!(await map.locator('.gmap__profile').first().innerText()).includes('28/48 paired months')) fail('Northern Morocco Rif & Middle Atlas missing 28/48 evidence profile')
else pass('Northern Morocco Rif & Middle Atlas shows Locally evaluated (28/48)')

// 1b. Counterfactual Simulator & Symmetric Burned-Area Comparison (Expert Results)
await page.goto(BASE + '/mission?view=results&mode=expert#counterfactual-sim', { waitUntil: 'domcontentloaded' })
await page.locator('#counterfactual-sim').waitFor({ timeout: 20000 })
await page.locator('.res-chapternav a[href$="#res-ground"]').click()
await page.locator('.env-check').waitFor()
if (await page.locator('#counterfactual-sim').count()) fail('Game still running outside the orbital chapter')
const envText = await page.locator('.env-check').innerText()
if (!/603,692 acres/.test(envText) || !/4,997,722 ha/.test(envText)) fail('EnvironmentalComparison missing CA or BC burned-area figures')
else pass('EnvironmentalComparison shows CA 603,692 acres and BC 4,997,722 ha')
await page.goBack()
await checkSimulator(page)
pass('Simulator mission state, coverage, whole-block witness, certificates and three-day replay')

// 2. Claim checker always answers
const CLAIMS = [
  ['British Columbia fire activity rose in September 2022.', /supported/i],
  ['BC fires went up in Sept 2022', /supported/i],
  ['BC fire activity rose month over month in September 2022', /does not test another comparison period/i],
  ['BC wildfire counts rose in September 2022', /remove any event count or change magnitude/i],
  ['Fires in California doubled in June 2025', /remove any event count or change magnitude/i],
  ['California fire activity increased in August 2020.', /sealed/i],
  ['Morocco fires rose in 2024', /Morocco/i],
  ['hello', /couldn't read/i],
  ['California fires fell in 2018', /outside the evaluated period/i],
  ['California fire activity rose in 2023', /no month/i],
  ['Colombie-Britannique hausse des feux en septembre 2022', /supported/i],
  ['California fire activity decreased in 07/2024', /not enough evidence/i],
]
// Compare the two month finders without revealing the answer in guided mode.
for (const mode of ['expert', 'guided']) {
  const width = mode === 'guided' ? 320 : 1440
  await page.setViewportSize({ width, height: width === 320 ? 568 : 900 })
  await page.goto(`${BASE}/mission?view=case&mode=${mode}&case=GAUL-3218%3A2025-06`, { waitUntil: 'domcontentloaded' })
  if (mode === 'expert') await page.getByText('months · Test a headline').click()
  const trigger = page.locator('#' + mode + '-month')
  const picker = page.locator('.month-dialog[open]')
  await trigger.click()
  await picker.waitFor()
  if (await picker.evaluate(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)) fail(mode + ' month picker overflow')
  if (await picker.locator('[data-month-id]').count() !== 12 || await picker.locator('[data-month-year]').count() !== 5) fail(mode + ' calendar incomplete')
  await page.keyboard.press('ArrowRight')
  if (await picker.locator('button:focus').textContent() !== 'July') fail(mode + ' month arrow key')
  if (!/VIIRS 28/.test(await picker.locator('.month-dialog__detail').innerText())) fail(mode + ' missing coverage detail')
  await page.keyboard.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  if (!await trigger.evaluate(el => document.activeElement === el)) fail(mode + ' focus lost')
  await trigger.click()
  await picker.waitFor()
  await page.mouse.click(4, 4)
  await picker.waitFor({ state: 'hidden', timeout: 3000 })
  await trigger.click()
  await picker.waitFor()
  await picker.locator('[data-month-region="British Columbia"]').click()
  await picker.locator('[data-month-year="2022"]').click()
  const target = picker.locator('[data-month-id="GAUL-826:2022-09"]')
  await target.focus()
  if (/Raw mismatch/.test(await picker.innerText()) !== (mode === 'expert')) fail(mode + ' raw mismatch visibility')
  await target.click()
  if (!/British Columbia · Sep 2022/.test(await trigger.textContent())) fail(mode + ' wrong month selected')
  else pass(mode + ' month finder')
}
await page.setViewportSize({ width: 1440, height: 900 })

await page.goto(`${BASE}/mission?view=case&check=1`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('#claim-input', { timeout: 20000 })
for (const [claim, expected] of CLAIMS) {
  await page.fill('#claim-input', claim)
  await page.click('.ms__claimform button[type=submit]')
  await page.waitForTimeout(300)
  const msg = (await page.locator('.ms__notice').first().textContent().catch(() => '')) ?? ''
  if (!msg.trim()) fail(`claim "${claim}": no message`)
  else if (!expected.test(msg)) fail(`claim "${claim}": unexpected message "${msg.trim()}"`)
  else pass(`claim "${claim}" → ${msg.trim().slice(0, 70)}…`)
}

// 3. Guided Fire Cases reaches an end screen (California June 2025 has the 3-day replay)
await page.goto(`${BASE}/mission?view=case&mode=guided&case=GAUL-3218%3A2025-06`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('[data-tour="mission-next"]', { timeout: 20000 })
let finished = false
for (let i = 0; i < 12 && !finished; i += 1) {
  const text = await page.evaluate(() => document.body.innerText)
  if (/Case complete/i.test(text)) { finished = true; break }
  await page.click('[data-tour="mission-next"]')
  await page.waitForTimeout(400)
}
if (finished) pass('guided Fire Cases reaches "Case complete"')
else fail('guided Fire Cases never reaches an end screen')

// 4. Default Fire Case is British Columbia, September 2022
await page.goto(`${BASE}/mission?view=case&mode=guided`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
if (/British Columbia/.test(await page.evaluate(() => document.body.innerText)) && /September 2022|Sep 2022/.test(await page.evaluate(() => document.body.innerText))) pass('default case is British Columbia, September 2022')
else fail('default case is not British Columbia, September 2022')

// 5. 404 page
await page.goto(`${BASE}/this-does-not-exist`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1500)
if (/fell through a satellite gap/i.test(await page.evaluate(() => document.body.innerText))) pass('unknown URL shows the 404 page')
else fail('unknown URL does not show the 404 page')

// 6. Blind Pilot: consent gate, empty required fields, full 8-case run, plain case names, send-your-file notice
await page.goto(`${BASE}/pilot`, { waitUntil: 'domcontentloaded' })
await page.selectOption('#pilot-exposure', 'no', { timeout: 20000 })
await page.waitForSelector('#pilot-role', { timeout: 20000 })
const beginBtn = page.locator('button', { hasText: /^Begin/ })
if (await beginBtn.isDisabled()) pass('pilot: Begin is disabled before consent and fields')
else fail('pilot: Begin is enabled before consent')
if ((await page.inputValue('#pilot-years')) === '' && (await page.inputValue('#pilot-role')) === '') pass('pilot: fields start empty')
else fail('pilot: fields are pre-filled')
await page.check('.ms__consent input[type=checkbox]')
await page.selectOption('#pilot-role', { index: 1 })
await page.fill('#pilot-years', '4')
await beginBtn.click()
for (let i = 0; i < 8; i += 1) {
  await page.locator('button', { hasText: 'Insufficient evidence to report a trend' }).click()
  await page.locator('button', { hasText: 'No — do not publish' }).click()
  await page.locator('.ms__pilot-q').nth(2).locator('button').nth(2).click()
  await page.locator('button', { hasText: /Lock decision|Finish & score/ }).click()
  await page.waitForTimeout(150)
}
const skip = page.locator('button', { hasText: 'Skip exercise' })
if (await skip.count()) await skip.click()
await page.waitForTimeout(300)
const done = await page.evaluate(() => document.body.innerText)
if (/Submitted automatically|download the CSV/i.test(done)) pass('pilot: completes 8 cases and shows the send status')
else fail('pilot: did not reach the results screen')
if (/GAUL-\d+:\d{4}-\d{2}/.test(await page.locator('.ms__table').innerText())) fail('pilot: results table shows raw case codes')
else pass('pilot: results table uses plain case names')

// 7. Shareable claim link
await page.goto(`${BASE}/mission?view=case&check=1&claim=${encodeURIComponent('BC fire activity rose in September 2022')}`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3500)
if (/supported/i.test((await page.locator('.ms__notice').first().textContent().catch(() => '')) ?? '')) pass('claim link answers on load')
else fail('claim link does not answer on load')

// 8. Accessibility: axe, WCAG 2.2 A/AA, no serious or critical violations
const { AxeBuilder } = await import('@axe-core/playwright')
const A11Y_ROUTES = ['/?arrival=0', '/story/two-eyes', '/mission?view=case&mode=guided', '/mission?view=case&mode=expert',
  '/mission?view=results&mode=expert', '/lab?mode=guided', '/lab?mode=expert', '/pilot', '/methods']
for (const r of A11Y_ROUTES) {
  await page.goto(BASE + r, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3500)
  // Slow runners may still be opening the loading screen at 3.5 seconds.
  await page.locator('.loader').waitFor({ state: 'hidden', timeout: 30000 })
  await page.waitForTimeout(1000)
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).exclude('.leaflet-container').analyze()
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  if (bad.length) fail(`axe ${r}: ${bad.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`).join('; ')}`)
  else pass(`axe ${r}: no serious or critical violations`)
}

// 9. Mobile: no horizontal overflow at 375 px and 390 px
// On a phone, a too-wide page zooms out and innerWidth grows with it, so compare with the device width itself.
const { devices } = await import('playwright')
const MOBILE_ROUTES = [...ROUTES, '/story/two-eyes', '/mission?view=case&mode=expert']
await Promise.all(['iPhone SE', 'iPhone 13', 'Pixel 7'].map(async (name) => {
  const dev = devices[name]
  const mob = await browser.newContext({ ...dev, defaultBrowserType: undefined })
  await mob.addInitScript(() => { try { localStorage.setItem('the-third-eye.arrival.seen', '1'); localStorage.setItem('the-third-eye.science-briefing.seen', '1') } catch { /* ignore */ } })
  const mp = await mob.newPage()
  await mp.addLocatorHandler(mp.locator('.stour__close'), async button => button.click())
  for (const r of MOBILE_ROUTES) {
    await mp.goto(BASE + r, { waitUntil: 'domcontentloaded' })
    await mp.waitForTimeout(2500)
    if (r === '/mission?view=results&mode=expert') {
      await mp.locator('.res-chapternav a[href$="#res-risk"]').click()
      const svg = mp.locator('.ms__rcsvg')
      await svg.waitFor({ timeout: 20000 })
      const size = await svg.evaluate(el => {
        const label = el.querySelector('text')
        const matrix = label.getScreenCTM()
        return parseFloat(getComputedStyle(label).fontSize) * Math.hypot(matrix.a, matrix.b)
      })
      if (size < 12) fail(name + ': risk chart labels are only ' + size.toFixed(1) + 'px')
    }
    // Also measure the fixed app frame: being position:fixed, it can be too wide without widening the page.
    const { sw, iw } = await mp.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll('.hud, .hud__stage, .doc')].map((e) => Math.round(e.getBoundingClientRect().width))), iw: window.innerWidth }))
    const W = dev.viewport.width
    if (sw > W + 1 || iw > W + 1) fail(`${name} ${r}: page is ${Math.max(sw, iw)}px wide (device ${W}px)`)
    else pass(`${name} ${r}: fits ${W}px`)
  }
  await mob.close()
}))
if (consoleErrors.length) {
  for (const e of consoleErrors) fail(`page error ${e}`)
}
await browser.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
