/**
 * Draws the launch film with Remotion, silent, from the scenes film.mjs filmed.
 *
 *   node scripts/social-studio/launch/render.mjs <scenes> <out.mp4>            the whole film
 *   node scripts/social-studio/launch/render.mjs <scenes> <out.mp4> 24.2-40    only those seconds of it
 *   node scripts/social-studio/launch/render.mjs <scenes> <folder> 1.5 4.9 …   stills at those seconds, half size, to look over
 *
 * Run it with node, not bun. CONCURRENCY=2 keeps a small machine from running out of memory.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundle } from '@remotion/bundler'
import { ensureBrowser, openBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer'

const here = dirname(fileURLToPath(import.meta.url))
const fonts = join(here, '..', '..', '..', 'site', 'assets', 'fonts')
const [scenes, out, ...times] = process.argv.slice(2)
if (!out) {
  console.error('usage: node scripts/social-studio/launch/render.mjs <scenes folder> <out.mp4 | folder> [seconds …]')
  process.exit(1)
}

const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  const filmed = /^\/film\/([\w-]+)\/frames\/(\d+\.png)$/.exec(path)
  const file = filmed ? join(scenes, filmed[1], 'frames', filmed[2]) : join(fonts, basename(path))
  if (!existsSync(file)) return void res.writeHead(404).end()
  res.writeHead(200, { 'content-type': filmed ? 'image/png' : 'font/woff2', 'access-control-allow-origin': '*' })
  createReadStream(file).pipe(res)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

const tracks = Object.fromEntries(
  readdirSync(scenes)
    .filter((name) => existsSync(join(scenes, name, 'track.json')))
    .map((name) => [name, JSON.parse(readFileSync(join(scenes, name, 'track.json'), 'utf8'))]),
)
const inputProps = { base: `http://127.0.0.1:${server.address().port}`, tracks }
const started = Date.now()
await ensureBrowser()
const serveUrl = await bundle({ entryPoint: join(here, '..', 'remotion', 'index.tsx') })
const composition = await selectComposition({ serveUrl, id: 'Launch', inputProps })
const last = composition.durationInFrames - 1
if (times.length && !out.endsWith('.mp4')) {
  mkdirSync(out, { recursive: true })
  const browser = await openBrowser('chrome', { chromiumOptions: { gl: 'angle' } })
  for (const s of times) {
    await renderStill({ composition, serveUrl, inputProps, puppeteerInstance: browser, scale: 0.5, frame: Math.min(last, Math.round(Number(s) * composition.fps)), output: join(out, `${Number(s).toFixed(2).padStart(5, '0')}.png`) })
  }
  await browser.close({ silent: true })
} else {
  mkdirSync(dirname(resolve(out)), { recursive: true })
  const [from, to] = times[0]?.split('-').map((s) => Math.round(Number(s) * composition.fps)) ?? []
  await renderMedia({
    composition,
    serveUrl,
    inputProps,
    codec: 'h264',
    ...(to ? { frameRange: [from, Math.min(last, to - 1)] } : {}),
    // Under the 25 MiB the site's host allows for one file, with the small text still sharp.
    crf: 22,
    x264Preset: 'slow',
    colorSpace: 'bt709',
    pixelFormat: 'yuv420p',
    imageFormat: 'jpeg',
    jpegQuality: 96,
    outputLocation: out,
    chromiumOptions: { gl: 'angle' },
    ...(process.env.CONCURRENCY ? { concurrency: Number(process.env.CONCURRENCY) } : {}),
  })
}
rmSync(serveUrl, { recursive: true, force: true })
console.log(`${out}: drawn in ${((Date.now() - started) / 1000).toFixed(0)}s`)
process.exit(0)
