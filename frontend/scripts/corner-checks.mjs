// Trend Passport and Phantom Fire: verdicts, languages, the five episodes, the daily headline, the duel,
// class mode, tours, accessibility and phone width.
// Usage: npm run build && npx vite preview --port 4173   (in another terminal)
//        node scripts/corner-checks.mjs [baseUrl]
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { chromium, devices } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'

const base = process.argv[2] ?? 'http://localhost:4173'
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
const errors = []
let failures = 0
const opened = new AsyncLocalStorage()

async function open(options = {}, seen = true) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', ...options })
  opened.getStore()?.push(ctx)
  await ctx.addInitScript((s) => {
    localStorage.setItem('the-third-eye.arrival.seen', '1')
    localStorage.setItem('the-third-eye.science-briefing.seen', '1')
    if (s) localStorage.setItem('the-third-eye-tour-seen-passport-v1', '1')
  }, seen)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`))
  return page
}
// Each check closes its pages: sixty left open together can freeze the browser. A stuck check fails after 90 s.
async function check(name, run) {
  const mine = []
  let timer
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer after 90 s')), 90000) })
  try { await Promise.race([opened.run(mine, run), late]); console.log('ok  ', name) } catch (e) { failures += 1; console.log('FAIL', name, '\n    ', String(e.message).split('\n').slice(0, 6).join('\n     ')) }
  clearTimeout(timer)
  await Promise.all(mine.map((ctx) => ctx.close().catch(() => {})))
}
const go = (page, path) => page.goto(base + path, { waitUntil: 'domcontentloaded' })
const claim = (text, lang = 'en') => `/passport?claim=${encodeURIComponent(text)}&lang=${lang}`

const checks = [
  ['passport: a supported and a contradicted headline', async () => {
    const page = await open()
    await go(page, claim('British Columbia fire activity rose in September 2022'))
    await page.locator('.pp__card--supported').waitFor()
    await page.locator('.pp__pickers select').last().selectOption({ label: 'Fires fell' })
    await page.locator('.pp__card--contradicted').waitFor()
    assert.match(page.url(), /say=decrease/)
    // The link must reopen the same passport.
    const id = await page.locator('.pp__id').innerText()
    await page.reload()
    await page.locator('.pp__card--contradicted').waitFor()
    assert.equal(await page.locator('.pp__id').innerText(), id)
  }],
  ['passport: the text for an article is copied in the page language', async () => {
    const page = await open()
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await go(page, claim('British Columbia fire activity rose in September 2022', 'fr'))
    await page.getByRole('button', { name: 'Copier le texte pour un article' }).click()
    await page.locator('.pp__article').waitFor()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(text, /Verdict : Confirmé/)
    assert.match(text, /TTE-826-202209-UP/)
    assert.match(text, /\/passport\?case=/)
    // Another verdict must not leave the old text on the page.
    await page.locator('.pp__pickers select').last().selectOption('decrease')
    await page.locator('.pp__card--contradicted').waitFor()
    assert.equal(await page.locator('.pp__article').count(), 0)
  }],
  ['passport: a sealed year gets no verdict', async () => {
    const page = await open()
    await go(page, claim('California fires rose in August 2020'))
    await page.locator('.pp__notice').waitFor()
    assert.equal(await page.locator('.pp__card').count(), 0)
  }],
  ['passport: an Arabic headline is read, and a refusal is explained in Arabic', async () => {
    const page = await open()
    await go(page, claim('ارتفاع نشاط الحرائق في كولومبيا البريطانية في سبتمبر 2022', 'ar'))
    await page.locator('.pp__card--supported').waitFor()
    await page.locator('#pp-claim').fill('تضاعف الحرائق في كاليفورنيا في يوليو 2024')
    await page.locator('.pp__ask button[type=submit]').click()
    assert.match(await page.locator('.pp__notice').innerText(), /كمية/)
    assert.equal(await page.locator('.pp__card').count(), 0)
  }],
  ['passport: a headline without a date asks for the year, then the month', async () => {
    const page = await open()
    await go(page, claim('California fire activity fell'))
    await page.locator('.pp__missing button', { hasText: '2024' }).click()
    assert.equal(await page.locator('.pp__missing button').count(), 12)
    const july = page.locator('.pp__missing button', { hasText: 'July' })
    assert.match(await july.innerText(), /Impossible to say/)
    const axe = await new AxeBuilder({ page }).include('.pp__ask').analyze()
    assert.deepEqual(axe.violations.map((v) => v.id), [])
    await july.click()
    await page.locator('.pp__card--cannot_say').waitFor()
    assert.match(await page.locator('.pp__claim').innerText(), /fell in California in July 2024/)
  }],
  ['passport: the 3D library is not downloaded', async () => {
    const page = await open()
    const files = []
    page.on('request', (r) => files.push(r.url()))
    await go(page, '/passport')
    await page.locator('.pp__card').waitFor()
    assert.deepEqual(files.filter((f) => /\/three-/.test(f)), [])
  }],
  ['passport: another place is not evaluated', async () => {
    const page = await open()
    await go(page, '/passport')
    const area = { type: 'Polygon', coordinates: [[[-5.5, 35], [-5, 35], [-5, 35.5], [-5.5, 35.5], [-5.5, 35]]] }
    await page.locator('input[type=file]').setInputFiles({ name: 'area.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify(area)) })
    await page.locator('.pp__unevaluated').waitFor()
    assert.match(await page.locator('.pp__unevaluated').innerText(), /Not evaluated here/i)
  }],
  ['passport: the tour opens once, on the first visit only', async () => {
    const page = await open({}, false)
    await go(page, claim('British Columbia fire activity rose in September 2022'))
    await page.locator('.stour__card').waitFor()
    await page.keyboard.press('Escape')
    await page.reload()
    await page.locator('.pp__card').waitFor()
    await page.waitForTimeout(800)
    assert.equal(await page.locator('.stour__card').count(), 0)
  }],
  ['play: five episodes, the name reveal and the certificate', async () => {
    const page = await open()
    await go(page, '/play')
    for (let step = 0; step < 5; step++) {
      const choices = page.locator('.pl__choices button')
      await choices.first().waitFor()
      for (let i = 0; i < await choices.count(); i++) {
        await choices.nth(i).click()
        if (await page.locator('.pl__choices button.is-right').count()) break
      }
      assert.equal(await page.locator('.pl__choices button.is-right').count(), 1, `episode ${step + 1} has no right answer`)
      await page.locator('.pl__reply p').waitFor()
      await page.locator('.pl__panel > .pp__go').click()
    }
    assert.equal(await page.locator('.pl__name').innerText(), 'OREZ')
    await page.locator('.pl__panel .pp__go').first().click()
    assert.equal(await page.locator('.pl__name').innerText(), 'ZERO')
    await page.fill('#pl-name', 'Test')
    assert.match(await page.locator('.pl__cert').innerText(), /Test/)
  }],
  ['play: the daily headline is scored once a day', async () => {
    const page = await open()
    await go(page, '/play?mode=daily')
    await page.locator('.pl__choices button').first().click()
    await page.locator('.pl__panel > .pp__go').click()
    await page.locator('.pl__outcome').waitFor()
    await page.reload()
    await page.locator('.pl__outcome').waitFor()
    await page.locator('.pl__golink').click()
    await page.locator('.pp__card').waitFor()
  }],
  ['play: a duel of six months against the AI', async () => {
    const page = await open()
    await go(page, '/play?mode=duel')
    for (let i = 0; i < 6; i++) await page.locator('.pl__choices button').first().click()
    await page.locator('#pl-result').waitFor()
    assert.ok(await page.locator('.doc__tablewrap').count() === 2)
  }],
  ['play: a class code gives everyone the same months', async () => {
    const seen = []
    for (let i = 0; i < 2; i++) {
      const page = await open()
      await go(page, '/play?mode=class&code=ATLAS7')
      seen.push(await page.locator('#pl-round').innerText())
    }
    assert.equal(seen[0], seen[1])
  }],
  ['lab: each place shows its evidence level', async () => {
    const page = await open()
    await go(page, '/lab?mode=expert')
    const level = page.locator('.wb__level summary')
    const menu = page.locator('.wb__place')
    await level.filter({ hasText: 'Evidence level A' }).waitFor()
    await menu.selectOption({ label: 'Northern Morocco (Rif & Middle Atlas)' })
    await level.filter({ hasText: 'Evidence level B' }).waitFor()
    await menu.selectOption({ index: 5 })
    await level.filter({ hasText: 'Evidence level C' }).waitFor()
    await level.click()
    assert.equal(await page.locator('.wb__level li').count(), 3)
  }],
  ['lab: the map shows where a simple correction helps', async () => {
    const page = await open()
    await go(page, '/lab?mode=expert')
    await page.locator('.gmap').getByRole('button', { name: 'All 62 cities', exact: true }).click()
    await page.getByRole('button', { name: 'Where does a simple correction help?' }).click()
    assert.deepEqual((await page.locator('.gmap__key--helps span').allInnerTexts()).map((x) => Number(x.split(':')[1])), [15, 27, 20])
  }],
  ['lab: northern Morocco and 17 cities have their own monthly calendar', async () => {
    const page = await open({ ...devices['iPhone SE'], defaultBrowserType: undefined })
    await go(page, '/lab?mode=expert')
    const menu = page.getByLabel('Area', { exact: true })
    await menu.locator('optgroup').nth(1).waitFor({ state: 'attached' })
    assert.equal(await menu.locator('optgroup').nth(0).locator('option').count(), 3)
    assert.equal(await menu.locator('optgroup').nth(1).locator('option').count(), 5)
    assert.equal(await menu.locator('optgroup').nth(2).locator('option').count(), 12)
    // One chart at a time.
    const views = page.getByRole('group', { name: 'Chart', exact: true })
    const compare = views.getByRole('button', { name: 'Before and after correction' })
    await compare.waitFor()
    assert.deepEqual([await page.locator('.burn').count(), await page.locator('.lab__chart').count(), await page.locator('.wb__ba').count()], [1, 0, 0])
    await views.getByRole('button', { name: 'Bars', exact: true }).click()
    assert.deepEqual([await page.locator('.burn').count(), await page.locator('.lab__chart').count()], [0, 1])
    await compare.click()
    // The gaps drawn here must equal the published MAE of each method.
    const gap = page.locator('.wb__ba > p').first()
    assert.match(await gap.innerText(), /0\.01285 before, 0\.006859 after[\s\S]*of 37 complete months/)
    await page.getByRole('button', { name: 'Weekly', exact: true }).click()
    await menu.selectOption('MA-RIF-MIDDLE-ATLAS-V1')
    assert.match(await page.locator('.wb__placenote').innerText(), /Evaluated on 28 of 48 months[\s\S]*every July/)
    assert.ok(await page.locator('.wb__placenote').evaluate((e) => e.getBoundingClientRect().right <= innerWidth), 'the note is cut off on a phone')
    assert.match(await page.locator('.wb__summary').innerText(), /^28 months observed/)
    assert.equal(await page.getByRole('button', { name: 'Weekly', exact: true }).count(), 0)
    assert.equal(await page.locator('.wb__eras').count(), 0)
    assert.match(await gap.innerText(), /0\.005258 before, 0\.004376 after \(−17%\)/)
    await menu.selectOption('US-HOUSTON')
    assert.match(await page.locator('.wb__placenote').innerText(), /it does not help[\s\S]*grows by 13%/)
    assert.equal(await page.locator('.wb__ba').count(), 0)
    assert.equal(await compare.count(), 0)
    await menu.selectOption('MA-RIF-MIDDLE-ATLAS-V1')
    await views.getByRole('button', { name: 'Calendar', exact: true }).click()
    await page.locator('.burn button[aria-label^="April 2022"]').click()
    assert.match(await page.locator('.wb__detail').innerText(), /No value[\s\S]*MODIS Aqua daily file is missing/)
    await menu.selectOption('MA-TETOUAN')
    assert.match(await page.locator('#calendar-title').innerText(), /Tetouan/)
    assert.match(await page.locator('.gmap__selection').innerText(), /Tetouan/)
    assert.equal(await page.locator('.gmap__few').count(), 0)
    await compare.click()
    assert.match(await gap.innerText(), /−16%/)
    await page.locator('.wb__ba summary').click()
    const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth))
    assert.ok(wide <= devices['iPhone SE'].viewport.width + 1, `page is ${wide}px wide`)
    const { violations } = await new AxeBuilder({ page }).include('.wb').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    assert.equal(bad.length, 0, bad.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`).join('; '))
    await page.getByRole('searchbox').fill('nador')
    await page.locator('.gmap__results button').first().click()
    assert.match(await page.locator('.gmap__few').innerText(), /No fire detected here/)
    assert.match(await page.locator('#calendar-title').innerText(), /Tetouan/)
    await menu.selectOption('GAUL-826')
    assert.match(await page.locator('#calendar-title').innerText(), /British Columbia/)
    // Nothing was removed: the periods, the table and the full results are one click away.
    await page.locator('.gmap__ecard > summary').click()
    assert.match(await page.locator('.gmap__ecard').innerText(), /18 correct, 0 wrong/)
    await page.locator('.wb__more > summary').click()
    await page.getByRole('button', { name: /Show full data table/ }).click()
    await page.locator('.wb__more table').first().waitFor()
    await page.locator('.wb__era--sealed').click()
    await page.locator('.burn').waitFor()
    await page.locator('.wb__guidebanner').waitFor()
    assert.equal(await page.locator('.gmap__selection').count(), 0)
  }],
  ['methods: a link opens the part it names', async () => {
    const page = await open()
    await go(page, '/methods#morocco')
    await page.locator('#morocco-box').waitFor()
    assert.equal(await page.locator('.doc__fold[open]').count(), 1)
    await page.locator('.doc__toc a[href="#sealed"]').click()
    await page.locator('#sealed p').first().waitFor()
  }],
  ['language: the choice follows the reader and can be undone', async () => {
    const page = await open()
    await go(page, '/methods')
    const menu = page.locator('.langselect')
    await menu.selectOption('fr')
    await page.getByRole('heading', { name: 'En bref' }).waitFor()
    await page.getByRole('link', { name: 'Vérifier', exact: true }).click()
    await page.getByRole('heading', { name: 'Peut-on publier ce titre sur les feux ?' }).waitFor()
    await go(page, '/story/verdict')
    await page.getByText('Lire le verdict').first().waitFor()
    await menu.selectOption('en')
    await page.getByRole('heading', { name: 'Read the verdict' }).waitFor()
  }],
  ...['/?arrival=0', '/?mode=story&arrival=0', '/story/third-eye', '/story/two-eyes', '/story/clouds', '/story/seam', '/story/verdict', '/methods', '/nowhere'].flatMap((path) =>
    ['fr', 'ar'].map((lang) => [`${path} ${lang}: nothing left in English, phone width, contrast`, async () => {
      const page = await open({ ...devices['iPhone SE'], defaultBrowserType: undefined })
      await go(page, `${path}${path.includes('?') ? '&' : '?'}lang=${lang}`)
      await page.locator('.gate, .hero, .story__log, .doc__main, .notfound').first().waitFor()
      if (path.startsWith('/?')) await page.locator('.loader').waitFor({ state: 'detached', timeout: 60000 })
      await page.waitForTimeout(500)
      assert.deepEqual(await page.evaluate(() => [...(window.__i18nMissing ?? [])]), [])
      const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth))
      assert.ok(wide <= devices['iPhone SE'].viewport.width + 1, `page is ${wide}px wide`)
      if (path.startsWith('/?')) return
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      assert.equal(bad.length, 0, bad.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`).join('; '))
    }])),
  // The guided pages, step by step: nothing left in English, and the page still fits a phone.
  ...['fr', 'ar'].flatMap((lang) => [
    ['/lab?mode=guided', 4], ['/lab?mode=guided', 4, 1], ['/lab?mode=guided', 4, 2],
    ['/mission?view=case&mode=guided&case=GAUL-3218:2025-06', 6], ['/mission?view=case&mode=guided&case=GAUL-826:2022-09', 3],
  ].map(([path, steps, experiment = 0]) => [`guided ${path} ${experiment} ${lang}: every step translated, phone width, contrast`, async () => {
    const page = await open({ ...devices['iPhone SE'], defaultBrowserType: undefined })
    await go(page, `${path}&lang=${lang}`)
    const next = page.locator('[data-tour="mission-next"], [data-tour="lab-next"]').first()
    await next.waitFor()
    if (experiment) await page.locator('[data-tour="lab-experiments"] button').nth(experiment).click()
    for (let step = 1; step <= steps; step++) {
      await page.waitForTimeout(400)
      assert.equal(await page.locator('.orez-stage').getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr')
      assert.deepEqual(await page.evaluate(() => [...(window.__i18nMissing ?? [])]), [], `step ${step}`)
      const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth))
      assert.ok(wide <= devices['iPhone SE'].viewport.width + 1, `step ${step} is ${wide}px wide`)
      const spill = await page.evaluate(() => [...document.querySelectorAll('.orez-samechart__bars')].some((e) => e.scrollWidth > e.clientWidth + 1))
      assert.ok(!spill, `step ${step}: the bars leave their chart`)
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      assert.equal(bad.length, 0, `step ${step}: ` + bad.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`).join('; '))
      if (step < steps) await next.click()
    }
  }])),
  ...['fr', 'ar'].flatMap((lang) => ['/lab?mode=guided', '/mission?view=case&mode=guided'].map((path) => [`tour ${path} ${lang}: translated`, async () => {
    const page = await open()
    await go(page, `${path}&lang=${lang}`)
    await page.locator('[data-tour="mission-next"], [data-tour="lab-next"]').first().waitFor()
    await page.locator('.stour__replaybtn').first().click()
    const card = page.locator('.stour__card')
    await card.waitFor()
    const steps = await card.locator('.stour__pip').count()
    for (let i = 0; i < steps; i++) await card.locator('.stour__btn--quiet, .stour__btn--primary').first().click()
    await card.waitFor({ state: 'detached' })
    assert.deepEqual(await page.evaluate(() => [...(window.__i18nMissing ?? [])]), [])
  }])),
  ...['/passport?claim=British%20Columbia%20fire%20activity%20rose%20in%20September%202022', '/play?', '/play?mode=daily', '/play?mode=duel', '/play?mode=class&code=ATLAS7'].flatMap((path) =>
    ['en', 'fr', 'ar'].map((lang) => [`${path} ${lang}: direction, axe, phone width`, async () => {
      const page = await open({ ...devices['iPhone SE'], defaultBrowserType: undefined })
      await go(page, `${path}&lang=${lang}`)
      await page.locator('.pp__card, .pl__panel').first().waitFor()
      await page.waitForTimeout(500)
      assert.equal(await page.locator('.doc').getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr')
      const width = devices['iPhone SE'].viewport.width
      const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth))
      assert.ok(wide <= width + 1, `page is ${wide}px wide on a ${width}px phone`)
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      assert.equal(bad.length, 0, bad.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`).join('; '))
    }])),
]
// Each check has its own browser context, so four can run at once.
// A second argument keeps only the checks whose name matches: node scripts/corner-checks.mjs <url> "ar:"
const only = process.argv[3] && new RegExp(process.argv[3])
const queue = checks.filter(([name]) => !only || only.test(name))
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await check(...queue.shift()) }))
for (const e of errors) { failures += 1; console.log('FAIL page error', e) }
await browser.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
