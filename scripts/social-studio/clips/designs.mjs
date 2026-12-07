import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

/**
 * "Designs". The point: you see a new screen before it is built, not after.
 * The agent shows it in your own app on made-up data, you walk its states, ask
 * for a change that lands in place, and approve it, and then it builds.
 *
 * A card asks the question, then the app: pagekiln's "Seats page" (part of the
 * Team plans epic), whose lead has just shown its design. The design card in
 * the chat opens the Design tab on the live Seats page; its state switcher
 * walks Seats, Inviting, Seat limit reached and No one yet; one message asks
 * for a red limit warning with a Buy seats button, which the page shows in
 * place; Approve, and the card reads Approved while the lead starts building.
 * Filmed on apps/web/preview/clip-designs.html, whose data file
 * (clip-designs-data.ts) sets when the lead's lines arrive (CHANGE_TIMELINE,
 * APPROVED_TIMELINE). The design itself is apps/web/preview/clip-seats-design.html,
 * served here on the design pass-through's port.
 *
 * Both cuts fold the sidebar (the epic stays in the header). The tall cut is the
 * desktop layout in a narrow window with a mouse, like the test drive clip;
 * there the panel floats over the chat, so the human closes it to write the
 * change and opens the design again from its card, where the change lands.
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
 * An element inside the design's frame, as the stage measures it: its box on
 * the page, not in the frame. (The stage measures an element where it sits in
 * its own document, which for a frame's element is off by the frame's place.)
 */
function inFrame(app, frame, selector) {
  const inner = app.frameLocator('iframe').first().locator(selector)
  return {
    inner,
    async evaluate() {
      const at = await frame.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { x: r.x + el.clientLeft, y: r.y + el.clientTop }
      })
      const r = await inner.evaluate((el) => {
        const b = el.getBoundingClientRect()
        return { x: b.x, y: b.y, width: b.width, height: b.height }
      })
      return { x: at.x + r.x, y: at.y + r.y, width: r.width, height: r.height }
    },
  }
}

