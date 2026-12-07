import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

/**
 * "Phone". The point: your agents need you while you are away from your desk,
 * and runcastle is on your phone over your own private link.
 *
 * A card says so, then the desktop: Settings, On your phone, Turn on, and the
 * QR code with its four steps (the link is a made-up address). Then a cut to
 * runcastle's real phone layout on pagekiln's list, continuing the designs
 * clip: "Seats page" waits on its design. A tap opens its chat, a tap on the
 * design card opens it full screen, live; one tap sets it at the phone's width
 * and Approve sends it back to the chat, where the lead starts building.
 * Filmed on apps/web/preview/clip-phone.html, which runs the app a second time
 * in a frame of a phone's size for the phone. The design itself is
 * apps/web/preview/clip-seats-design.html, served on the design pass-through's
 * port as the designs clip does.
 *
 * The tall cut is the desktop layout in a narrow window with a mouse, then the
 * phone filling the window, filmed with taps. The wide cut is the desktop
 * filling the frame, then the phone shown alone, in the composition's plain
 * phone-shaped frame (`stage.shot`, remotion/Clip.tsx).
 */

/** The design pass-through's port, as clip-designs-data.ts names it. */
const PASS_PORT = 4627
const DESIGN = join(import.meta.dirname, '../../../apps/web/preview/clip-seats-design.html')

/** Stands in for the design pass-through: every address is the Seats page. */
function serveDesign() {
  return new Promise((done) => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(readFileSync(DESIGN))
    })
    // One already up (a run before this one, still serving) does the same job.
    server.once('error', () => done())
    server.listen(PASS_PORT, () => {
      server.unref()
      done()
    })
  })
}

/**
 * An element of the phone, as the stage measures it: its box on the page. The
 * stage measures an element where it sits in its own document, and the phone
 * is a frame, placed and scaled on the page.
 */
function onPhone(app, inner) {
  const frame = app.locator('#phone')
  return {
    inner,
    async evaluate() {
      const at = await frame.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, k: r.width / el.offsetWidth }
      })
      const r = await inner.evaluate((el) => {
        const b = el.getBoundingClientRect()
        return { x: b.x, y: b.y, width: b.width, height: b.height }
      })
      return { x: at.x + r.x * at.k, y: at.y + r.y * at.k, width: r.width * at.k, height: r.height * at.k }
    },
  }
}

export default {
  path: (format) => `/preview/clip-phone.html?cut=${format}`,
  /** The tall cut: the desktop layout in a narrow, tall window, filmed with the mouse until the phone. */
  viewport: (format) => (format === 'tall' ? { w: 860, h: 1280, dsf: 2, touch: false } : undefined),
  intro: [{ lines: ['Your agents need you.', "You're not at your desk."], accent: 'need you', seconds: 2.8 }],
  /** The line above the app at each moment the run names. */
  captions: {
    turnOn: 'Turn on the private link once. Scan the code.',
    pocket: 'Every feature, in your pocket.',
    see: 'See the new screen wherever you are.',
    approve: 'Approve it, and the agent builds on.',
    own: 'Only your own devices can reach it.',
  },
  outro: { line: 'Stop babysitting your coding agents.' },
  /** The cover image: the Seats page open on the phone. */
  cover: { caption: 'see', after: 2.6 },
  async prepare({ app }) {
    await serveDesign()
    await app.waitForFunction(() => window.__clip?.ready)
    await app.getByRole('button', { name: 'Settings', exact: true }).first().click()
    await app.getByText('On your phone', { exact: true }).waitFor()
    await app.waitForTimeout(600)
  },
  async run({ stage, app, format }) {
    const tall = format === 'tall'
    const phone = app.frameLocator('#phone')
    const tap = (locator) => onPhone(app, locator)
    const section = app.getByText('On your phone', { exact: true })
    const turnOn = app.getByRole('button', { name: 'Turn on', exact: true })
    const qr = app.getByText('Install Tailscale on your phone')
    const scroller = app.locator('div.overflow-y-auto').filter({ has: section }).last()
    const rect = (l) => l.evaluate((el) => el.getBoundingClientRect().toJSON())
    /**
     * The tall cut's window is narrow: the camera fills it with the settings'
     * column, whole across, around `target` (`dy` moves the middle down).
     */
    const inColumn = async (target, dy = 0) => {
      const c = await rect(scroller)
      const t = await rect(target)
      const box = { x: c.x, y: t.y + t.height / 2 + dy, width: c.width, height: 0 }
      await stage.zoom({ evaluate: async () => box }, { z: Math.min(1.6, 860 / c.width), at: { x: 0.5, y: 0 } })
    }
    const flag = (key) => () => app.evaluate((k) => !!document.querySelector('#phone')?.contentWindow?.__clip?.[k], key)
    const row = tap(phone.getByRole('button', { name: 'Seats page', exact: true }).first())
    const card = tap(phone.getByRole('button', { name: 'Open the design Seats page' }).first())
    const narrow = tap(phone.getByRole('button', { name: 'Show at the phone’s width' }))
    const approve = tap(phone.getByRole('button', { name: 'Approve', exact: true }))
    const designDrawn = () =>
      phone
        .frameLocator('iframe')
        .first()
        .locator('#states')
        .isVisible()
        .catch(() => false)

    // The desktop: Settings, On your phone, Turn on.
    stage.caption('turnOn')
    await stage.wait(500)
    if (tall) await inColumn(turnOn, -60)
    else await stage.zoom(section, { z: 1.35, at: { x: 1.6, y: 3 } })
    await stage.wait(900)
    await stage.click(turnOn)
    await stage.until(() => qr.isVisible())
    if (!tall) {
      // The window is short: bring the link's address under the code into view.
      const from = await scroller.evaluate((el) => el.scrollTop)
      await stage.wait(250)
      for (let i = 1; i <= 30; i++) {
        const e = i / 30
        const p = e < 0.5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2
        await scroller.evaluate((el, top) => (el.scrollTop = top), from + 190 * p)
        await stage.wait(1000 / 60)
      }
    }
    stage.hideCursor()
    if (tall) await inColumn(qr, 90)
    else await stage.zoom(qr, { z: 1.45, at: { x: 0.15, y: 1.8 } })
    await stage.wait(2600)

    // The cut: runcastle's own phone layout, on the project's list.
    await stage.zoom(null)
    await app.evaluate(() => window.__clip.toPhone())
    await stage.shot({ touch: true, phone: tall ? undefined : app.locator('#phone') })
    // No zooms on the phone: its screen is narrow, and any zoom cuts its lines off at the sides.
    stage.caption('pocket')
    await stage.wait(2300)
    await stage.click(row)

    // Its chat, waiting on the design; the design full screen, live.
    await stage.until(() => card.inner.isVisible())
    await stage.wait(300)
    stage.caption('see')
    await stage.wait(1500)
    await stage.click(card)
    await stage.until(designDrawn)
    await stage.wait(700)
    await stage.click(narrow)
    await stage.wait(400)
    await stage.until(designDrawn)
    await stage.wait(2000)

    // Approve, and back in the chat the lead builds on.
    stage.caption('approve')
    await stage.wait(800)
    await stage.click(approve)
    await stage.until(() => card.inner.isVisible())
    await stage.until(flag('approved'))
    await stage.wait(1400)
    stage.caption('own')
    await stage.wait(2400)
  },
}
