/**
 * Captures the README's pictures from readme-shots.html: the screenshots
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
 * readme-shiplog.html, on 4600 itself; the same port stands in for the design
 * pass-through (readme-shiplog-design.html) and serves the review's
 * walkthrough, which it records first by playing that design's `?walk=1`. The app holds a live stream open, so it
 * waits on `load` and a settle time, never on the network going idle.
 */
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
const root = resolve(here, '../../..')
const BASE = process.env.BASE ?? 'http://localhost:4513'
const SCREENS = join(root, 'site/assets/screens')
const SETTLE = 2500
/** Where the review's walkthrough is paused: the tag being typed, its suggestions open. */
const WALK_AT = 2.7

/** What a person does on each shot before it is taken: the states behind a click. */
const SHOTS = {
  tickets: async () => {},
  // The sheet opens by itself on the first open question.
  questions: async () => {},
  // "Involve me in" sits in the feature's "⋯" menu; its levels open beside it.
  involve: async (page) => {
    await page.getByRole('button', { name: 'Feature actions' }).last().click()
    await page.getByRole('menuitem', { name: /Involve me in/ }).click()
    await page.waitForTimeout(500)
  },
  // The design the lead showed, opened from its card in the chat.
  design: async (page) => {
    await page.getByRole('button', { name: /^Open the design/ }).first().click()
    await page.waitForTimeout(1500)
  },
  build: async () => {},
  // The package opened, its walkthrough in front, a moment in.
  review: async (page) => {
    await page.getByRole('button', { name: 'Open the review package' }).first().click()
    await page.getByRole('button', { name: /^Walkthrough/ }).first().click()
    await page.waitForTimeout(1200)
    await page.evaluate(async (at) => {
      const video = document.querySelector('video')
      if (!video) return
      video.pause()
      video.currentTime = at
      await new Promise((r) => video.addEventListener('seeked', r, { once: true }))
    }, WALK_AT)
  },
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

/** Shots whose open menu would close if the pointer left it. */
const HOLDS_POINTER = new Set(['involve'])

/** The posts' pictures: a screenshot, scaled to 1840×1150. */
const POSTS = { build: 'build', review: 'review', drive: 'drive' }

const only = process.argv.slice(2)
const wanted = (name) => only.length === 0 || only.includes(name)

const tmp = mkdtempSync(join(tmpdir(), 'readme-shots-'))
let walkthrough = null

/** The video, with range requests, so the player can seek in it. */
function sendVideo(req, res) {
  if (!walkthrough) return void res.writeHead(404).end()
  const size = statSync(walkthrough).size
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '')
  const body = readFileSync(walkthrough)
  if (!range) {
    res.writeHead(200, { 'content-type': 'video/webm', 'content-length': size, 'accept-ranges': 'bytes' })
    return void res.end(body)
  }
  const start = Number(range[1] || 0)
  const end = range[2] ? Number(range[2]) : size - 1
  res.writeHead(206, { 'content-type': 'video/webm', 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes' })
  res.end(body.subarray(start, end + 1))
}

// The drive's app (shiplog, as one page), the design pass-through's stand-in, and the walkthrough.
const shiplog = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname
  if (path === '/walkthrough.webm') return sendVideo(req, res)
  if (path === '/__runcastle/ping') return void res.writeHead(200, { 'access-control-allow-origin': '*' }).end('ok')
  const page = path.startsWith('/__runcastle/open/') || path === '/design' ? 'readme-shiplog-design.html' : 'readme-shiplog.html'
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(readFileSync(join(here, page)))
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
  // The review's walkthrough: the tags design played through, recorded as a review pass would.
  if (wanted('review')) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', recordVideo: { dir: tmp, size: { width: 1280, height: 800 } } })
    const page = await context.newPage()
    await page.goto('http://localhost:4600/design?walk=1', { waitUntil: 'load' })
    await page.waitForTimeout(7500)
    const video = page.video()
    await context.close()
    walkthrough = await video.path()
  }

  for (const [name, act] of Object.entries(SHOTS)) {
    if (!wanted(name)) continue
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' })
    await page.goto(`${BASE}/preview/readme-shots.html?shot=${name}`, { waitUntil: 'load' })
    await page.waitForTimeout(SETTLE)
    await act(page)
    await page.waitForTimeout(800)
    // The pointer out of the picture, except where it holds a menu open.
    if (!HOLDS_POINTER.has(name)) await page.mouse.move(1, 899)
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
  rmSync(tmp, { recursive: true, force: true })
}
