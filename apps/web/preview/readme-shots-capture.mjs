/**
 * Captures the README's pictures from readme-shots.html: the seven screenshots
 * in site/assets/screens, the banner (site/assets/readme-banner.png), and the
 * compare posts' WebPs (site/assets/posts), all from the app's own dev server.
 *
 *   bun run --cwd apps/web dev                         # the app, on 4513
 *   node apps/web/preview/readme-shots-capture.mjs     # every picture
 *   node apps/web/preview/readme-shots-capture.mjs review note   # just these
 *
 * Run it with node, not bun (bun hangs on Chrome's pipe). It uses playwright-core's
 * own Chromium when installed, else the newest one in the Playwright cache, else
 * `CHROME`.
 * `BASE` points it at another dev server. It serves the drive's sample app,
 * readme-shiplog.html, on 4600 itself. The app holds a live stream open, so it
 * waits on `load` and a settle time, never on the network going idle.
 */
import { createServer } from 'node:http'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
const root = resolve(here, '../../..')
const BASE = process.env.BASE ?? 'http://localhost:4513'
const SCREENS = join(root, 'site/assets/screens')
const SETTLE = 2500

/** What a person does on each shot before it is taken: the states behind a click. */
const SHOTS = {
  tickets: async () => {},
  build: async () => {},
  review: async () => {},
  'project-chat': async () => {},
  project: async (page) => {
    await page.getByRole('button', { name: /^Show the panel/ }).first().click()
  },
  // A drive that is running waits behind "Back to the drive"; its Notes open beside it.
  drive: async (page) => {
    await page.getByRole('button', { name: /Back to the drive/ }).first().click()
    await page.getByRole('button', { name: 'Hide this hint' }).click()
    // The note box sized itself while the drive was hidden; a keystroke makes it measure again.
    const note = page.getByRole('textbox', { name: 'Note' })
    await note.pressSequentially('x')
    await note.press('Backspace')
    await note.blur()
  },
  note: async (page) => {
    await page.keyboard.press('Control+j')
    await page.waitForTimeout(400)
    await page.keyboard.type('The tag chip’s × is hard to hit on a phone. Make its target bigger.')
  },
}

/** The posts' pictures: a screenshot, scaled to 1840×1150. */
const POSTS = { build: 'build', review: 'review', drive: 'drive' }

const only = process.argv.slice(2)
const wanted = (name) => only.length === 0 || only.includes(name)

// The drive's app: shiplog, as one page.
const shiplog = createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(readFileSync(join(here, 'readme-shiplog.html')))
}).listen(4600)

/** The newest Chromium the Playwright cache holds, for when playwright-core's own build is not downloaded. */
function cachedChrome() {
  const cache = join(homedir(), '.cache/ms-playwright')
  if (!existsSync(cache)) return undefined
  const dir = readdirSync(cache)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))[0]
  const bin = dir && join(cache, dir, 'chrome-linux64/chrome')
  return bin && existsSync(bin) ? bin : undefined
}

const own = chromium.executablePath()
const executablePath = process.env.CHROME ?? (existsSync(own) ? undefined : cachedChrome())
const browser = await chromium.launch(executablePath ? { executablePath } : {})
try {
  for (const [name, act] of Object.entries(SHOTS)) {
    if (!wanted(name)) continue
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' })
    await page.goto(`${BASE}/preview/readme-shots.html?shot=${name}`, { waitUntil: 'load' })
    await page.waitForTimeout(SETTLE)
    await act(page)
    await page.waitForTimeout(800)
    await page.mouse.move(1, 899)
    await page.screenshot({ path: join(SCREENS, `${name}.png`) })
    console.log(`screens/${name}.png`)
    await page.close()
  }

  if (wanted('banner')) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 802 }, deviceScaleFactor: 2, colorScheme: 'dark' })
    await page.goto(`${BASE}/preview/readme-banner.html`, { waitUntil: 'load' })
    await page.waitForTimeout(SETTLE)
    await page.screenshot({ path: join(root, 'site/assets/readme-banner.png') })
    console.log('readme-banner.png')
    await page.close()
  }

  // No image tool is assumed: the browser scales each screenshot and encodes the WebP.
  const page = await browser.newPage()
  for (const [post, screen] of Object.entries(POSTS)) {
    if (!wanted(`post-${post}`) && !wanted(screen)) continue
    const png = readFileSync(join(SCREENS, `${screen}.png`)).toString('base64')
    const webp = await page.evaluate(async (src) => {
      const img = new Image()
      img.src = `data:image/png;base64,${src}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 1840
      canvas.height = 1150
      const ctx = canvas.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, 1840, 1150)
      return canvas.toDataURL('image/webp', 0.86).split(',')[1]
    }, png)
    writeFileSync(join(root, 'site/assets/posts', `${post}.webp`), Buffer.from(webp, 'base64'))
    console.log(`posts/${post}.webp`)
  }
} finally {
  await browser.close()
  shiplog.close()
}
