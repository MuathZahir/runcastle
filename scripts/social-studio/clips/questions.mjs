/**
 * "Questions arrive while the agent works". The point: with other tools you
 * answer one question, wait for the next, and drift off; here the questions
 * are a queue: as you answer one, new ones that follow from your answer come
 * in, so you keep going with no wait until nothing is left.
 *
 * A card asks the question, then the old way is acted out in a drawn chat and
 * a drawn feed (remotion/OldWay.tsx), then the app: two questions wait in the
 * message box's place ("1 of 2"), each answer brings one more ("2 of 3",
 * "3 of 4"), and the agent says it will build once all four are answered.
 * Filmed on apps/web/preview/clip-questions.html, whose data file
 * (clip-questions-data.ts) sets when each question arrives: TIMELINE for the
 * first two, FOLLOW_UPS for the ones an answer brings.
 */
/** The first two questions, as the other agent asks them one at a time: the same ones the app's sample asks. */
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
    { lines: ['Now the same task', 'in runcastle.'], accent: 'runcastle', seconds: 2.4 },
  ],
  /** The line above the app at each moment the run names. */
  captions: {
    start: 'The agent starts working.',
    queue: 'Its questions come in a queue.',
    working: 'It keeps working while you answer.',
    more: 'Each answer brings the next question.',
    flow: 'No waiting. You keep going until none are left.',
    build: 'Then it builds. No hour lost.',
  },
  outro: { line: 'Stop babysitting your coding agents.' },
  /** The cover image: the queue after the first answer has brought a new question ("2 of 3"). */
  cover: { caption: 'more', after: 1.6 },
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

    stage.caption('start')
    await app.evaluate(() => window.__clip.start())
    await stage.until(shows('over 200 pages'))
    stage.caption('queue')
    await stage.wait(900)
    if (!tall) {
      await stage.zoom(sheet, { z: 1.5, at: { x: 0.5, y: 0.2 } })
      await stage.moveTo(field, { at: { x: 0.72, y: 0.5 }, ms: 1200 })
    }
    // The second arrives while the first is being read.
    await stage.until(shows('1 of 2'))
    await stage.wait(700)
    stage.caption('working')
    await stage.wait(2600)

    // Each of the first two answers brings a new question: the count grows as it is answered.
    if (tall) await stage.click(app.getByRole('button', { name: 'Accept the recommendation' }))
    else await stage.press('Enter')
    await stage.until(shows('page size'))
    await stage.until(shows('2 of 3'))
    stage.caption('more')
    await stage.wait(2800)
    if (tall) await stage.click(app.getByRole('button', { name: '2 Always A4' }))
    else {
      await stage.press('2', { label: ['2'] })
      await stage.wait(500)
      await stage.press('Enter')
    }
    await stage.until(shows('writer see'))
    await stage.until(shows('3 of 4'))
    await stage.wait(900)
    stage.caption('flow')
    await stage.wait(1100)
    if (tall) {
      await stage.click(field)
      await stage.wait(300)
    }
    await stage.type('A tip to split the note')
    await stage.wait(700)
    if (tall) await stage.click(app.getByRole('button', { name: 'Send your answer' }))
    else await stage.press('Enter')
    await stage.until(shows('wide tables'))
    await stage.wait(2000)
    if (tall) await stage.click(app.getByRole('button', { name: 'Accept the recommendation' }))
    else await stage.press('Enter')
    await stage.wait(600)
    stage.hideCursor()
    await stage.zoom(null)
    await stage.until(done)
    stage.caption('build')
    await stage.wait(3800)
  },
}
