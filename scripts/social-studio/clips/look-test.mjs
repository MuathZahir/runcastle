/** A short take for judging the look: the cursor, the zoom, the key pill, the tall frame. Films the questions design page as it is. */
export default {
  headline: 'Answer while it works.',
  path: () => '/preview/pushed-questions.html?state=several',
  async prepare({ app }) {
    // The design page's own state switcher is not part of the app.
    await app.addStyleTag({ content: '[style*="z-index: 1000"]{display:none!important}' })
  },
  async run({ stage, app, format }) {
    const sheet = app.getByRole('region', { name: "The agent's questions" })
    const field = app.getByRole('textbox', { name: 'Your answer' })
    if (format === 'tall') {
      await stage.wait(1200)
      await stage.click(app.getByRole('button', { name: 'Accept the recommendation' }))
      await stage.wait(1500)
      await stage.click(field)
      await stage.wait(300)
      await stage.type('Yes, but shrink them')
      await stage.wait(400)
      await stage.click(app.getByRole('button', { name: 'Send your answer' }))
      await stage.wait(1500)
      await stage.click(app.getByRole('button', { name: /Letter/ }))
      await stage.wait(2000)
      return
    }
    await stage.wait(900)
    await stage.zoom(sheet, { z: 1.45, anchor: { x: 0.4, y: 0.5 }, wait: false })
    await stage.moveTo(field, { at: { x: 0.62, y: 0.5 } })
    await stage.wait(500)
    await stage.click()
    await stage.wait(500)
    await stage.press('Enter')
    await stage.wait(1300)
    await stage.type('Yes, but shrink them')
    await stage.wait(400)
    await stage.press('Enter')
    await stage.wait(1200)
    await stage.press('2', { label: ['2'] })
    await stage.wait(500)
    await stage.press('Enter')
    await stage.wait(900)
    await stage.zoom(null, { z: 1, ms: 1000 })
    await stage.wait(1200)
  },
}
