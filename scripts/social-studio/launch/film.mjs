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
 * said over each, and when, is in film.json.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { film } from '../record.mjs'

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'apps', 'web')
const { scenes: ORDER } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'film.json'), 'utf8'))
/** 16:9 like the picture, and tall enough for the question to show all its answers. */
const VIEW = { w: 1440, h: 810, dsf: 16 / 9, touch: false }

/** Answers pagekiln's own address and the design pass-through's with the Seats page, and the review's pictures with photographs of it. */
async function servePagekiln(page) {
  const context = page.context()
  const answer = (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('.woff2')) return route.fulfill({ contentType: 'font/woff2', body: readFileSync(join(web, url.pathname)) })
    const html = readFileSync(join(web, 'preview', 'clip-launch-seats.html'), 'utf8')
    // The app before its scenario has run: the team is only you.
    const fresh = url.port === '3000' && !url.search
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fresh ? html.replace('location.search', "'scenario=fresh'") : html })
  }
  const PAGEKILN = /^http:\/\/localhost:(3000|4629)\//
  await context.route(PAGEKILN, answer)
  // Its own context: a second page beside the app's would resize the app's window too.
  const studio = await context.browser().newContext({ viewport: { width: 860, height: 538 }, deviceScaleFactor: 2 })
  await studio.route(PAGEKILN, answer)
  const camera = await studio.newPage()
  const pictures = {}
  for (const [id, scenario] of [['full', 'every-seat-taken'], ['bought', 'every-seat-taken'], ['one-left', 'one-seat-left']]) {
    await camera.goto(`http://localhost:3000/settings/seats?scenario=${scenario}`)
    await camera.evaluate(() => document.fonts.ready)
    if (id === 'bought') {
      await camera.click('#buy')
      await camera.waitForTimeout(700)
    }
    pictures[id] = await camera.screenshot()
  }
  await studio.close()
  await context.route('**/launch-shots/*.png', (route) => route.fulfill({ contentType: 'image/png', body: pictures[/([\w-]+)\.png/.exec(route.request().url())[1]] }))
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

  async ask({ stage, app, at, look }) {
    const pick = app.getByRole('button', { name: /Let them buy more/ }).first()
    await look(1.3, 720, 380)
    await start(app)
    await at(1.9)
    await look(1.45, 742, 530)
    await at(3.6)
    await stage.moveTo(pick, { at: { x: 0.24, y: 0.5 }, ms: 900 })
    await at(4.75)
    await stage.click(null)
    await at(5.05)
    stage.hideCursor()
    await look(1.45, 742, 450)
  },

  async design({ stage, app, at, look }) {
    const page = inFrame(app, '#notice')
    await look(1.4, 720, 300)
    await start(app)
    await at(0.75)
    await stage.click(button(app, 'Open the design Seats page'), { at: { x: 0.3, y: 0.5 }, ms: 700 })
    await look(1, 720, 405)
    await stage.until(page.visible)
    await at(3.1)
    await stage.zoom(page, { z: 1.7, at: { x: 0.5, y: 0.4 } })
    await at(5)
    await look(1.25, 900, 330)
    await stage.click(button(app, 'Approve'), { ms: 900 })
    await at(6.6)
    stage.hideCursor()
  },

  async review({ stage, app, at, look }) {
    const card = app.locator('div:has(> ul[aria-label="Scenarios to drive"])')
    await look(1.25, 720, 330)
    await start(app)
    await at(1.5)
    await stage.zoom(card, { z: 1.95, at: { x: 0.5, y: 0.5 } })
    await at(3)
    await stage.click(app.getByRole('button', { name: 'Open the pictures' }), { at: { x: 0.37, y: 0.5 }, ms: 700 })
    await look(1, 720, 405)
    await at(5)
    await stage.click(app.getByRole('dialog').getByRole('button', { name: /One more seat bought/ }).first(), { at: { x: 0.4, y: 0.5 }, ms: 700 })
    await at(6.3)
    stage.hideCursor()
  },

  async drive({ stage, app, at, look }) {
    const drive = button(app, 'Drive Every seat taken')
    const notice = inFrame(app, '#notice')
    await stage.zoom(app.locator('div:has(> ul[aria-label="Scenarios to drive"])'), { z: 1.95, at: { x: 0.5, y: 0.5 } })
    await at(0.7)
    await stage.click(drive, { ms: 900 })
    await look(1, 720, 405)
    await stage.until(() => app.evaluate(() => window.__clip.landed))
    await stage.until(notice.visible)
    await at(3.9)
    await stage.zoom(app.locator('iframe').first(), { z: 1.5, at: { x: 0.52, y: 0.31 } })
    await at(4.5)
    await stage.click(inFrame(app, '#buy'), { ms: 850 })
    await at(6.4)
    await stage.moveTo(inFrame(app, '#invite'), { at: { x: 0.5, y: 0.55 }, ms: 700 })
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
    await at(1.1)
    await look(1.45, 1000, 300)
  },
}

/** A clip as record.mjs films it, for one scene. */
const clipOf = (name, seconds) => ({
  path: () => `/preview/clip-launch.html?scene=${name}`,
  viewport: () => VIEW,
  async prepare({ app }) {
    await servePagekiln(app)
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
