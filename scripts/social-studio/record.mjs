/**
 * Records a demo clip of the real runcastle screens, one frame at a time.
 *
 *   node scripts/social-studio/record.mjs <clip> [wide|tall]
 *
 * Run it with node, not bun (bun hangs on Chrome's pipe). The app is filmed
 * inside the stage (stage.html) with the page's clock stopped: every frame the
 * recorder moves the camera and the cursor, lets exactly 1/60s of timers and
 * animations pass, and takes a screenshot. A recording therefore comes out the
 * same every time, and as smooth on a slow machine as on a fast one.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
const root = resolve(here, '../..')
const FPS = 60
const DT = 1000 / FPS

const FORMATS = {
  wide: { width: 1920, height: 1080, w: 1280, h: 720, x: 64, y: 54, s: 1792 / 1280 },
  tall: { width: 1080, height: 1920, w: 430, h: 640, x: 60, y: 330, s: 960 / 430, headlineY: 110, footerY: 1810, keysY: 1700 },
}

// The curve a hand follows between two points: no sudden start, no sudden stop.
const easeInOut = (t) => t * t * t * (t * (t * 6 - 15) + 10)
const easeOut = (t) => 1 - Math.pow(1 - t, 4)
const lerp = (a, b, t) => a + (b - a) * t

function cachedChrome() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), process.platform === 'win32' ? 'AppData/Local/ms-playwright' : process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')
  if (!existsSync(cache)) return undefined
  const dirs = readdirSync(cache)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  for (const d of dirs) {
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
      const p = join(cache, d, rel)
      if (existsSync(p)) return p
    }
  }
  return undefined
}

/** Serves stage.html on a free local port. */
function serveStage() {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(readFileSync(join(here, 'stage.html')))
    })
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}/` }))
  })
}

export async function record({ clip, format = 'wide', out }) {
  const f = FORMATS[format]
  const base = process.env.BASE ?? 'http://localhost:4613'
  const stageServer = await serveStage()
  const own = chromium.executablePath()
  const executablePath = process.env.CHROME ?? (existsSync(own) ? undefined : cachedChrome())
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--font-render-hinting=none', '--hide-scrollbars'] })
  const context = await browser.newContext({ viewport: { width: f.width, height: f.height }, deviceScaleFactor: 1, colorScheme: 'dark' })
  const page = await context.newPage()
  await page.clock.install({ time: new Date('2026-12-01T10:00:00') })

  const params = new URLSearchParams({ src: base + clip.path(format), w: f.w, h: f.h, x: f.x, y: f.y, s: f.s })
  for (const k of ['headlineY', 'footerY', 'keysY']) if (f[k] !== undefined) params.set(k, f[k])
  if (format === 'tall') {
    params.set('headline', clip.headline ?? '')
    params.set('footer', 'runcastle.dev')
  }
  await page.goto(stageServer.url + '?' + params, { waitUntil: 'load' })
  const app = page.frames().find((fr) => fr !== page.mainFrame())
  await app.waitForLoadState('load')
  await page.waitForTimeout(2500)
  // A caret that blinks on the machine's own clock would flicker in a film shot frame by frame: keep it lit.
  await app.addStyleTag({ content: '*{caret-animation:manual!important}' })
  if (clip.prepare) await clip.prepare({ app, page, format })
  // Stop the clock at the page's own time, so durations on screen read as they would.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500)

  mkdirSync(resolve(out, '..'), { recursive: true })
  const ffmpeg = spawn(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const cdp = await context.newCDPSession(page)

  // The camera scales the app by `z`, then shifts it by (tx, ty) app pixels.
  const cam = { z: 1, tx: 0, ty: 0 }
  const cur = { x: f.w * 0.6, y: f.h * 0.55, scale: 1, shown: format === 'wide', touch: format === 'tall', press: 0 }
  let tweens = []
  let frames = 0

  /** In every frame of the page: let React settle, then move each CSS animation on by one frame. */
  const stepAnimations = (dt) => {
    const seen = (globalThis.__seen ??= new WeakSet())
    for (const a of document.getAnimations()) {
      if (a.playState === 'finished') continue
      const fresh = !seen.has(a)
      seen.add(a)
      a.pause()
      a.currentTime = fresh ? dt : Number(a.currentTime ?? 0) + dt
    }
    return new Promise((r) => {
      const c = new MessageChannel()
      c.port1.onmessage = () => r()
      c.port2.postMessage(0)
    })
  }

  async function frame() {
    const t = frames * DT
    tweens = tweens.filter((tw) => {
      const p = Math.min(1, (t - tw.start) / tw.ms)
      tw.apply(p)
      return p < 1
    })
    const at = await page.evaluate((s) => window.stage.set(s), { cam, cur })
    if (cur.shown && !cur.touch) await page.mouse.move(at.x, at.y)
    await page.clock.runFor(DT)
    for (const fr of page.frames()) await fr.evaluate(stepAnimations, DT)
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
    if (!ffmpeg.stdin.write(Buffer.from(shot.data, 'base64'))) await new Promise((r) => ffmpeg.stdin.once('drain', r))
    frames++
  }

  const run = async (ms) => {
    const n = Math.round(ms / DT)
    for (let i = 0; i < n; i++) await frame()
  }
  const tween = async (ms, apply, wait = true) => {
    tweens.push({ start: frames * DT, ms, apply })
    if (wait) await run(ms)
  }
  /** An element's box in the app's own pixels. */
  const box = async (locator) => {
    const b = await locator.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    })
    return b
  }

  const stage = {
    format,
    wait: run,
    /** Let film run until `check()` is true, e.g. until a sheet is on screen. */
    async until(check, { timeout = 15000 } = {}) {
      for (let waited = 0; !(await check()); waited += DT) {
        if (waited > timeout) throw new Error('until: still false after ' + timeout + 'ms of film')
        await frame()
      }
    },
    /** Zoom the camera in on an element (or back out with `z: 1`). */
    async zoom(target, { z = 1.6, ms = 1300, wait = true, anchor } = {}) {
      const from = { ...cam }
      // The point that stays still while the rest grows; with no target, the middle of the app.
      let ox = f.w / 2
      let oy = f.h / 2
      if (target) {
        const b = await box(target)
        // Pushed outward from where the target sits, so the target comes toward the middle of the frame.
        const pull = (v, size) => size * Math.min(1, Math.max(0, 0.5 + (v / size - 0.5) * 1.35))
        ox = pull(b.x + b.width * (anchor?.x ?? 0.5), f.w)
        oy = pull(b.y + b.height * (anchor?.y ?? 0.5), f.h)
      }
      const to = { z, tx: ox * (1 - z), ty: oy * (1 - z) }
      // Scale and shift move on one curve, so every point of the app travels in a straight line.
      await tween(
        ms,
        (p) => {
          const e = easeInOut(p)
          cam.z = lerp(from.z, to.z, e)
          cam.tx = lerp(from.tx, to.tx, e)
          cam.ty = lerp(from.ty, to.ty, e)
        },
        wait,
      )
    },
    /** Glide the cursor to an element, on a slight arc. */
    async moveTo(target, { at = { x: 0.5, y: 0.5 }, ms, wait = true } = {}) {
      const b = await box(target)
      const to = { x: b.x + b.width * at.x, y: b.y + b.height * at.y }
      const from = { x: cur.x, y: cur.y }
      const dist = Math.hypot(to.x - from.x, to.y - from.y)
      const dur = ms ?? Math.min(1300, 520 + dist * 1.1)
      if (cur.touch) {
        // A finger has no path: it lands where it taps.
        cur.x = to.x
        cur.y = to.y
        return
      }
      const bend = Math.min(36, dist * 0.07)
      const nx = -(to.y - from.y) / (dist || 1)
      const ny = (to.x - from.x) / (dist || 1)
      cur.shown = true
      await tween(
        dur,
        (p) => {
          const e = easeInOut(p)
          const arc = Math.sin(Math.PI * e) * bend
          cur.x = lerp(from.x, to.x, e) + nx * arc
          cur.y = lerp(from.y, to.y, e) + ny * arc
        },
        wait,
      )
    },
    async click(target, opts) {
      if (target) await stage.moveTo(target, opts)
      if (cur.touch) {
        const at = await page.evaluate((s) => window.stage.set(s), { cam, cur })
        await page.mouse.move(at.x, at.y)
        await tween(120, (p) => ((cur.press = easeOut(p)), (cur.scale = lerp(1.3, 1, easeOut(p)))))
        await page.evaluate(([c, x, y]) => window.stage.ring(c, x, y), [cam, cur.x, cur.y])
        await page.mouse.down()
        await run(70)
        await page.mouse.up()
        await tween(260, (p) => (cur.press = 1 - easeOut(p)))
        return
      }
      await run(90)
      await tween(90, (p) => (cur.scale = lerp(1, 0.86, easeOut(p))))
      await page.evaluate(([c, x, y]) => window.stage.ring(c, x, y), [cam, cur.x, cur.y])
      await page.mouse.down()
      await run(50)
      await page.mouse.up()
      await tween(160, (p) => (cur.scale = lerp(0.86, 1, easeOut(p))))
    },
    /** Press a key (Playwright's name, e.g. `Control+j`), showing it in the pill. */
    async press(key, { label, hold = 900 } = {}) {
      const parts = label ?? key.split('+').map((k) => ({ Control: 'Ctrl', Enter: '↵ Enter', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓' })[k] ?? (k.length === 1 ? k.toUpperCase() : k))
      await page.evaluate(([p, h]) => window.stage.key(p, h), [parts, hold])
      await run(140)
      await page.keyboard.press(key)
      await run(60)
    },
    /** Type as a person does: uneven, with a breath at spaces. */
    async type(text, { cps = 15 } = {}) {
      let seed = 7
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      for (const ch of text) {
        await page.keyboard.type(ch)
        const gap = (1000 / cps) * (0.55 + rand() * 0.9) * (ch === ' ' ? 1.5 : 1)
        await run(gap)
      }
    },
    hideCursor: () => (cur.shown = false),
    /** A full-frame text card over the app: `lines` come in one after another. Take it away with `cardOff`. */
    async card({ kicker, lines, gap, ms = 2000 }) {
      await page.evaluate((c) => window.stage.card(c), { kicker, lines, gap })
      await run(ms)
    },
    async cardOff({ ms = 420, wait = true } = {}) {
      await page.evaluate(() => window.stage.cardOff())
      if (wait) await run(ms)
    },
  }

  const started = Date.now()
  await clip.run({ stage, app, page, format })
  ffmpeg.stdin.end()
  await new Promise((r) => ffmpeg.on('close', r))
  await browser.close()
  stageServer.server.close()
  const took = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`${out}: ${(frames / FPS).toFixed(1)}s of film, ${frames} frames, recorded in ${took}s`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, format = 'wide'] = process.argv.slice(2)
  if (!name) {
    console.error('usage: node scripts/social-studio/record.mjs <clip> [wide|tall]')
    process.exit(1)
  }
  const clip = (await import(pathToFileURL(join(here, 'clips', `${name}.mjs`)).href)).default
  await record({ clip, format, out: join(root, 'marketing', 'posts', name, `${format}.mp4`) })
}
