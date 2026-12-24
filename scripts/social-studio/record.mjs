/**
 * Records a demo clip of the real runcastle screens.
 *
 *   node scripts/social-studio/record.mjs <clip> [wide|tall] [--keep] [--render-only] [--cover-only] [--script=<name>]
 *
 * Run it with node, not bun (bun hangs on Chrome's pipe). Two steps:
 *
 * 1. Film. The app page is opened on its own with the page's clock stopped.
 *    Every frame the clip's script moves on by exactly 1/60s of timers and
 *    animations and a screenshot is taken, so the footage comes out the same
 *    every time, on a slow machine as on a fast one. What the script does (the
 *    cursor's path, clicks, keys, where the camera should look, captions) is
 *    written beside the frames as a track.
 * 2. Compose. Remotion (remotion/Clip.tsx) draws the finished clip from the
 *    frames and the track: backdrop, window, camera, cursor, keys, captions,
 *    the text cards before and the end card after.
 *
 * `--keep` leaves the frames on disk; without it they are deleted once the clip
 * is composed. `--render-only` composes again from kept frames, which is the
 * quick way to work on the look.
 * `--cover-only` redraws just the cover image from those frames, in seconds.
 * `--script=<name>` picks one of a clip's sets of words, and names the file after it.
 *
 * Beside each video it writes a cover image (`<size>-cover.png`) and, when the
 * machine has ffmpeg, a sheet of frames two seconds apart (`<size>-sheet.png`):
 * look at the sheet before calling a clip done.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { extname, join, normalize, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
const root = resolve(here, '../..')
const FPS = 60
const DT = 1000 / FPS

/**
 * The app's own viewport per format, and how many screen pixels each of its
 * pixels is filmed with (enough that a zoomed-in camera still shows sharp text).
 */
