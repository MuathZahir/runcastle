/**
 * Films the launch film's app scenes: the real app on made-up data
 * (apps/web/preview/clip-launch.html), one folder of frames per scene.
 *
 *   node scripts/social-studio/launch/film.mjs <folder> [scene …]
 *
 * It needs the web dev server on port 4613 (`bunx vite --port 4613 --strictPort`
 * in apps/web). Scenes are filmed side by side, JOBS at a time (4). EVERY=20
 * rehearses: it photographs three frames a second, enough to check a script.
 * Run it with node, not bun.
 *
 * Every scene keeps its own time, in seconds from its first frame (`at`), so
 * one can be retimed and filmed again without touching the others. What is
 * said over each, and when, is in film.json; the scenes marked `drawn` there
 * are drawn in remotion/, not filmed.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { film } from '../record.mjs'

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'apps', 'web')
const { scenes: ALL } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'film.json'), 'utf8'))
const ORDER = ALL.filter((s) => !s.drawn)
/** 16:9 like the picture, and tall enough for the question to show all its answers. */
const VIEW = { w: 1440, h: 810, dsf: 16 / 9, touch: false }

const PAGEKILN = /^http:\/\/localhost:(3000|4629)\//
/** Answers pagekiln's own address and the design pass-through's with the Seats page. */
const answerPagekiln = (context) =>
  context.route(PAGEKILN, (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('.woff2')) return route.fulfill({ contentType: 'font/woff2', body: readFileSync(join(web, url.pathname)) })
    const html = readFileSync(join(web, 'preview', 'clip-launch-seats.html'), 'utf8')
    // The app before its scenario has run: the team is only you.
    const fresh = url.port === '3000' && !url.search
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fresh ? html.replace('location.search', "'scenario=fresh'") : html })
  })

/** Photographs the Seats page in a window of its own (a second page beside the app's would resize the app's window too). */
async function withCamera(page, size, shoot) {
  const studio = await page.context().browser().newContext({ viewport: size, deviceScaleFactor: 2 })
  await answerPagekiln(studio)
  const camera = await studio.newPage()
  const made = await shoot(camera)
  await studio.close()
  return made
}
const openSeats = async (camera, scenario) => {
  await camera.goto(`http://localhost:3000/settings/seats?scenario=${scenario}`)
  await camera.evaluate(() => document.fonts.ready)
}

/** The review's pictures. */
const photographs = (page) =>
  withCamera(page, { width: 860, height: 538 }, async (camera) => {
    const pictures = {}
    for (const [id, scenario] of [['full', 'every-seat-taken'], ['bought', 'every-seat-taken'], ['one-left', 'one-seat-left'], ['declined', 'card-declined']]) {
      await openSeats(camera, scenario)
      if (id === 'bought') {
        await camera.click('#buy')
        await camera.waitForTimeout(700)
      }
      pictures[id] = await camera.screenshot()
    }
    return pictures
  })

