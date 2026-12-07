/**
 * "Involve me in". The point: the agent that cuts the features decides how much
 * each one needs you, you change any pick, and a whole epic can be set to
 * Nothing so it builds, reviews and merges overnight, while anything touching
 * money still stops for you.
 *
 * A card asks the question, then the app: on pagekiln's project home you ask
 * for team plans, the orchestrator cuts four features each with its own level,
 * you set "Invite people by email" to Nothing, then the epic's "Set all 4
 * features to…" to Nothing. The night runs sped up: each feature's Review
 * worker shows in the sidebar, then a "Merged by runcastle" line lands in the
 * chat, hours back. In the morning "Charge the team per seat" needs you, and
 * the home's "Waiting on you" says why.
 * Filmed on apps/web/preview/clip-involve-me-in.html, whose data file
 * (clip-involve-me-in-data.ts) sets when the plan's lines arrive (PLAN_TIMELINE)
 * and how the night goes (NIGHT).
 *
 * The tall cut is the desktop layout in a narrow window (the phone has no "Set
 * all" menu), with a mouse, not taps. The sidebar stays open there, since the
 * night shows in it, at 232px: the widest that leaves the home's why whole on
 * its row (a longer name in the sidebar is cut short with "…" instead).
 *
 * The camera closes in on each beat. A shot is set by its zoom and its top-left
 * corner on the page, so no header row is cut through: the ask and the card's
 * rows, the level menu, the "⋯" menus, the night (in the tall cut the sidebar's
 * Review rows first, then the merge lines) and the morning's "Waiting on you",
 * with the home's "What are we building?" kept above the shot.
 */
const ASK = 'Plan team plans: seats, invites, a bill per seat, and rename Workspace to Team.'

