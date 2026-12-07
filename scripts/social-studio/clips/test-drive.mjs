/**
 * "Test drive in a named state". The point: with other tools, checking a change
 * means making its state by hand (here a subscription a month old whose
 * renewal failed: sign up, subscribe with a test card, swap in a card that
 * fails and fast-forward the payment provider's test clock) before you can
 * even look; here the agent tests its own work, and its review package hands
 * you ready-made states, each one click away.
 *
 * A card asks the question, then the old way is acted out on a drawn chat, a
 * drawn made-up app and a drawn made-up payment dashboard
 * (remotion/OldWayTestDrive.tsx), then the app: the review finishes, the lead
 * shows its package (recording, pictures, three scenarios), the feature turns
 * Ready to test, and "Drive this" on "Renewal declined" opens pagekiln a month
 * into Pro, on its "Your payment didn't go through" screen.
 * Filmed on apps/web/preview/clip-test-drive.html, whose data file
 * (clip-renewal-data.ts) sets when each line arrives (TIMELINE) and how long
 * the drive takes to land (DRIVE_STEPS).
 *
 * The tall cut is the desktop layout in a narrow window (the phone never opens
 * a drive), with the sidebar folded and a mouse, not taps.
 */
const OLD_WAY = {
  scene: 'old-way-test-drive',
  ask: 'When a renewal payment fails, ask the user to update their card.',
  done: 'Done! A failed renewal now shows an Update your card screen.',
  email: 'test+7@example.com',
  plan: 'Pro',
  price: '$12 / month',
  from: 'Mar 3',
  to: 'Apr 3',
  later: '20 minutes later',
  captions: {
    done: "Your agent says it's done.",
    account: 'To check it, you need a subscription a month old.',
    fake: 'So you fake a card, then fast-forward a month.',
    broken: "And it's broken.",
  },
}

export default {
  path: (format) => `/preview/clip-test-drive.html${format === 'tall' ? '?sidebar=closed' : ''}`,
  /** The tall cut: the desktop layout in a narrow, tall window, filmed with the mouse. */
  viewport: (format) => (format === 'tall' ? { w: 860, h: 1180, dsf: 2, touch: false } : undefined),
  intro: [
    { lines: ['Tired of clicking for 20 minutes', 'to test one change?'], accent: '20 minutes', seconds: 2.8 },
    OLD_WAY,
    { lines: ['Now the same check', 'in runcastle.'], accent: 'runcastle', seconds: 2.4 },
  ],
  /** The line above the app at each moment the run names. */
  captions: {
    tests: 'The agent tests its own work first.',
    states: 'Then hands you ready-made test states.',
    click: "One click, and you're there.",
    nosetup: 'No setup. No 20 minutes.',
  },
  outro: { line: 'Stop babysitting your coding agents.' },
  /** The cover image: the package with its three scenarios. */
  cover: { caption: 'states', after: 1.6 },
  async prepare({ app }) {
    await app.waitForFunction(() => window.__clip?.ready)
  },
  async run({ stage, app, format }) {
    const tall = format === 'tall'
    const scenarios = app.getByRole('list', { name: 'Scenarios to drive' })
    const card = app.locator('div:has(> ul[aria-label="Scenarios to drive"])')
    const drive = app.getByRole('button', { name: 'Drive Renewal declined' })
    const shows = (text) => () => app.evaluate((t) => document.body.innerText.includes(t), text)
    const flag = (key) => () => app.evaluate((k) => !!window.__clip[k], key)

    await app.evaluate(() => window.__clip.start())
    // The caption is up while the review's result arrives, so the opening has words too.
    await stage.wait(500)
    stage.caption('tests')
    await stage.until(flag('done'))
    await stage.wait(900)
    await stage.zoom(card, { z: tall ? 1.35 : 1.6, at: { x: 0.5, y: 0.3 } })
    await stage.wait(2600)

    stage.caption('states')
    await stage.zoom(scenarios, { z: tall ? 1.5 : 1.8, at: { x: 0.5, y: 0.5 } })
    await stage.moveTo(drive, { ms: 1400 })
    await stage.wait(2200)

    stage.caption('click')
    // Out before the click, so the camera is still when the drive view appears.
    await stage.zoom(null)
    await stage.wait(500)
    await stage.click(drive)
    // In the narrow window the notes rail covers the app: fold it while the scenario sets up.
    if (tall) {
      const notes = app.getByRole('complementary', { name: 'Notes' })
      await stage.until(() => notes.isVisible())
      await stage.wait(300)
      await stage.click(notes.getByRole('button', { name: 'Close' }))
    }
    await stage.until(shows('Running Renewal declined'))
    await stage.wait(900)
    await stage.until(flag('landed'))
    await stage.wait(1000)
    stage.hideCursor()
    stage.caption('nosetup')
    await stage.wait(400)
    await stage.zoom(app.locator('iframe').first(), { z: tall ? 1.3 : 1.5, at: { x: 0.5, y: 0.25 } })
    await stage.wait(3400)
  },
}
