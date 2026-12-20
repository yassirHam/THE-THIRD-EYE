import assert from 'node:assert/strict'

export async function checkSimulator(page) {
  const sim = page.locator('#counterfactual-sim')
  const readout = sim.locator('.cf-sim__readout')
  const method = async id => {
    await sim.locator('#cf-method-select').click()
    await sim.locator(`[data-choice="${id}"]`).click()
  }
  const replay = async index => {
    await sim.locator('#cf-replay-select').click()
    await sim.locator('#cf-replay-select-dialog [data-choice]').nth(index).click()
  }
  const shards = sim.locator('.cf-sim__wk')
  const cleared = () => sim.locator('.cf-commander.is-cleared').count()
  const mission = async (n) => sim.locator('.cf-mission-btn').nth(n - 1).click()
  const month = async id => {
    const [region, date] = id.split(':')
    await sim.locator('#cf-month-select').click()
    await page.locator(`[data-month-region="${region === 'GAUL-3218' ? 'California' : 'British Columbia'}"]`).click()
    await page.locator(`[data-month-year="${date.slice(0, 4)}"]`).click()
    await page.locator(`[data-month-id="${id}"]`).click()
  }
  await sim.waitFor({ timeout: 20000 })
  const run = sim.locator('.cf-case-run')
  const selection = sim.locator('.cf-stage__selection')
  const answers = sim.locator('.cf-case-answer')
  const choices = [[1, 0], [0, 1], [0, 1, 2], [0, 1]]
  for (const [i, correct] of [1, 2, 0, 1].entries()) {
    await mission(i + 1)
    assert.equal(await run.isDisabled(), true)
    assert.equal(await selection.count(), 0)
    if (i === 0) {
      const hint = sim.locator('.cf-case-hint')
      const hintText = sim.locator('.cf-case-help span')
      assert.equal(await hintText.count(), 0)
      await hint.click()
      const firstHint = await hintText.innerText()
      assert.ok(firstHint.trim().length > 0)
      await hint.click()
      assert.notEqual(await hintText.innerText(), firstHint)
      await hint.click()
      assert.equal(await hintText.count(), 0)
      assert.equal(await run.isDisabled(), true)
    }
    const originalDays = await sim.locator('.cf-stage__days').innerText()
    if (i === 2) assert.equal(await shards.filter({ hasText: 'Rate hidden' }).count(), 3)
    for (const [n, index] of choices[i].entries()) {
      const block = shards.nth(index)
      if (!n) {
        await block.focus()
        await block.press('Enter')
        assert.equal(await run.isDisabled(), true)
      } else {
        await block.click()
      }
      await selection.waitFor({ timeout: 5000 })
      const pinned = await selection.innerText()
      assert.match(pinned, /Inspecting/)
      assert.doesNotMatch(pinned, /→|increase|decrease|VIIRS [0-9]/i)
      if (i === 2) assert.match(pinned, /Rate hidden/)
      await page.mouse.move(1, 1)
      assert.equal(await selection.innerText(), pinned)
      assert.equal(await sim.locator('.cf-stage__days').innerText(), originalDays)
    }
    if (i === 2) {
      await shards.first().click()
      assert.match(await run.innerText(), /10–12/)
      await run.click()
      assert.equal(await answers.count(), 0)
      assert.equal(await cleared(), 0)
      assert.match(await sim.locator('.cf-stage__verdict-pill').innerText(), /insufficient evidence/i)
      await shards.nth(2).click()
      assert.match(await run.innerText(), /16–18/)
    }
    assert.equal(await run.isEnabled(), true)
    await run.click()
    assert.equal(await cleared(), 0)
    const evidence = sim.getByRole('table', { name: 'Compared clues' })
    const before = await evidence.innerText()
    await answers.nth((correct + 1) % 3).click()
    await sim.locator('.cf-case-feedback').first().waitFor()
    assert.equal(await cleared(), 0)
    assert.equal(await evidence.innerText(), before)
    assert.equal(await evidence.isVisible(), true)
    await answers.nth(correct).click()
    assert.equal(await cleared(), 1)
  }
  await mission(1)
  const settings = sim.locator('.cf-settings')
  assert.equal(await settings.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('.cf-flight').getBoundingClientRect().top), true)
  assert.match(await settings.innerText(), /Completed checkpoints stay saved/)
  const focus = sim.locator('.cf-expand')
  await focus.click()
  for (const picker of ['#cf-method-select', '#cf-month-select']) {
    await page.waitForFunction(selector => {
      const button = document.querySelector(selector)
      const box = button.getBoundingClientRect()
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    }, picker, { timeout: 3000 })
    await sim.locator(picker).click()
    await page.keyboard.press('Escape')
    assert.equal(await focus.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('dialog[open]').count(), 0)
    assert.equal(await sim.locator('.cf-mission-btn--sandbox.is-active').count(), 0)
  }
  await method('seasonal')
  assert.match(await settings.innerText(), /Seasonal ratio/)
  assert.equal(await sim.locator('.cf-mission-btn--sandbox.is-active').count(), 1)
  assert.equal(await sim.locator('.cf-mission-btn.is-done').count(), 4)
  await focus.click()
  await mission(1)
  await month('GAUL-3218:2024-07')
  assert.equal(await sim.locator('.cf-mission-btn--sandbox.is-active').count(), 1)
  assert.equal(await sim.locator('.cf-mission-btn.is-done').count(), 4)
  assert.match(await readout.innerText(), /20\/31 observed VIIRS days/)
  await method('raw')
  assert.match(await readout.innerText(), /Withheld — incomplete calendar/)
  await sim.locator('.cf-sim__wk:enabled').first().click()
  assert.equal(await cleared(), 0)
  assert.equal(await selection.count(), 0)

  await month('GAUL-826:2025-09')
  const witness = /2025-W36 \(2025-09-01 to 2025-09-07\)/
  const cert = await sim.locator('.cf-sim__cert').innerText()
  assert.match(cert, /Residual AI block stability/)
  assert.match(cert, /d\* = 7 days/)
  assert.match(cert, witness)
  assert.doesNotMatch(cert, /daily.drop bound|min.days bound|rock.solid/i)
  await method('residual_ai')
  await shards.filter({ hasText: '2025-W36' }).click()
  assert.match(await readout.innerText(), /Insufficient evidence/)
  await method('raw')
  const exportButtons = await sim.locator('.cf-sim__export button').all()
  assert.equal(exportButtons.length, 2)
  const extensions = []
  for (const button of exportButtons) {
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
    extensions.push(download.suggestedFilename().split('.').at(-1))
    const contents = await (await download.createReadStream()).toArray()
    const report = Buffer.concat(contents).toString('utf8')
    assert.match(report, /Residual AI block stability/)
    assert.match(report, /Raw VIIRS/)
    assert.match(report, /Withheld — incomplete calendar/)
    assert.match(report, witness)
    assert.doesNotMatch(report, /daily.drop bound|min.days bound|rock.solid/i)
    await download.delete()
  }

  assert.deepEqual(extensions.sort(), ['html', 'md'])

  // Check non-contiguous boundary block label on CA Jan 2025 (never "2025-01-01 to 2025-01-31")
  await month('GAUL-3218:2025-01')
  const janEdge = await shards.last().innerText()
  assert.match(janEdge, /non-contiguous/)
  assert.doesNotMatch(janEdge, /01-01 to 01-31/)

  // Check tamper self-test inside Independent Certificate Verification drawer
  const verifyDrawer = sim.locator('.cf-verify-drawer')
  await verifyDrawer.locator('summary').click()
  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    verifyDrawer.getByRole('button', { name: /Export Verifiable/ }).click(),
  ])
  const exported = JSON.parse(Buffer.concat(await (await jsonDownload.createReadStream()).toArray()).toString('utf8'))
  await jsonDownload.delete()
  const upload = async (doc, message) => {
    await verifyDrawer.locator('input[type=file]').setInputFiles({
      name: 'audit.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)),
    })
    await verifyDrawer.locator('.cf-verify__result').filter({ hasText: message }).waitFor({ timeout: 5000 })
  }
  await upload(exported, /Verified — exact recomputation/)
  await upload({ ...exported, certificate_hash: undefined }, /Missing or incorrect SHA-256/)
  await upload({ ...exported, blocks: [] }, /Block details differ/)
  await upload({ ...exported, claimed_gate: 1 }, /Decision threshold differs/)
  await upload({ ...exported, method: 'constructor' }, /Unrecognized certificate/)
  await verifyDrawer.getByRole('button', { name: /Simulate Tamper Check/ }).click()
  await verifyDrawer.locator('.cf-verify__result').filter({ hasText: /Verification failed.*discrepanc/i }).waitFor()

  await mission(1)
  await sim.getByRole('button', { name: '3-day recovery' }).click()
  assert.match(await settings.innerText(), /Recovery lens · fixed/)
  assert.equal(await sim.locator('.cf-mission-btn--sandbox.is-active').count(), 1)
  await replay(1)
  await replay(0)
  assert.equal(await sim.locator('th').filter({ hasText: /^Earliest blocks$/ }).count(), 1)
  for (const shard of await shards.all()) await shard.click()
  assert.match(await readout.innerText(), /Complete calendar/)
  assert.match(await sim.innerText(), /two selected California months/)
  await replay(2)
  assert.equal(await sim.locator('.cf-mission-btn--sandbox.is-active').count(), 1)
  assert.equal(await sim.evaluate((el) => el.scrollWidth > el.clientWidth + 2), false)
  assert.match(await sim.locator('.cf-commander__speech').innerText(), /September 2025/)
  assert.match(await sim.locator('.cf-stage__verdict-pill').innerText(), /increase|decrease|insufficient evidence/i)
}
