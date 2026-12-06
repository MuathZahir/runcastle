#!/usr/bin/env node
/**
 * Checks the questions clip's filming page (apps/web/preview/clip-questions.html)
 * the way the recorder films it: the page's clock installed, then stopped, and
 * moved on 1/60s at a time with `page.clock.runFor`. It plays the whole story
 * at desktop size (keys) and in the phone layout (taps), asserts each step, and
 * saves a screenshot of the start, each question and the end.
 *
 *   node scripts/social-studio/check-clip-questions.mjs [wide|tall|both] [--url http://localhost:4613] [--out /tmp/clip-questions]
 *
 * Needs the web dev server running at the URL. Exits non-zero on the first failure.
 */
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : fallback
}
const which = argv.find((a) => !a.startsWith('--') && !argv[argv.indexOf(a) - 1]?.startsWith('--')) ?? 'both'
const base = flag('--url', 'http://localhost:4613')
const out = flag('--out', join(tmpdir(), 'clip-questions'))
mkdirSync(out, { recursive: true })

const SIZES = { wide: { width: 1440, height: 810 }, tall: { width: 430, height: 640 } }
const FRAME = 1000 / 60
const TYPED = 'Its title and the date'

/** The newest Chromium Playwright has cached (playwright-core's own headless shell may be absent). */
function cachedChrome() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), process.platform === 'win32' ? 'AppData/Local/ms-playwright' : process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')
  if (!existsSync(cache)) return undefined
  const dirs = readdirSync(cache)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  for (const d of dirs)
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
      const p = join(cache, d, rel)
      if (existsSync(p)) return p
    }
  return undefined
}

function check(ok, what) {
  if (!ok) throw new Error(`FAILED: ${what}`)
  console.log(`  ok  ${what}`)
}

async function story(browser, format) {
  const size = SIZES[format]
  const phone = format === 'tall'
  console.log(`\n${format} ${size.width}x${size.height}`)
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, colorScheme: 'dark', hasTouch: phone })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.clock.install({ time: new Date('2026-12-01T10:00:00') })
  await page.goto(`${base}/preview/clip-questions.html`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__clip?.ready === true, null, { timeout: 15_000 })
  await page.waitForTimeout(1000)
  // Pause at the page's own time: a node-side `Date.now()` here would jump the page's clock by however far the install time is from today.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500)

  let now = 0
  /** Let `ms` of page time pass, a frame at a time, as the recorder does. */
  const advance = async (ms) => {
    const end = now + ms
    while (now < end) {
      await page.clock.runFor(FRAME)
      await page.evaluate(() => new Promise((r) => {
        const c = new MessageChannel()
        c.port1.onmessage = () => r()
        c.port2.postMessage(0)
      }))
      now += FRAME
    }
  }
  const advanceTo = (t) => advance(Math.max(0, t - now))
  const until = async (fn, what, maxMs = 3000) => {
    const end = now + maxMs
    while (now < end) {
      if (await fn()) return check(true, what)
      await advance(FRAME * 3)
    }
    await shot('failed')
    check(false, `${what} (within ${maxMs}ms; see ${format}-failed.png)`)
  }
  const shot = (name) => page.screenshot({ path: join(out, `${format}-${name}.png`) })
  const chat = () => page.locator('main').innerText().catch(() => page.locator('body').innerText())
  /** A click on the chat column's empty right-hand margin, as a person moving the mouse away would. */
  const clickAway = async () => {
    await advance(400)
    const main = await page.locator('main').boundingBox()
    await page.mouse.click(main.x + main.width - 30, main.y + main.height / 3)
    check(await page.evaluate(() => document.activeElement === document.body), 'clicking away leaves the message box (desktop)')
  }
  const sheet = page.getByRole('region', { name: "The agent's questions" })
  const field = page.getByRole('textbox', { name: 'Your answer' })
  const sheetOpen = () => sheet.isVisible()
  const sheetSays = (text) => async () => (await sheetOpen()) && (await sheet.innerText()).includes(text)

  await shot('0-start')
  const before = (await chat()).length
  await page.evaluate(() => window.__clip.start())

  // 1. The agent works: lines keep arriving.
  await until(async () => (await chat()).includes('Notes already render to HTML'), 'first work line arrives', 1500)
  await advanceTo(2400)
  const mid = (await chat()).length
  check(mid > before, `the chat grows (${before} → ${mid} characters)`)

  // 2. "Very long notes": Enter takes the recommendation (desktop), or the accept button (phone).
  await until(sheetSays('over 200 pages'), 'question 1 sheet appears', 1500)
  await advance(600)
  await shot('1-question')
  if (phone) await sheet.getByRole('button', { name: 'Accept the recommendation' }).tap()
  else {
    check(await field.evaluate((el) => el === document.activeElement), 'the answer field has focus')
    await page.keyboard.press('Enter')
  }
  await until(async () => !(await sheetOpen()) && (await chat()).includes('Refuse over 200 pages'), 'question 1 answered with the recommendation')
  await until(async () => (await chat()).includes('Rendering works'), 'work goes on after the answer', 3000)

  // 3. "Page size": 2 then Enter (desktop), or tap the second choice (phone).
  // On desktop the answer put the focus back in the message box, and a question that arrives then waits in the
  // pill. A click on the chat's empty space takes the focus off the box, so the next question slides in by itself.
  if (!phone) await clickAway()
  await advanceTo(7800)
  await until(sheetSays('Which page size'), 'question 2 sheet appears', 1500)
  await advance(600)
  await shot('2-question')
  if (phone) await sheet.getByRole('button', { name: /^2 Always A4/ }).tap()
  else {
    await page.keyboard.type('2', { delay: 0 })
    await advance(300)
    await page.keyboard.press('Enter')
  }
  await until(async () => !(await sheetOpen()) && (await chat()).includes('Always A4'), 'question 2 answered with "Always A4"')

  // 4. "File name": the human's own words.
  if (!phone) await clickAway()
  await advanceTo(12200)
  await until(sheetSays('What should the exported file be called'), 'question 3 sheet appears', 1500)
  await advance(600)
  if (phone) await field.tap()
  for (const ch of TYPED) {
    await page.keyboard.type(ch, { delay: 0 })
    await advance(50)
  }
  await shot('3-question')
  if (phone) await sheet.getByRole('button', { name: 'Send your answer' }).tap()
  else await page.keyboard.press('Enter')
  await until(async () => !(await sheetOpen()) && (await chat()).includes(TYPED), 'question 3 answered with typed words')

  // 5. The agent finishes.
  await until(() => page.evaluate(() => window.__clip.done), 'the closing line is on screen and __clip.done is set', 8000)
  await advance(1200)
  const end = await chat()
  check(end.includes('PDF export is in, and its tests pass'), 'the closing line reads in the chat')
  for (const a of ['Refuse over 200 pages', 'Always A4', TYPED]) check(end.includes(a), `answered line in the chat: ${a}`)
  check(!(await page.getByText('Needs you').first().isVisible().catch(() => false)), 'the top bar no longer says "Needs you"')
  check(!(await page.getByRole('button', { name: /^Stop/ }).first().isVisible().catch(() => false)), 'no Stop button: the turn has ended')
  await shot('4-end')
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await context.close()
}

const executablePath = process.env.CHROME ?? cachedChrome()
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--font-render-hinting=none', '--hide-scrollbars'] })
try {
  for (const format of which === 'both' ? ['wide', 'tall'] : [which]) await story(browser, format)
  console.log(`\nall passed; screenshots in ${out}`)
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
} finally {
  await browser.close()
}
