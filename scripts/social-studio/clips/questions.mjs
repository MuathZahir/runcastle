/**
 * "Questions arrive while the agent works". The point: with other tools you
 * answer one question, wait for the next, and drift off; here the questions
 * queue up while the agent keeps working, and you answer them back to back.
 *
 * Text cards state the old way, then the app: three questions pile up in the
 * message box's place ("1 of 3") and are answered with one key, one choice and
 * a few typed words, with no wait between them. Filmed on
 * apps/web/preview/clip-questions.html, whose timeline (clip-questions-data.ts
 * TIMELINE) sets when each question arrives: 1.9s, 3.5s and 5s after the start.
 */
const SCRIPTS = {
  callout: {
    intro: {
      wide: [{ lines: ['You only doomscroll X', 'because your coding agent', 'asks one question at a time.'], accent: 'doomscroll X', seconds: 4.4 }],
      tall: [{ kicker: 'Coding agents', lines: ['You only doomscroll X', 'because it asks', 'one question at a time.'], accent: 'doomscroll X', seconds: 4.4 }],
    },
    captions: {
      asks: 'Here, it sends questions as it goes.',
      queued: "Didn't wait for #1.",
      answering: 'You answer straight through.',
      done: 'Done. Never even opened X.',
    },
    outro: { line: 'Async grilling for coding agents.' },
  },
  founder: {
    intro: {
      wide: [
        { lines: ['Your X screen time', 'is just waiting on', "your agent's next question."], accent: 'X screen time', seconds: 3.8 },
        { lines: ['So we made grilling async.'], accent: 'async.', seconds: 1.8 },
      ],
      tall: [
        { kicker: 'Your X screen time', lines: ['Just waiting on', "your agent's", 'next question.'], seconds: 3.8 },
        { lines: ['So we made', 'grilling async.'], accent: 'async.', seconds: 1.8 },
      ],
    },
    captions: { asks: 'Questions arrive while it builds.', done: 'Built while you answered. Sorry, X.' },
    tallCaptions: { tall: { done: 'Built as you answered. Sorry, X.' } },
    outro: { line: 'Stop waiting between questions.' },
  },
}

export default {
  path: () => '/preview/clip-questions.html',
  /**
   * Two sets of words, from the human's script writer, until one is chosen:
   * `--script=callout` (the default) and `--script=founder`.
   */
  intro: ({ format, script }) => SCRIPTS[script ?? 'callout'].intro[format],
  captions: ({ format, script }) => ({ ...SCRIPTS[script ?? 'callout'].captions, ...SCRIPTS[script ?? 'callout'].tallCaptions?.[format] }),
  outro: ({ script }) => SCRIPTS[script ?? 'callout'].outro,
  /** The frame the cover image is taken from: the queue, mid-clip. */
  cover: ({ durationInFrames }) => durationInFrames * 0.5,
  async prepare({ app }) {
    await app.waitForFunction(() => window.__clip?.ready)
  },
  async run({ stage, app, format }) {
    const sheet = app.getByRole('region', { name: "The agent's questions" })
    const field = app.getByRole('textbox', { name: 'Your answer' })
    /** The sheet is up and its text holds `text`: a question's words, or the "1 of 3" count. */
    const shows = (text) => () => app.evaluate((t) => !!document.querySelector('section[aria-label="The agent\'s questions"]')?.textContent?.includes(t), text)
    const done = () => app.evaluate(() => !!window.__clip.done)
    const tall = format === 'tall'

    await app.evaluate(() => window.__clip.start())
    stage.caption('working')
    await stage.until(shows('over 200 pages'))
    stage.caption('asks')
    await stage.wait(250)
    if (!tall) {
      await stage.zoom(sheet, { z: 1.5, at: { x: 0.5, y: 0.2 } })
      await stage.moveTo(field, { at: { x: 0.72, y: 0.5 }, ms: 1200 })
    }
    // The other two arrive while the first is being read.
    await stage.until(shows('1 of 3'))
    stage.caption('queued')
    await stage.wait(1500)
    stage.caption('answering')
    await stage.wait(500)

    if (tall) {
      await stage.click(app.getByRole('button', { name: 'Accept the recommendation' }))
      await stage.until(shows('page size'))
      await stage.wait(1200)
      await stage.click(app.getByRole('button', { name: '2 Always A4' }))
      await stage.until(shows('be called'))
      await stage.wait(1000)
      await stage.click(field)
      await stage.wait(300)
      await stage.type('Note title and date')
      await stage.wait(450)
      await stage.click(app.getByRole('button', { name: 'Send your answer' }))
    } else {
      await stage.press('Enter')
      await stage.until(shows('page size'))
      await stage.wait(1100)
      await stage.press('2', { label: ['2'] })
      await stage.wait(400)
      await stage.press('Enter')
      await stage.until(shows('be called'))
      await stage.wait(800)
      await stage.type('Note title and date')
      await stage.wait(450)
      await stage.press('Enter')
    }
    await stage.wait(700)
    stage.caption('done')
    stage.hideCursor()
    await stage.zoom(null)
    await stage.until(done)
    await stage.wait(1500)
  },
}