/** The size of the review's recording, and its pictures a second (RECORDING in clip-launch-data.ts). */
const REC = { width: 960, height: 600, fps: 20 }
/** The review's recording of itself: it buys a seat and invites someone, one picture after another with its cursor drawn in. */
const recording = (page) =>
  withCamera(page, { width: REC.width, height: REC.height }, async (camera) => {
    await camera.clock.install()
    await openSeats(camera, 'every-seat-taken')
    await camera.clock.pauseAt(Date.now() + 3_600_000)
    await camera.addStyleTag({ content: '*{caret-color:transparent!important}' })
    await camera.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<svg id="hand" width="26" height="26" viewBox="0 0 32 32" style="position:fixed;z-index:20;overflow:visible"><path d="M6 3.5 L6 25 L11.4 20.2 L15 28.3 L18.9 26.6 L15.3 18.6 L22.6 18.6 Z" fill="#0b0d12" stroke="#fff" stroke-width="1.9"/></svg>')
    })
    const pictures = []
    const hand = { x: 700, y: 400 }
    const shoot = async (n = 1) => {
      for (let i = 0; i < n; i++) {
        await camera.evaluate(({ x, y, dt }) => {
          document.getElementById('hand').style.translate = `${x - 5}px ${y - 3}px`
          for (const a of document.getAnimations()) {
            a.pause()
            a.currentTime = Number(a.currentTime ?? 0) + dt
          }
        }, { ...hand, dt: 1000 / REC.fps })
        pictures.push((await camera.screenshot({ type: 'jpeg', quality: 88 })).toString('base64'))
      }
    }
    const click = async (selector, frames = 9) => {
      const b = await camera.locator(selector).boundingBox()
      const [from, to] = [{ ...hand }, { x: b.x + b.width / 2, y: b.y + b.height * 0.6 }]
      for (let i = 1; i <= frames; i++) {
        const e = 1 - Math.pow(1 - i / frames, 3)
        hand.x = from.x + (to.x - from.x) * e
        hand.y = from.y + (to.y - from.y) * e
        await shoot()
      }
      await shoot(2)
      await camera.click(selector)
      await shoot(4)
    }
    await shoot(2)
    await click('#buy')
    await shoot(6)
    await click('#invite')
    for (const part of 'mia@inkwell.example'.match(/..?/g)) {
      await camera.keyboard.type(part)
      await shoot()
    }
    await click('#send', 7)
    await shoot(20)
    return pictures.map((p) => `data:image/jpeg;base64,${p}`)
  })

