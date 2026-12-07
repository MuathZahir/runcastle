/**
 * "Questions arrive while the agent works". The point: with other tools you
 * answer one question, wait for the next, and drift off; here the questions
 * queue up while the agent keeps working, and you answer them back to back.
 *
 * A card asks the question, then the old way is acted out in a drawn chat and
 * a drawn feed (remotion/OldWay.tsx), then the app: three questions pile up in
 * the message box's place ("1 of 3") and are answered with one key, one choice
 * and a few typed words, with no wait between them, and the agent says it will
 * build. Filmed on apps/web/preview/clip-questions.html, whose timeline
 * (clip-questions-data.ts TIMELINE) sets when each question arrives: 1.9s,
 * 3.5s and 5s after the start.
 */
/** The three questions, as the other agent asks them one at a time: the same ones the app's sample asks. */
const OLD_WAY = {
  scene: 'old-way',
  rounds: [
    { question: 'What should happen when a note is over 200 pages?', answer: 'Refuse it' },
    { question: 'Which page size should the PDF use?', answer: 'Always A4' },
  ],
  later: '1 hour later',
  posts: [
    'my agent has been "thinking" for 20 minutes',
    '',
    'new framework just dropped. again.',
    'day 47 of saying I will go outside',
    '',
    'hot take: the best code is the code you deleted',
    'is it too late to become a farmer',
    '',
  ],
  captions: {
    asks: 'Your agent asks one question.',
    scrolls: 'It thinks. You scroll.',
    back: 'You come back to the next one.',
    again: 'And scroll again.',
  },
}

export default {
  path: () => '/preview/clip-questions.html',
  intro: [
    { lines: ['Tired of doomscrolling', 'between every question?'], accent: 'doomscrolling', seconds: 2.6 },
    OLD_WAY,
  ],
  /** The line above the app at each moment the run names. */
  captions: {
    queue: 'In runcastle, the questions queue up.',
    working: 'The agent keeps working. Nobody waits.',
    answer: 'Answer them all in one go.',
    build: 'Then it builds. No hour lost.',
  },
  outro: { line: 'Stop wasting hours doomscrolling.' },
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
    await stage.until(shows('over 200 pages'))
    stage.caption('queue')
    await stage.wait(250)
    if (!tall) {
      await stage.zoom(sheet, { z: 1.5, at: { x: 0.5, y: 0.2 } })
      await stage.moveTo(field, { at: { x: 0.72, y: 0.5 }, ms: 1200 })
    }
    // The other two arrive while the first is being read.
    await stage.until(shows('1 of 3'))
    await stage.wait(300)
    stage.caption('working')
    await stage.wait(1900)
    stage.caption('answer')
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
    await stage.wait(600)
    stage.hideCursor()
    await stage.zoom(null)
    await stage.until(done)
    stage.caption('build')
    await stage.wait(3200)
  },
}
