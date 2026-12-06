/**
 * "Questions arrive while the agent works": the agent keeps working while three
 * questions arrive in the message box's place and are answered in one key, one
 * choice, and a few typed words. Filmed on apps/web/preview/clip-questions.html,
 * whose timeline (clip-questions-data.ts TIMELINE) sets when each question arrives:
 * 2.6s, 7.8s and 12.2s after the start.
 */
export default {
  headline: 'Answer in one key. Back to doomscrolling.',
  path: () => '/preview/clip-questions.html',
  async prepare({ app }) {
    await app.waitForFunction(() => window.__clip?.ready)
  },
  async run({ stage, app, format }) {
    const sheet = app.getByRole('region', { name: "The agent's questions" })
    const field = app.getByRole('textbox', { name: 'Your answer' })
    // After an answer the app puts the focus in the message box, and a question that
    // arrives then waits in a pill. A person reading the chat has no focus there.
    const lookAway = () => app.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
    await stage.wait(500)
    await app.evaluate(() => window.__clip.start())

    if (format === 'tall') {
      await stage.wait(4400)
      await stage.click(app.getByRole('button', { name: 'Accept the recommendation' }))
      await stage.wait(4600)
      await stage.click(app.getByRole('button', { name: '2 Always A4' }))
      await stage.wait(3800)
      await stage.click(field)
      await stage.wait(300)
      await stage.type('Its title and the date')
      await stage.wait(450)
      await stage.click(app.getByRole('button', { name: 'Send your answer' }))
      await stage.wait(6200)
      return
    }

    /** The sheet is up on the question with this title, and its field has the focus. */
    const asked = (title) => () =>
      app.evaluate((t) => !!document.querySelector('section[aria-label="The agent\'s questions"] h3')?.textContent?.includes(t) && document.activeElement?.getAttribute('aria-label') === 'Your answer', title)
    const READ = 1500

    await stage.until(asked('over 200 pages'))
    await stage.wait(300)
    await stage.zoom(sheet, { z: 1.38, anchor: { x: 0.5, y: 1 }, wait: false })
    await stage.moveTo(field, { at: { x: 0.7, y: 0.5 } })
    await stage.wait(READ - 900)
    await stage.press('Enter')
    await lookAway()
    await stage.until(asked('page size'))
    await stage.wait(READ)
    await stage.press('2', { label: ['2'] })
    await stage.wait(450)
    await stage.press('Enter')
    await lookAway()
    await stage.until(asked('be called'))
    await stage.wait(READ - 500)
    await stage.type('Its title and the date')
    await stage.wait(450)
    await stage.press('Enter')
    await stage.wait(500)
    await stage.zoom(null, { z: 1, ms: 1100 })
    await stage.until(() => app.evaluate(() => !!window.__clip.done))
    await stage.wait(1800)
  },
}