/** A plain video for the review's player to load: its picture is never seen (clip-launch.tsx lays the recording over it). */
function blankVideo() {
  const file = join(tmpdir(), 'launch-film-blank.webm')
  const r = spawnSync(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=white:s=${REC.width}x${REC.height}:d=1:r=10`, '-c:v', 'libvpx', file])
  if (r.status !== 0) throw new Error(`no blank video: ${r.error?.message ?? r.stderr}`)
  return readFileSync(file)
}

/** Puts pagekiln, and for the scenes that show them the review's pictures and recording, where the app asks for them. */
async function servePagekiln(page, name) {
  const context = page.context()
  await answerPagekiln(context)
  if (!['review', 'drive', 'merge'].includes(name)) return
  const [pictures, video] = [await photographs(page), blankVideo()]
  await context.route('**/launch-shots/*', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()
    return route.fulfill(file.endsWith('.webm') ? { contentType: 'video/webm', body: video } : { contentType: 'image/png', body: pictures[file.replace('.png', '')] })
  })
  if (name === 'review') await page.evaluate((all) => (window.__recording = all), await recording(page))
  // The app asked for its pictures before they were taken: ask again.
  await page.evaluate(() => document.querySelectorAll('img[src*="launch-shots"]').forEach((img) => (img.src = img.src)))
}

/**
 * A target inside the design or the drive's frame, for the cursor and the
 * camera. (`stage` reads an element's place in its own document, which for a
 * frame's element is off by the frame's place.)
 */
function inFrame(app, selector) {
  const frame = app.locator('iframe').first()
  const inner = app.frameLocator('iframe').first().locator(selector)
  const place = (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + el.clientLeft, y: r.y + el.clientTop, width: r.width, height: r.height }
  }
  return {
    async evaluate() {
      const [at, r] = [await frame.evaluate(place), await inner.evaluate(place)]
      return { ...r, x: at.x + r.x, y: at.y + r.y }
    },
    visible: () => inner.isVisible().catch(() => false),
  }
}

const start = (app) => app.evaluate(() => window.__clip.start())
const button = (app, name) => app.getByRole('button', { name, exact: true }).first()

/** Each scene: `at(s)` lets film run until second `s` of it, `look(z, cx, cy)` turns the camera to a point of the window. */
const SCENES = {
  async say({ stage, app, at, look }) {
    const composer = app.getByRole('textbox').first()
    await look(1.68, 740, 390)
    await at(0.3)
    await stage.click(composer, { at: { x: 0.34, y: 0.3 }, ms: 500 })
    await stage.wait(80)
    stage.hideCursor()
    stage.caption('typing')
    await stage.type('Add team plans: invite people, and pay per seat.', { cps: 36 })
    stage.caption(null)
    await at(2.65)
    await stage.press('Enter', { hold: 500 })
    await at(3.05)
    await look(1.5, 480, 290)
  },

  async levels({ stage, app, at, look }) {
    const levels = app.getByText('3 features created').locator('xpath=ancestor::*[.//*[@role="combobox"]][1]').getByRole('combobox')
    await look(1.95, 400, 290)
    await at(2.55)
    await stage.moveTo(levels.nth(0), { at: { x: 0.6, y: 0.6 }, ms: 800 })
    await at(5.15)
    await stage.moveTo(levels.nth(1), { at: { x: 0.6, y: 0.6 }, ms: 600 })
    await at(7.4)
    await stage.click(levels.nth(2), { at: { x: 0.6, y: 0.6 }, ms: 600 })
    await look(1.95, 420, 578)
    await at(8.9)
    await stage.click(app.getByRole('option', { name: /^Nothing/ }), { at: { x: 0.3, y: 0.5 }, ms: 700 })
    await look(1.95, 400, 330)
    await at(10.6)
    stage.hideCursor()
  },

  async ask({ stage, app, at, look }) {
    const answer = (label) => app.locator('section[aria-label="The agent\'s questions"]').getByRole('button', { name: new RegExp(label) }).first()
    await look(1.45, 742, 531)
    await start(app)
    await at(3.5)
    await stage.click(answer('Let them buy more'), { at: { x: 0.24, y: 0.5 }, ms: 900 })
    await at(6.9)
    await stage.click(answer('Owner and admins'), { at: { x: 0.24, y: 0.5 }, ms: 700 })
    await at(10.6)
    await stage.click(answer('Keep it free'), { at: { x: 0.24, y: 0.5 }, ms: 700 })
    await at(12)
    stage.hideCursor()
  },

  async design({ stage, app, at, look }) {
    const studio = (name) => inFrame(app, `.studio button:text-is("${name}")`)
    const page = studio('Cards')
    await look(1.4, 720, 300)
    await start(app)
    await at(0.9)
    await stage.click(button(app, 'Open the design Seats page'), { at: { x: 0.3, y: 0.5 }, ms: 700 })
    await look(1, 720, 405)
    await stage.until(page.visible)
    await at(3.3)
    await look(1.36, 926, 520)
    await at(4.1)
    await stage.click(page, { ms: 800 })
    await at(7.4)
    await stage.click(studio('Every seat taken'), { ms: 700 })
    await at(9.4)
    await look(1.12, 680, 448)
    await stage.click(app.locator('textarea').last(), { at: { x: 0.3, y: 0.4 }, ms: 800 })
    await stage.wait(60)
    stage.hideCursor()
    stage.caption('typing')
    await stage.type('That warning is too easy to miss. Make it red, with a Buy seats button.', { cps: 37 })
    stage.caption(null)
    await at(13.1)
    await stage.press('Enter', { hold: 500 })
    await at(14.2)
    await look(1.25, 850, 324)
    await at(15.4)
    await stage.click(button(app, 'Approve'), { ms: 900 })
    await at(17.2)
    stage.hideCursor()
  },

  async review({ stage, app, at, look }) {
    await look(1.25, 720, 330)
    await start(app)
    await at(0.95)
    await stage.click(app.getByRole('button', { name: 'Open the pictures' }), { at: { x: 0.37, y: 0.5 }, ms: 600 })
    await look(1, 720, 405)
    const dialog = app.getByRole('dialog')
    const walkthrough = dialog.getByRole('button', { name: /Walkthrough/ }).first()
    await stage.until(() => walkthrough.isVisible())
    const play = dialog.getByRole('button', { name: 'play', exact: true })
    await stage.click(walkthrough, { ms: 450 })
    await stage.until(() => play.isEnabled({ timeout: 100 }).catch(() => false))
    await stage.click(play, { ms: 400 })
    await look(1.3, 620, 350)
    await stage.wait(250)
    stage.hideCursor()
  },

  async drive({ stage, app, at, look }) {
    const landed = (name) => stage.until(() => app.evaluate((n) => window.__clip.landed === n, name))
    const pick = async (from, name) => {
      await at(from)
      await stage.click(app.locator('[data-scenario-trigger]').first(), { ms: 600 })
      await stage.wait(260)
      await stage.click(app.getByRole('option', { name: new RegExp(name) }).first(), { at: { x: 0.3, y: 0.5 }, ms: 450 })
      await landed(name)
    }
    await stage.zoom(app.locator('div:has(> ul[aria-label="Scenarios to drive"])'), { z: 1.95, at: { x: 0.5, y: 0.5 } })
    await at(0.1)
    await stage.click(button(app, 'Drive Every seat taken'), { ms: 600 })
    await look(1, 720, 405)
    await landed('Every seat taken')
    await look(1.35, 534, 300)
    await pick(3, 'One seat left')
    await pick(5.9, 'Card declined')
    // The list once more, for the line about every moment.
    const options = app.getByRole('option')
    await at(9.2)
    await stage.click(app.locator('[data-scenario-trigger]').first(), { ms: 600 })
    await at(10.3)
    for (const i of [0, 1, 2]) await stage.moveTo(options.nth(i), { at: { x: 0.35, y: 0.5 }, ms: 420 })
  },

  async merge({ stage, app, at, look }) {
    await look(1.25, 860, 330)
    await stage.click(button(app, 'Merge'), { ms: 650 })
    await at(1.05)
    await look(1.55, 720, 290)
    await stage.click(app.getByRole('dialog').getByRole('button', { name: 'Merge & ship' }), { ms: 800 })
  },

  async merged({ app, at, look }) {
    await look(1.12, 760, 380)
    await start(app)
    await at(0.7)
    await look(1.6, 500, 400)
    await at(2.75)
    await look(1.6, 990, 253)
  },
}

/** A clip as record.mjs films it, for one scene. */
const clipOf = (name, seconds) => ({
  path: () => `/preview/clip-launch.html?scene=${name}`,
  viewport: () => VIEW,
  async prepare({ app }) {
    await servePagekiln(app, name)
    if (name === 'say') await app.getByRole('textbox').first().waitFor()
    // The scene's last lines in view, as the chat settles.
    await app.waitForTimeout(1500)
  },
  async run({ stage, app }) {
    // The recorder's clock is the page's own, so the page says how far the scene is.
    const now = () => app.evaluate(() => Date.now())
    const began = await now()
    const at = async (s) => {
      const left = began + s * 1000 - (await now())
      if (left < -40) console.warn(`${name}: ${s}s is ${(-left / 1000).toFixed(2)}s behind`)
      if (left > 8) await stage.wait(left)
    }
    const look = (z, cx, cy) => stage.zoom(app.locator('body'), { z, at: { x: cx / VIEW.w, y: cy / VIEW.h } })
    await SCENES[name]({ stage, app, at, look })
    await at(seconds)
  },
})

const [folder, ...only] = process.argv.slice(2)
if (!folder) {
  console.error('usage: node scripts/social-studio/launch/film.mjs <folder> [scene …]')
  process.exit(1)
}
const queue = ORDER.filter((s) => !only.length || only.includes(s.name))
await Promise.all(
  Array.from({ length: Number(process.env.JOBS ?? 4) }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const work = join(folder, s.name)
      await film({ clip: clipOf(s.name, s.seconds), format: 'wide', work, every: Number(process.env.EVERY ?? 1) })
      // A camera set before the first frame is where the scene opens, not a move: put it before frame 0.
      const track = JSON.parse(readFileSync(join(work, 'track.json'), 'utf8'))
      track.zooms = track.zooms.map((z) => (z.f === 0 ? { ...z, f: -1 } : z))
      track.shots = [{ f: 0, touch: false, phone: null }]
      writeFileSync(join(work, 'track.json'), JSON.stringify(track))
      console.log(`${s.name}: ${track.frames} frames`)
    }
  }),
)
process.exit(0)
