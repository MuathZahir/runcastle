/**
 * "Notes". The point: spotting a bug mid-test should not stop the test. Ctrl+J
 * jots it on any screen, a pasted screenshot rides along, and later one click
 * has an agent sort every open note into the work it belongs to.
 *
 * A card asks the question, then the app: test-driving pixelpond's Buy credits
 * screen, where the $20 price wraps. Ctrl+J, the note and its screenshot, Enter,
 * then View opens the project's Notes (3 open), "Triage 3" opens a triage chat
 * whose routing card sends two notes to the Credits epic and makes the third a
 * quick feature, and "Route all 3" lands on the New screen with the routed list.
 * Filmed on apps/web/preview/clip-notes.html, whose data file
 * (clip-notes-data.ts) sets when the triage chat's lines arrive (TRIAGE_TIMELINE)
 * and when the routed features are cut (AFTER_ROUTE).
 *
 * The tall cut is the desktop layout in a narrow window, with the sidebar folded
 * and a mouse, not taps, like the test drive clip.
 */
export default {
  path: (format) => `/preview/clip-notes.html${format === 'tall' ? '?sidebar=closed' : ''}`,
  /** The tall cut: the desktop layout in a narrow, tall window, filmed with the mouse. */
  viewport: (format) => (format === 'tall' ? { w: 860, h: 1180, dsf: 2, touch: false } : undefined),
  intro: [{ lines: ['Spot a bug mid-test?', "Don't stop to explain it."], accent: "Don't stop", seconds: 2.6 }],
  /** The line above the app at each moment the run names. */
  captions: {
    press: 'Press Ctrl+J on any screen.',
    jot: 'Jot it, paste a screenshot, keep testing.',
    later: 'Later, one click sorts them all.',
    works: 'The agent works out where each one goes.',
    route: 'Each one becomes a feature, ready to build.',
  },
  outro: { line: 'Stop babysitting your coding agents.' },
  /** The cover image: the routing card, every note with where it goes. */
  cover: { caption: 'works', after: 4.2 },
  async prepare({ app }) {
    await app.waitForFunction(() => window.__clip?.ready)
    // The drive's own notes rail opens with the drive: fold it before filming, so the app has the room.
    const rail = app.getByRole('complementary', { name: 'Notes' })
    if (await rail.isVisible().catch(() => false)) await rail.getByRole('button', { name: 'Close' }).click()
    // Focus on the page, not in the driven app's frame, so Ctrl+J reaches runcastle.
    await app.locator('body').click({ position: { x: 5, y: 5 } })
    await app.waitForTimeout(600)
  },
  async run({ stage, app, format }) {
    const tall = format === 'tall'
    const field = app.locator('textarea[aria-label="what did you just notice?"]')
    const view = app.getByRole('button', { name: 'View' })
    const notes = app.locator('section[aria-label="Notes"] section[aria-label="Notes"]')
    const triage = app.getByRole('button', { name: /Triage 3/ })
    const card = app.getByRole('group', { name: 'Where this goes' })
    const routeAll = app.getByRole('button', { name: 'Route all 3' })
    const routed = app.getByRole('status', { name: /notes routed/ }).first()
    const flag = (key) => () => app.evaluate((k) => !!window.__clip[k], key)

    // The drive, with the price that wraps.
    stage.caption('press')
    await stage.zoom(app.locator('iframe').first(), { z: tall ? 1.3 : 1.4, at: { x: 0.5, y: tall ? 0.3 : 0.35 } })
    await stage.wait(1500)
    await stage.press('Control+j')
    await stage.until(() => field.isVisible())
    await stage.wait(900)

    stage.caption('jot')
    await stage.type('The $20 price wraps onto two lines', { cps: 18 })
    await stage.wait(400)
    await app.evaluate(() => window.__clip.paste())
    await stage.wait(1300)
    // Out before Enter, and the cursor already where View will be: the saved line stands 1.5s.
    await stage.zoom(null)
    await stage.moveTo(field, { at: { x: 0.96, y: 0.5 }, ms: 800 })
    await stage.press('Enter')
    await stage.until(() => view.isVisible())
    await stage.wait(650)
    await stage.click(view, { ms: 250 })

    // The project's Notes, three open, one with its picture.
    await stage.until(() => triage.isVisible())
    stage.caption('later')
    await stage.wait(700)
    await stage.zoom(notes, { z: tall ? 1.35 : 1.5, at: { x: 0.5, y: 0.3 } })
    await stage.wait(1400)
    await stage.moveTo(triage, { ms: 900 })
    await stage.wait(300)
    await stage.zoom(null)
    await stage.wait(500)
    await stage.click(triage)

    // The triage chat. Below 1100px the Notes panel lies over the chat: close it.
    stage.caption('works')
    const close = app.locator('[data-panel="true"]').getByRole('button', { name: 'Close the panel' })
    await stage.until(() => close.isVisible())
    await stage.wait(400)
    await stage.click(close, { ms: 700 })
    await stage.until(flag('proposed'))
    await stage.wait(700)
    await stage.zoom(card, { z: tall ? 1.12 : 1.45, at: { x: 0.5, y: 0.5 } })
    await stage.wait(2400)

    stage.caption('route')
    await stage.moveTo(routeAll, { ms: 1000 })
    await stage.wait(300)
    await stage.zoom(null)
    await stage.wait(500)
    await stage.click(routeAll)
    await stage.until(() => routed.isVisible())
    await stage.until(flag('cut'))
    stage.hideCursor()
    // The routed list has settled (the features are cut by now): then the camera goes in, and holds.
    await stage.wait(500)
    await stage.zoom(routed, { z: tall ? 1.5 : 1.8, at: { x: 0.5, y: 0.5 } })
    await stage.wait(3600)
  },
}