export default {
  path: (format) => `/preview/clip-involve-me-in.html${format === 'tall' ? '?sidebar=232' : ''}`,
  /** The tall cut: the desktop layout in a narrow, tall window, filmed with the mouse. */
  viewport: (format) => (format === 'tall' ? { w: 860, h: 1180, dsf: 2, touch: false } : undefined),
  intro: [{ lines: ['Does your agent stop you', 'for every little thing?'], accent: 'every little thing', seconds: 2.6 }],
  /** The line above the app at each moment the run names. */
  captions: {
    picks: 'The agent picks how much each feature needs you.',
    change: 'Change any pick. Small things never stop you.',
    bed: 'Going to bed? Set the whole epic to Nothing.',
    sleep: 'It keeps working while you sleep.',
    money: 'It still stops for money and accounts.',
  },
  outro: { line: 'Stop babysitting your coding agents.' },
  /** The cover image: the four new features, each with the level the agent picked. */
  cover: { caption: 'picks', after: 5.2 },
  async prepare({ app }) {
    await app.getByRole('textbox').first().waitFor()
    await app.waitForTimeout(600)
  },
  async run({ stage, app, format }) {
    const tall = format === 'tall'
    const [W, H] = tall ? [860, 1180] : [1280, 720]
    const composer = app.getByRole('textbox').first()
    const card = app.getByText('4 features created').locator('xpath=ancestor::*[.//*[@role="combobox"]][1]')
    const invite = app.getByRole('combobox', { name: 'Involve me in: Result only' })
    const nothingOption = app.getByRole('option', { name: /^Nothing/ })
    const epicActions = app.getByRole('button', { name: 'Epic actions' }).last()
    const setAll = app.getByRole('menuitem', { name: /Set all 4 features to/ })
    const nothingItem = app.getByRole('menuitem', { name: /^Nothing/ })
    const home = app.getByRole('button', { name: /^New: / })
    const waiting = app.locator('section[aria-label="Waiting on you"]')
    const flag = (key) => () => app.evaluate((k) => !!window.__clip[k], key)
    const box = (locator) => locator.boundingBox()
    const body = app.locator('body')
    /** Sets the camera at zoom z on a page point, or with the shot's left or top edge at a page coordinate. */
    const view = (z, { cx, cy, left, top }) =>
      stage.zoom(body, { z, at: { x: (cx ?? left + W / z / 2) / W, y: (cy ?? top + H / z / 2) / H } })

    // The ask.
    await stage.click(composer, { at: { x: 0.3, y: 0.3 }, ms: 1000 })
    await stage.wait(300)
    await stage.type(ASK, { cps: 30 })
    await stage.wait(400)
    await stage.press('Enter')
    stage.hideCursor()

    // The four features, each with its own level: the card and the reply under
    // it, starting below the header (tall: with the ask above the card).
    await stage.until(() => card.isVisible())
    stage.caption('picks')
    await stage.until(flag('planned'))
    await stage.wait(300)
    const c = await box(card)
    const reply = await box(app.getByText('Four features in'))
    const cardX = tall ? c.x + c.width / 2 : (c.x + reply.x + reply.width) / 2
    const ask = await box(app.getByText('Plan team plans: seats').last())
    await view(tall ? 1.6 : 1.5, { cx: cardX, top: tall ? ask.y - 25 : c.y - 6 })
    await stage.wait(3000)

    // One pick changed. Wide: down to the invite row, so its menu fits; tall: the shot already holds it.
    stage.caption('change')
    if (!tall) {
      const row = await box(card.getByText('Invite people by email', { exact: true }))
      await view(1.5, { cx: cardX, top: row.y - 11 })
    }
    await stage.wait(400)
    await stage.click(invite, { ms: 1000 })
    await stage.until(() => nothingOption.isVisible())
    await stage.wait(900)
    await stage.click(nothingOption, { ms: 900 })
    await stage.wait(1600)

    // The whole epic: the header's right end and its menu (tall: with the card
    // under it whole), then (tall) back out enough for the submenu, which opens
    // to the left.
    stage.caption('bed')
    const near = tall ? 1.55 : 1.7
    await view(near, { left: W - W / near, top: 0 })
    await stage.wait(300)
    await stage.click(epicActions, { ms: 1100 })
    await stage.until(() => setAll.isVisible())
    await stage.wait(600)
    await stage.click(setAll, { at: { x: 0.35, y: 0.5 }, ms: 700 })
    await stage.until(() => nothingItem.isVisible())
    if (tall) {
      const sub = await box(app.getByRole('menu').nth(1))
      const z = Math.min(near, W / (W - sub.x + 6))
      await view(z, { left: W - W / z, top: 0 })
    }
    await stage.wait(800)
    await stage.click(nothingItem, { ms: 1000 })
    stage.hideCursor()

    // The night, sped up. Wide: the sidebar's Review rows and the chat's merge
    // lines in one shot. Tall: the sidebar first, until the first merge and the
    // next Review row, then the card and its merge lines.
    await stage.wait(300)
    stage.caption('sleep')
    if (tall) {
      await view(2.8, { left: 0, top: 108 })
      await stage.until(() => app.getByText('Merged by runcastle').first().isVisible())
      await stage.wait(1400)
      const now = await box(card)
      await view(1.58, { cx: now.x + now.width / 2, top: now.y - 9 })
    } else {
      await view(1.14, { cx: 621, cy: 288 })
    }
    await stage.until(flag('morning'), { timeout: 20000 })
    await stage.wait(1100)

    // The morning: one left, and why. The shot centres on "Waiting on you" as
    // far as it can while keeping the heading above it out.
    stage.caption('money')
    await stage.zoom(null)
    await stage.wait(300)
    await stage.click(home, { ms: 1100 })
    await stage.until(() => waiting.isVisible())
    stage.hideCursor()
    await stage.wait(600)
    const w = await box(waiting)
    const heading = await box(app.getByText('What are we building?', { exact: true }).last())
    const z = Math.min(tall ? 1.7 : 1.6, W / (w.width + 2))
    await view(z, { cx: w.x + w.width / 2, cy: Math.max(w.y + w.height / 2, heading.y + heading.height + 2 + H / z / 2) })
    await stage.wait(3600)
  },
}
