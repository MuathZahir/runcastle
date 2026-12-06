/**
 * "Questions arrive while the agent works". The point: with other tools you
 * answer one question, wait for the next, and drift off; here the questions
 * queue up while the agent keeps working, and you answer them back to back.
 *
 * A text card states the old way, then the app: three questions pile up in the
 * message box's place ("1 of 3") and are answered with one key, one choice and
 * a few typed words, with no wait between them. Filmed on
 * apps/web/preview/clip-questions.html, whose timeline (clip-questions-data.ts
 * TIMELINE) sets when each question arrives: 1.9s, 3.5s and 5s after the start.
 */
export default {
  headline: 'Questions queue up. You never wait.',
  path: () => '/preview/clip-questions.html',
  async prepare({ app }) {
    await app.waitForFunction(() => window.__clip?.ready)
  },
  async run({ stage, app, format }) {
    const sheet = app.getByRole('region', { name: "The agent's questions" })
    const field = app.getByRole('textbox', { name: 'Your answer' })
    /** The sheet is up and its text holds `text`: a question's words, or the "1 of 3" count. */
    const shows = (text) => () => app.evaluate((t) => !!document.querySelector('section[aria-label="The agent\'s questions"]')?.textContent?.includes(t), text)

    stage.hideCursor()
    await stage.card({ kicker: 'The usual way', lines: ['Answer one question.', 'Doomscroll while it thinks.', 'Repeat.'], ms: 2700 })
    await stage.card({ lines: ['Or never wait at all.'], ms: 1300 })
    await app.evaluate(() => window.__clip.start())
    await stage.cardOff()

    if (format === 'tall') {
      await stage.until(shows('1 of 3'))
      await stage.wait(900)
      await stage.click(app.getByRole('button', { name: 'Accept the recommendation' }))
      await stage.until(shows('page size'))
      await stage.wait(1200)
      await stage.click(app.getByRole('button', { name: '2 Always A4' }))
      await stage.until(shows('be called'))
      await stage.wait(1000)
      await stage.click(field)
      await stage.wait(300)
      await stage.type('Its title and the date')
      await stage.wait(450)
      await stage.click(app.getByRole('button', { name: 'Send your answer' }))
      await stage.until(() => app.evaluate(() => !!window.__clip.done))
      await stage.wait(1800)
      return
    }

    await stage.until(shows('over 200 pages'))
    await stage.wait(250)
    await stage.zoom(sheet, { z: 1.38, anchor: { x: 0.5, y: 1 }, wait: false })
    await stage.moveTo(field, { at: { x: 0.7, y: 0.5 }, ms: 1300 })
    // The other two arrive while the first is being read.
    await stage.until(shows('1 of 3'))
    await stage.wait(700)
    await stage.press('Enter')
    await stage.until(shows('page size'))
    await stage.wait(1100)
    await stage.press('2', { label: ['2'] })
    await stage.wait(400)
    await stage.press('Enter')
    await stage.until(shows('be called'))
    await stage.wait(800)
    await stage.type('Its title and the date')
    await stage.wait(450)
    await stage.press('Enter')
    await stage.wait(600)
    await stage.zoom(null, { z: 1 })
    await stage.until(() => app.evaluate(() => !!window.__clip.done))
    await stage.wait(1800)
  },
}