export default {
  // The sidebar folded in both: the wide cut then has the chat and the design side by side.
  path: () => '/preview/clip-designs.html?sidebar=closed',
  /** The tall cut: the desktop layout in a narrow, tall window, filmed with the mouse. */
  viewport: (format) => (format === 'tall' ? { w: 860, h: 1180, dsf: 2, touch: false } : undefined),
  intro: [{ lines: ['Only see a new screen', "once it's fully built?"], accent: 'fully built', seconds: 2.8 }],
  /** The line above the app at each moment the run names. */
  captions: {
    shows: 'Before it builds, the agent shows you the screen.',
    real: 'In your own app, on fake data. No backend running.',
    walk: 'Walk every state in one click.',
    change: 'Ask for a change. It updates in place.',
    approve: 'Approve it, and then it builds.',
  },
  outro: { line: 'Stop babysitting your coding agents.' },
  /** The cover image: the Seats page open beside the chat. */
  cover: { caption: 'walk', after: 2.4 },
  async prepare({ app }) {
    await serveDesign()
    await app.waitForFunction(() => window.__clip?.ready)
    await app.waitForTimeout(400)
  },
  async run({ stage, app, format }) {
    const tall = format === 'tall'
    const frame = app.locator('iframe').first()
    const card = app.getByRole('button', { name: 'Open the design Seats page' }).first()
    const state = (label) => inFrame(app, frame, `#state-buttons button:text-is("${label}")`)
    const notice = inFrame(app, frame, '.notice')
    const composer = app.locator('textarea').last()
    const approve = app.getByRole('button', { name: 'Approve', exact: true })
    const closePanel = app.getByRole('button', { name: 'Close the panel' }).first()
    const approvedNote = app.getByText('The design is approved.')
    const flag = (key) => () => app.evaluate((k) => !!window.__clip[k], key)
    const framed = (selector) => () =>
      app
        .frameLocator('iframe')
        .first()
        .locator(selector)
        .isVisible()
        .catch(() => false)
    const onPage = { z: tall ? 1.35 : 1.35, at: { x: 0.5, y: 0.62 } }

    // The chat: the lead's words beside its design card.
    stage.caption('shows')
    await stage.wait(700)
    await stage.zoom(card, { z: tall ? 1.6 : 1.7, at: { x: 0.5, y: 1 } })
    await stage.wait(2400)
    await stage.zoom(null)
    await stage.wait(500)
    await stage.click(card)

    // The Design tab on the live Seats page.
    await stage.until(framed('#states'))
    await stage.wait(300)
    stage.caption('real')
    await stage.wait(700)
    await stage.zoom(frame, { z: 1.6, at: { x: 0.5, y: 0.35 } })
    await stage.wait(2400)

    // Its four states, one click each.
    stage.caption('walk')
    await stage.zoom(frame, onPage)
    await stage.wait(600)
    for (const label of ['Seats', 'Inviting', 'Seat limit reached', 'No one yet']) {
      await stage.click(state(label), { ms: 650 })
      await stage.wait(950)
    }

    // One message: the change lands in the page as the lead makes it.
    if (tall) {
      // The panel floats over the chat here: close it to write, open the design again from its card.
      await stage.zoom(null)
      await stage.wait(400)
      await stage.click(closePanel)
      await stage.wait(500)
      stage.caption('change')
      await stage.click(composer, { at: { x: 0.3, y: 0.5 } })
      // In close on the words: the whole window is small in this cut.
      await stage.zoom(composer, { z: 1.9, at: { x: 0.29, y: 0.5 } })
      await stage.wait(300)
      await stage.type('Make the limit warning red and add a Buy seats button.', { cps: 26 })
      await stage.wait(300)
      await stage.press('Enter')
      await stage.wait(500)
      await stage.zoom(null)
      await stage.wait(400)
      await stage.click(card)
      await stage.until(framed('#states'))
      await stage.wait(400)
      await stage.zoom(frame, onPage)
      await stage.click(state('Seat limit reached'), { ms: 800 })
      await stage.wait(300)
      await stage.zoom(notice, { z: 1.7, at: { x: 0.5, y: 0.5 } })
    } else {
      await stage.click(state('Seat limit reached'), { ms: 800 })
      await stage.wait(900)
      stage.caption('change')
      await stage.zoom(null)
      await stage.click(composer, { at: { x: 0.3, y: 0.5 } })
      await stage.type('Make the limit warning red and add a Buy seats button.', { cps: 26 })
      await stage.wait(300)
      await stage.press('Enter')
      await stage.wait(300)
      await stage.zoom(notice, { z: 1.8, at: { x: 0.5, y: 0.5 } })
    }
    await stage.until(framed('.notice.red'))
    await stage.until(flag('changed'))
    await stage.wait(1700)
    await stage.zoom(null)
    await stage.wait(700)

    // Approve, and the card turns Approved while the lead starts building.
    stage.caption('approve')
    await stage.click(approve)
    await stage.until(() => approvedNote.isVisible())
    await stage.wait(800)
    if (tall) {
      await stage.click(closePanel)
      await stage.wait(300)
    }
    stage.hideCursor()
    if (tall) {
      await stage.zoom(card, { z: 1.6, at: { x: 0.5, y: 0.5 } })
      await stage.wait(2200)
      // The chat has room for the lead's lines here: stay in on them as they arrive,
      // wide enough for the whole column (the card is its left two thirds).
      await stage.zoom(card, { z: 1.15, at: { x: 0.704, y: 5.16 } })
    } else {
      await stage.zoom(card, { z: 1.7, at: { x: 0.6, y: 0.5 } })
      await stage.wait(2200)
      await stage.zoom(null)
    }
    await stage.until(flag('approved'))
    await stage.wait(2200)
  },
}