const FORMATS = {
  wide: { width: 1920, height: 1080, w: 1280, h: 720, dsf: 2 },
  tall: { width: 1080, height: 1920, w: 430, h: 640, dsf: 3 },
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

/**
 * Step 1: film the app into `work/frames`, and write what happened to `work/track.json`.
 * `every` rehearses: only one frame in that many is photographed, to look a script over quickly.
 */
export async function film({ clip, format, work, every = 1 }) {
  // A clip may film a format in a window of its own (`viewport`): the tall cut of
  // a screen the phone never shows is the desktop layout in a narrow window.
  const f = { ...FORMATS[format], ...(clip.viewport?.(format) ?? {}) }
  const base = process.env.BASE ?? 'http://localhost:4613'
  const own = chromium.executablePath()
  const executablePath = process.env.CHROME ?? (existsSync(own) ? undefined : cachedChrome())
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--font-render-hinting=none', '--hide-scrollbars'] })
  const context = await browser.newContext({ viewport: { width: f.w, height: f.h }, deviceScaleFactor: f.dsf, colorScheme: 'dark' })
  const page = await context.newPage()
  await page.clock.install({ time: new Date('2026-12-01T10:00:00') })
  await page.goto(base + clip.path(format), { waitUntil: 'load', timeout: 120_000 })
  await page.waitForTimeout(2500)
  // A caret that blinks on the machine's own clock would flicker in a film shot frame by frame: keep it lit.
  await page.addStyleTag({ content: '*{caret-animation:manual!important}' })
  if (clip.prepare) await clip.prepare({ app: page, page, format })
  // Stop the clock at the page's own time, so durations on screen read as they would.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500)

  rmSync(join(work, 'frames'), { recursive: true, force: true })
  mkdirSync(join(work, 'frames'), { recursive: true })
  const cdp = await context.newCDPSession(page)

  // Taps or the mouse: a clip that cuts from one screen to another may switch (`stage.shot`).
  let touch = f.touch ?? format === 'tall'
  const cur = { x: f.w * 0.62, y: f.h * 0.5, scale: 1, shown: false, press: 0 }
  const track = { fps: FPS, w: f.w, h: f.h, touch, cursor: [], clicks: [], keys: [], zooms: [], captions: [], shots: [] }
  let tweens = []
  let frames = 0

  /** In the page: let React settle, then move each CSS animation on by one frame. */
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
    if (cur.shown && !touch) await page.mouse.move(cur.x, cur.y)
    await page.clock.runFor(DT)
    // A frame the app takes away in this very moment (a design's, as it is swapped) has nothing left to step.
    for (const fr of page.frames())
      await fr.evaluate(stepAnimations, DT).catch((e) => {
        if (!/detached|destroyed/.test(String(e))) throw e
      })
    if (frames % every === 0) {
      // The clip's scale is what makes the frame full size: without it this Chrome returns one pixel per CSS pixel,
      // whatever the device scale factor, and every zoomed-in shot comes out soft.
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: f.w, height: f.h, scale: f.dsf } })
      writeFileSync(join(work, 'frames', String(frames).padStart(5, '0') + '.png'), Buffer.from(shot.data, 'base64'))
    }
    const r = (n) => Math.round(n * 10) / 10
    track.cursor.push([r(cur.x), r(cur.y), cur.shown ? r(cur.scale * 100) / 100 : 0, r(cur.press * 100) / 100])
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
  const box = (locator) =>
    locator.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    })

  /** What a clip's script films with. Times are milliseconds of film. */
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
    /**
     * Point the camera at an element, `z` times closer (or back at the whole app
     * with no target). `at` picks the point of the element that goes to the middle
     * of the picture. The move itself is drawn in the composing step, so this
     * takes no film time: wait after it if the script should pause for the move.
     */
    async zoom(target, { z = 1.5, at = { x: 0.5, y: 0.5 } } = {}) {
      if (!target) return void track.zooms.push({ f: frames, z: 1, cx: f.w / 2, cy: f.h / 2 })
      const b = await box(target)
      track.zooms.push({ f: frames, z, cx: b.x + b.width * at.x, cy: b.y + b.height * at.y })
    },
    /** Glide the cursor to an element, on a slight arc. */
    async moveTo(target, { at = { x: 0.5, y: 0.5 }, ms, wait = true } = {}) {
      const b = await box(target)
      const to = { x: b.x + b.width * at.x, y: b.y + b.height * at.y }
      if (touch) {
        // A finger has no path: it lands where it taps.
        cur.x = to.x
        cur.y = to.y
        return
      }
      const from = { x: cur.x, y: cur.y }
      const dist = Math.hypot(to.x - from.x, to.y - from.y)
      const dur = ms ?? Math.min(1300, 520 + dist * 1.1)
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
    /** Click (or, in the tall format, tap) an element. */
    async click(target, opts) {
      if (target) await stage.moveTo(target, opts)
      await page.mouse.move(cur.x, cur.y)
      if (touch) {
        cur.shown = true
        await tween(140, (p) => (cur.press = easeOut(p)))
        track.clicks.push({ f: frames, x: cur.x, y: cur.y })
        await page.mouse.down()
        await run(70)
        await page.mouse.up()
        await tween(320, (p) => (cur.press = 1 - easeOut(p)))
        cur.shown = false
        return
      }
      await run(90)
      await tween(90, (p) => (cur.scale = lerp(1, 0.84, easeOut(p))))
      track.clicks.push({ f: frames, x: cur.x, y: cur.y })
      await page.mouse.down()
      await run(50)
      await page.mouse.up()
      await tween(180, (p) => (cur.scale = lerp(0.84, 1, easeOut(p))))
    },
    /** Press a key (Playwright's name, e.g. `Control+j`), showing it as key caps. */
    async press(key, { label, hold = 950 } = {}) {
      const parts = label ?? key.split('+').map((k) => ({ Control: 'Ctrl', Enter: '↵ Enter', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓' })[k] ?? (k.length === 1 ? k.toUpperCase() : k))
      track.keys.push({ f: frames, parts, hold: Math.round(hold / DT) })
      await run(150)
      await page.keyboard.press(key)
      await run(60)
    },
    /** Type as a person does: uneven, with a breath at spaces. */
    async type(text, { cps = 15 } = {}) {
      let seed = 7
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      for (const ch of text) {
        await page.keyboard.type(ch)
        await run((1000 / cps) * (0.55 + rand() * 0.9) * (ch === ' ' ? 1.5 : 1))
      }
    },
    /** The line of words above the app from now on, until the next one (`null` clears it). */
    caption: (text) => void track.captions.push({ f: frames, text }),
    /**
     * Cut to another shot from this frame on (the phone clip cuts from the
     * desktop to the phone): `touch` films taps from here, or the mouse, and
     * `phone`, an element, is the only part of the picture the composition
     * shows, in a phone-shaped frame (remotion/Clip.tsx). The camera starts
     * the shot where the last zoom asked, with no move across the cut.
     */
    async shot({ touch: taps = touch, phone } = {}) {
      touch = taps
      cur.shown = false
      cur.press = 0
      track.shots.push({ f: frames, touch, phone: phone ? await box(phone) : null })
    },
    hideCursor: () => (cur.shown = false),
  }

  const started = Date.now()
  await clip.run({ stage, app: page, page, format })
  await browser.close()
  track.frames = frames
  writeFileSync(join(work, 'track.json'), JSON.stringify(track))
  console.log(`filmed ${(frames / FPS).toFixed(1)}s (${frames} frames) in ${((Date.now() - started) / 1000).toFixed(0)}s`)
}

const TYPES = { '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }

/** Serves the frames and the fonts to the composing step. */
function serveFiles(dirs) {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      const rel = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\]|\.\.[/\\])+/, '')
      const file = dirs.map((d) => join(d, rel)).find((p) => existsSync(p) && statSync(p).isFile())
      if (!file) return void res.writeHead(404).end()
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' })
      createReadStream(file).pipe(res)
    })
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}` }))
  })
}

/**
 * The frame of the finished clip a cover is taken from. A clip names it as a
 * moment of its film, `{ caption: '<key>', after: <seconds> }` (that long after
 * the caption comes up), or works it out itself from the clip's length.
 */
function coverFrame(cover, composition, track) {
  let frame
  if (typeof cover === 'function') frame = cover(composition)
  else {
    // `track.captions` still holds the lines' keys in `key`, see compose().
    const cap = track.captions.find((c) => c.key === cover.caption)
    if (!cap) throw new Error(`cover: the clip never calls stage.caption('${cover.caption}')`)
    frame = (composition.props.appStart ?? 0) + cap.f + (cover.after ?? 1) * FPS
  }
  return Math.max(0, Math.min(composition.durationInFrames - 1, Math.round(frame)))
}

/** A sheet of the finished clip's frames, two seconds apart, to look over in one go. Needs ffmpeg; without it the sheet is skipped. */
function sheet({ out, format, seconds }) {
  const cols = format === 'tall' ? 8 : 5
  const rows = Math.ceil(Math.ceil(seconds / 2) / cols)
  const width = format === 'tall' ? 270 : 480
  const file = out.replace(/\.mp4$/, '-sheet.png')
  const made = spawnSync(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-vf', `fps=1/2,scale=${width}:-1,tile=${cols}x${rows}`, '-frames:v', '1', file])
  if (made.error || made.status !== 0) console.warn(`no frame sheet: ffmpeg ${made.error ? 'is not on this machine' : 'failed: ' + String(made.stderr).trim()}`)
}

/** Step 2: compose the finished clip from the frames and the track, with Remotion. */
export async function compose({ clip, format, work, out, script, coverOnly = false }) {
  const { bundle } = await import('@remotion/bundler')
  const { renderMedia, renderStill, selectComposition, ensureBrowser } = await import('@remotion/renderer')
  const f = FORMATS[format]
  const track = JSON.parse(readFileSync(join(work, 'track.json'), 'utf8'))
  // A clip's words may depend on the size and on which of its scripts is asked for.
  const words = (v) => (typeof v === 'function' ? v({ format, script }) : v)
  // With a `captions` table, what the clip filmed are the moments' names, and the table gives each its line (or none).
  const lines = words(clip.captions)
  if (lines) track.captions = track.captions.map((c) => ({ ...c, key: c.text, text: lines[c.text] ?? '' }))
  const files = await serveFiles([work, join(root, 'site', 'assets', 'fonts')])
  const inputProps = {
    format,
    width: f.width,
    height: f.height,
    base: files.url,
    track,
    intro: words(clip.intro) ?? [],
    headline: words(clip.headline) ?? '',
    outro: words(clip.outro) ?? { line: '' },
  }
  const started = Date.now()
  await ensureBrowser()
  const serveUrl = await bundle({ entryPoint: join(here, 'remotion', 'index.tsx') })
  const composition = await selectComposition({ serveUrl, id: 'Clip', inputProps })
  mkdirSync(resolve(out, '..'), { recursive: true })
  if (!coverOnly) {
    await renderMedia({
      composition,
      serveUrl,
      inputProps,
      codec: 'h264',
      crf: 16,
      pixelFormat: 'yuv420p',
      imageFormat: 'jpeg',
      jpegQuality: 96,
      outputLocation: out,
      chromiumOptions: { gl: 'angle' },
      // On a small or busy machine Remotion's own pick of parallel tabs can run it out of memory: CONCURRENCY=2 is the safe setting.
      ...(process.env.CONCURRENCY ? { concurrency: Number(process.env.CONCURRENCY) } : {}),
    })
    sheet({ out, format, seconds: composition.durationInFrames / FPS })
  }
  if (clip.cover !== undefined) {
    await renderStill({ composition, serveUrl, inputProps: composition.props, frame: coverFrame(clip.cover, composition, track), output: out.replace(/\.mp4$/, '-cover.png') })
  }
  files.server.close()
  console.log(`${out}: ${(composition.durationInFrames / FPS).toFixed(1)}s, composed in ${((Date.now() - started) / 1000).toFixed(0)}s`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const flags = new Set(args.filter((a) => a.startsWith('--')))
  const script = args.find((a) => a.startsWith('--script='))?.slice('--script='.length)
  const [name, format = 'wide'] = args.filter((a) => !a.startsWith('--'))
  if (!name || !FORMATS[format]) {
    console.error('usage: node scripts/social-studio/record.mjs <clip> [wide|tall] [--keep] [--render-only] [--cover-only] [--script=<name>]')
    process.exit(1)
  }
  const clip = (await import(pathToFileURL(join(here, 'clips', `${name}.mjs`)).href)).default
  // The frames are large and only needed until the clip is composed.
  const work = join(tmpdir(), 'social-studio', name, format)
  mkdirSync(work, { recursive: true })
  const coverOnly = flags.has('--cover-only')
  const refilm = !coverOnly && !flags.has('--render-only')
  if (refilm) await film({ clip, format, work })
  await compose({ clip, format, work, script, coverOnly, out: join(root, 'marketing', 'posts', name, `${format}${script ? '-' + script : ''}.mp4`) })
  if (refilm && !flags.has('--keep')) rmSync(join(work, 'frames'), { recursive: true, force: true })
  process.exit(0)
}
