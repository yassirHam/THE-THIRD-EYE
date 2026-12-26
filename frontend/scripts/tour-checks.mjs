import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.argv[2] ?? 'http://localhost:4173'
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', e => errors.push(e.message))
const card = page.locator('.stour__card')
const replay = page.locator('button[title="Replay interactive walkthrough"]')
const visit = async (path) => page.goto(base + path, { waitUntil: 'domcontentloaded' })
// Tours never open by themselves here: the visitor asks for one.
const check = async (key) => {
  await replay.waitFor({ timeout: 25000 })
  await page.waitForTimeout(500)
  assert.equal(await card.count(), 0, key + ' tour opened without being asked')
  await replay.click()
  await card.waitFor({ timeout: 25000 })
  assert.equal(await card.count(), 1)
  await page.waitForFunction(k => localStorage.getItem('the-third-eye-tour-seen-' + k + '-v1') === '1', key, { timeout: 5000 })
  const count = await card.locator('.stour__pip').count()
  if (key === 'counterfactual-sim') assert.equal(count, 5)
  for (let step = 0; step < count; step++) {
    await page.locator('.stour__spotlight').waitFor({ timeout: 6000 })
    if (key === 'counterfactual-sim' && step === 2) {
      await card.getByText('Inspect the evidence', { exact: true }).waitFor({ timeout: 6000 })
      assert.match(await card.innerText(), /Compare the requested blocks/)
    }
    if (key === 'counterfactual-sim' && step === 4) {
      await card.getByText('Try another month', { exact: true }).waitFor({ timeout: 6000 })
      assert.match(await card.innerText(), /mode, month or lens starts free play/)
      assert.ok(await page.locator('.cf-settings').isVisible())
    }
    // The card is placed again once its new text has been measured.
    await page.waitForFunction(() => {
      const r = document.querySelector('.stour__card')?.getBoundingClientRect()
      return r && r.top >= 0 && r.bottom <= window.innerHeight + 1
    }, null, { timeout: 2000 }).catch(() => {})
    const box = await card.boundingBox()
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391 && box.y >= 0 && box.y + box.height <= 845, key + ' step ' + step + ' card overflow ' + JSON.stringify(box))
    await card.locator('.stour__btn--primary').click()
  }
  await card.waitFor({ state: 'hidden' })
  await replay.click()
  await card.waitFor()
  assert.match(await card.innerText(), /1 *\//)
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'hidden' })
  console.log('ok', key, count)
}
try {
  await visit('/mission?view=results&mode=expert')
  await check('res-scores')
  for (const key of ['counterfactual-sim', 'res-ground', 'res-risk']) {
    await page.locator('.res-chapternav a[href$="#' + key + '"]').click()
    await check(key)
    if (key === 'counterfactual-sim') {
      await page.locator('.cf-expand').click()
      assert.equal(await page.locator('.cf-sim.is-expanded').count(), 1)
      await page.keyboard.press('Escape')
      await page.locator('.cf-sim.is-expanded').waitFor({ state: 'detached' })
    }
  }
  await page.reload()
  await page.locator('#res-risk').waitFor()
  await page.waitForTimeout(450)
  assert.equal(await card.count(), 0, 'tour opened after a reload')
  for (const view of ['failures', 'reproduce']) {
    await visit('/mission?view=' + view + '&mode=expert')
    await check('mission-' + view)
  }
  await visit('/lab?mode=expert')
  await check('lab-expert')
  for (const [index, key] of ['history','evidence','csv','limits'].entries()) {
    await page.locator('[data-tour="lab-tabs"] button').nth(index + 1).click()
    await check('lab-' + key)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
