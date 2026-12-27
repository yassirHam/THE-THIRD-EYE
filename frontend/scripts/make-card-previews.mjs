// Captures the pictures on the home page cards from the built site: one readable element per picture, no menus.
// Usage: npm run build && npx vite preview --port 4173   (in another terminal)
//        node scripts/make-card-previews.mjs [baseUrl] [outDir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:4173'
const out = process.argv[3] ?? 'public/previews'
mkdirSync(out, { recursive: true })
const HIDE = '.doc__head, .hud__nav, .sitenav, .stour, .cursor-ring, .cursor-dot, .leaflet-control-zoom, .leaflet-tooltip { display: none !important; }'
const claim = encodeURIComponent('British Columbia fire activity rose in September 2022')

// w is the page width in CSS pixels: a small width gives large text in the picture.
const FRAMES = [
  { name: 'check-1-passport', path: `/passport?claim=${claim}`, w: 440, target: '.pp__card', center: true, css: '.pp__card dl > :nth-child(n+5) { display: none !important; }' },
  { name: 'check-2-headline', path: '/play', w: 440, target: '.pl__paper', center: true },
  { name: 'check-3-days', path: '/play', w: 560, target: '.pl__evidence', center: true, episode: 2 },
  { name: 'lab-1-map', path: '/lab?mode=expert', w: 1280, target: '.leaflet-container', center: true, credit: 'Imagery © Esri', before: ['All 62 cities', 'Where does a simple correction help?'] },
  { name: 'lab-2-morocco', path: '/lab?mode=expert', w: 1280, target: '.leaflet-container', center: true, top: 0.1, credit: 'Imagery © Esri', before: ['Morocco'] },
  { name: 'lab-3-calendar', path: '/lab?mode=expert&tab=history', w: 900, target: '.wb__longbars', center: true, css: '.wb__longbars { height: 400px !important; }' },
]

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
const webp = await browser.newPage()
async function shoot(f) {
  const ctx = await browser.newContext({ viewport: { width: f.w, height: 1500 }, deviceScaleFactor: 2, reducedMotion: 'reduce' })
  await ctx.addInitScript(() => { for (const k of ['the-third-eye.arrival.seen', 'the-third-eye.science-briefing.seen', 'the-third-eye-tour-seen-passport-v1']) localStorage.setItem(k, '1') })
  const page = await ctx.newPage()
  await page.goto(base + f.path)
  for (const name of f.before ?? []) await page.locator('.gmap').getByRole('button', { name, exact: true }).first().click()
  for (let i = 0; i < (f.episode ?? 0); i++) {
    await page.locator('.pl__choices button').first().click()
    await page.locator('.pl__panel > .pp__go').click()
  }
  const el = page.locator(f.target).first()
  await el.waitFor()
  await page.addStyleTag({ content: HIDE + (f.css ?? '') })
  if (f.center) {
    // Only the chosen element stays visible, so nothing is cut at the edges.
    await el.evaluate((e) => { document.body.style.visibility = 'hidden'; e.style.visibility = 'visible' })
  }
  await page.waitForTimeout(3500)
  await el.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.waitForTimeout(500)
  await page.waitForFunction(() => [...document.querySelectorAll('.leaflet-tile')].every((t) => t.classList.contains('leaflet-tile-loaded')), null, { timeout: 40000 })
  await page.waitForTimeout(500)
  const box = await el.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })
  // The picture is 16:9. Widen or crop around the element, never stretch it.
  const width = f.target === '.leaflet-container' ? Math.min(box.width, box.height * 16 / 9) : Math.min(f.w, box.width + 24)
  const height = width * 9 / 16
  const x = Math.max(0, box.x + (box.width - width) / 2)
  const y = Math.max(0, f.top != null ? box.y + f.top * box.height : f.center ? box.y + (box.height - height) / 2 : box.y - 12)
  const png = await page.screenshot({ clip: { x, y, width, height } })
  const data = await webp.evaluate(async ([src, credit]) => {
    const img = new Image(); img.src = src; await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: 960, height: 540 })
    c.getContext('2d').drawImage(img, 0, 0, 960, 540)
    if (credit) {
      const g = c.getContext('2d')
      g.font = '20px sans-serif'; g.textAlign = 'right'; g.fillStyle = 'rgba(6,8,10,.75)'; g.fillRect(690, 70, 164, 32)
      g.fillStyle = '#fff'; g.fillText(credit, 846, 93)
    }
    return c.toDataURL('image/webp', 0.86).split(',')[1]
  }, [`data:image/png;base64,${png.toString('base64')}`, f.credit])
  writeFileSync(`${out}/${f.name}.webp`, Buffer.from(data, 'base64'))
  await ctx.close()
  console.log('wrote', f.name)
}
const results = await Promise.allSettled(FRAMES.map(shoot))
await browser.close()
for (const [i, r] of results.entries()) if (r.status === 'rejected') console.error('FAIL', FRAMES[i].name, r.reason.message.split('\n')[0])
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0)
