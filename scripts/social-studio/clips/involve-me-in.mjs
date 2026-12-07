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
 * night shows in it, and is hidden on the home so the why fits on its row.
 */
const ASK = 'Plan team plans: seats, invites, a bill per seat, and rename Workspace to Team.'

export default {
  path: () => '/preview/clip-involve-me-in.html',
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

    // The ask.
    await stage.click(composer, { at: { x: 0.3, y: 0.3 }, ms: 1000 })
    await stage.wait(300)
    await stage.type(ASK, { cps: 30 })
    await stage.wait(400)
    await stage.press('Enter')
    stage.hideCursor()

    // The four features, each with its own level.
    await stage.until(() => card.isVisible())
    stage.caption('picks')
    await stage.until(flag('planned'))
    await stage.wait(300)
    await stage.zoom(card, { z: tall ? 1.3 : 1.5, at: { x: tall ? 0.5 : 0.73, y: 0.5 } })
    await stage.wait(3000)

    // One pick changed.
    stage.caption('change')
    await stage.zoom(card, { z: tall ? 1.2 : 1.3, at: { x: 0.5, y: 0.75 } })
    await stage.wait(400)
    await stage.click(invite, { ms: 1000 })
    await stage.until(() => nothingOption.isVisible())
    await stage.wait(900)
    await stage.click(nothingOption, { ms: 900 })
    await stage.wait(1600)

    // The whole epic.
    stage.caption('bed')
    await stage.zoom(null)
    await stage.wait(300)
    await stage.click(epicActions, { ms: 1100 })
    await stage.until(() => setAll.isVisible())
    await stage.wait(600)
    await stage.click(setAll, { at: { x: 0.35, y: 0.5 }, ms: 700 })
    await stage.until(() => nothingItem.isVisible())
    await stage.wait(800)
    await stage.click(nothingItem, { ms: 1000 })
    stage.hideCursor()

    // The night, sped up: Review rows in the sidebar, merges in the chat.
    await stage.wait(500)
    stage.caption('sleep')
    if (!tall) await stage.zoom(app.locator('body'), { z: 1.14, at: { x: 0.485, y: 0.4 } })
    await stage.until(flag('morning'), { timeout: 20000 })
    await stage.wait(1100)

    // The morning: one left, and why.
    stage.caption('money')
    await stage.zoom(null)
    await stage.wait(300)
    await stage.click(home, { ms: 1100 })
    await stage.until(() => waiting.isVisible())
    if (tall) {
      // At this width the sidebar squeezes the row's why: hide it.
      await stage.wait(500)
      await stage.click(app.getByRole('button', { name: 'Hide sidebar' }), { ms: 900 })
    }
    stage.hideCursor()
    await stage.wait(600)
    // In the tall cut the row is nearly as wide as the window: the camera only leans in.
    await stage.zoom(waiting, { z: tall ? 1.12 : 1.45, at: { x: 0.5, y: 0.5 } })
    await stage.wait(3600)
  },
}
