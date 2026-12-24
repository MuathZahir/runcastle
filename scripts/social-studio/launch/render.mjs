/**
 * Draws a part of the launch film with Remotion, silent.
 *
 *   node scripts/social-studio/launch/render.mjs <out.mp4>            the whole part
 *   node scripts/social-studio/launch/render.mjs <folder> 1.5 4.9 …   stills at those seconds, half size, to look over
 *
 * Run it with node, not bun. CONCURRENCY=2 keeps a small machine from running out of memory.
 */
import { createReadStream, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundle } from '@remotion/bundler'
import { ensureBrowser, openBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer'

const here = dirname(fileURLToPath(import.meta.url))
const fonts = join(here, '..', '..', '..', 'site', 'assets', 'fonts')
const [out, ...times] = process.argv.slice(2)
if (!out) {
  console.error('usage: node scripts/social-studio/launch/render.mjs <out.mp4 | folder> [seconds …]')
  process.exit(1)
}

const server = createServer((req, res) => {
  const file = join(fonts, basename(new URL(req.url, 'http://x').pathname))
  if (!existsSync(file)) return void res.writeHead(404).end()
  res.writeHead(200, { 'content-type': 'font/woff2', 'access-control-allow-origin': '*' })
  createReadStream(file).pipe(res)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

const inputProps = { base: `http://127.0.0.1:${server.address().port}` }
const started = Date.now()
await ensureBrowser()
const serveUrl = await bundle({ entryPoint: join(here, '..', 'remotion', 'index.tsx') })
const composition = await selectComposition({ serveUrl, id: 'Opening', inputProps })
if (times.length) {
  mkdirSync(out, { recursive: true })
  const browser = await openBrowser('chrome', { chromiumOptions: { gl: 'angle' } })
  for (const s of times) {
    await renderStill({ composition, serveUrl, inputProps, puppeteerInstance: browser, scale: 0.5, frame: Math.min(composition.durationInFrames - 1, Math.round(Number(s) * composition.fps)), output: join(out, `${Number(s).toFixed(2).padStart(5, '0')}.png`) })
  }
  await browser.close({ silent: true })
} else {
  mkdirSync(dirname(resolve(out)), { recursive: true })
  await renderMedia({
    composition,
    serveUrl,
    inputProps,
    codec: 'h264',
    crf: 16,
    pixelFormat: 'yuv420p',
    imageFormat: 'jpeg',
    jpegQuality: 96,
    outputLocation: out,
    chromiumOptions: { gl: 'angle' },
    ...(process.env.CONCURRENCY ? { concurrency: Number(process.env.CONCURRENCY) } : {}),
  })
}
console.log(`${out}: drawn in ${((Date.now() - started) / 1000).toFixed(0)}s`)
process.exit(0)
