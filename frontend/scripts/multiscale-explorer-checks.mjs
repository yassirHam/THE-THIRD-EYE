import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:4199'
const targetUrl = `${base}/lab?mode=expert&tab=evidence#reliability-lab`

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
const errors = []

try {
  for (const vp of [
    { name: 'desktop-1440', width: 1440, height: 900 },
    { name: 'mobile-390', width: 390, height: 844 },
    { name: 'mobile-320', width: 320, height: 640 },
  ]) {
    const page = await browser.newPage({
      reducedMotion: 'reduce',
      viewport: { width: vp.width, height: vp.height },
    })
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`${vp.name} console: ${m.text()}`)
    })
    page.on('pageerror', (e) => errors.push(`${vp.name} pageerror: ${e.message}`))

    await page.goto(targetUrl, { waitUntil: 'networkidle' })
    await page.waitForSelector('.msexp__judge', { timeout: 15000 })

    const geom = await page.evaluate(() => {
      const rlab = document.querySelector('.rlab')
      const tab = document.querySelector('.wb__tabstack')
      return {
        iw: window.innerWidth,
        docSW: document.documentElement.scrollWidth,
        tabW: Math.round(tab.getBoundingClientRect().width),
        rlabW: Math.round(rlab.getBoundingClientRect().width),
      }
    })
    assert.ok(geom.docSW <= geom.iw, `${vp.name} document overflow: ${JSON.stringify(geom)}`)
    assert.ok(geom.rlabW <= geom.tabW + 1, `${vp.name} rlab containment overflow: ${JSON.stringify(geom)}`)

    if (vp.name === 'desktop-1440') {
      // 1. 90-second Judge Briefing (5 steps, including escalated attribution finding)
      const stepTabs = page.locator('[aria-label="90-second scientific summary steps"] button')
      assert.equal(await stepTabs.count(), 5)
      await stepTabs.nth(4).click()
      const step5 = await page.locator('.msexp__judgecard').innerText()
      assert.match(step5, /Attribution Boundary/)
      assert.match(step5, /wider geographical area/)

      // 2. Geographical Relevance Warning appears at +50 km / +25 km and hides at 0 km
      const geoWarn = page.locator('[aria-label="Geographical relevance warning"]')
      assert.equal(await geoWarn.isVisible(), true)
      const scaleGroup = page.locator('[aria-label="Active spatial footprint scale"]')
      await scaleGroup.getByRole('button', { name: '0 km', exact: true }).click()
      assert.equal(await geoWarn.isVisible(), false)
      await scaleGroup.getByRole('button', { name: '+50km', exact: true }).click()
      assert.equal(await geoWarn.isVisible(), true)

      // 3. Decision-Cost Simulator reference switch updates adaptive/broader costs between Selected footprint and Original city (0 km)
      const costRefGroup = page.locator('[aria-label="Decision-cost evaluation reference"]')
      const costTable = page.locator('[aria-label="Decision-cost ranking across spatial strategies"] tbody')
      const tableOwn = await costTable.innerText()
      await costRefGroup.getByRole('button', { name: 'Original city (0 km)', exact: true }).click()
      const tableLocal = await costTable.innerText()
      assert.notEqual(tableOwn, tableLocal, 'Expected decision-cost table to change under Original city (0 km) reference')
      const firstRowLocal = await costTable.locator('tr').first().innerText()
      assert.match(firstRowLocal, /Fixed 0 km/, 'Under Original city (0 km) reference, Fixed 0 km should lead')

      // 4. Interactive Case Detective: Predict -> Reveal
      await page.getByRole('button', { name: 'Reveal Aqua Reference' }).click()
      assert.equal(await page.locator('.msexp__verdict').isVisible(), true)
      assert.equal(await page.locator('.msexp__casecard').count(), 3)
    }

    console.log('ok', vp.name, JSON.stringify(geom))
    await page.close()
  }

  assert.equal(errors.length, 0, `Browser errors: ${errors.join(' | ')}`)
  console.log('multiscale-explorer-checks: ALL PASSED')
} finally {
  await browser.close()
}
