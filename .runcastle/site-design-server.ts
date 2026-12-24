/**
 * Serves `site/` for design review, with caching off: a phone or browser that
 * opened a page once must never keep showing that copy after the page changes.
 * Run by the feature's design server: `bun .runcastle/site-design-server.ts`.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, normalize, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', 'site')
const port = Number(process.env.RUNCASTLE_DESIGN_PORT ?? 4600)

// Design review only, never shipped: tell runcastle's Design tab the page is
// ready, and with `?section=<name>` open the page scrolled to that section.
const designScript = `<script>
addEventListener('load', () => {
  const k = new URLSearchParams(location.search).get('section')
  const el = k && document.querySelector('[data-sec="' + k + '"]')
  if (el) el.scrollIntoView({ block: 'center' })
  parent.postMessage({ type: 'runcastle-design-report', state: null, tweaks: {} }, '*')
})
</script>`

// `/film-band` is the landing page with the film band's design switcher on it.
const filmDesign = `<script>${readFileSync(join(import.meta.dirname, 'film-band-design.js'), 'utf8')}</script>`

const server = Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(req) {
    const path = normalize(decodeURIComponent(new URL(req.url).pathname))
    const film = path === '/film-band'
    let file = join(root, film ? 'index.html' : path)
    if (!file.startsWith(root)) return new Response('Not found', { status: 404 })
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) return new Response('Not found', { status: 404 })
    const headers = { 'Cache-Control': 'no-store' }
    if (file.endsWith('.html')) {
      // A copy a browser saved before caching was off is still reused for the
      // same address: mark every stylesheet and script with its file's age, so
      // a changed one is a new address.
      const html = (await Bun.file(file).text()).replace(
        /(href|src)="(\/[^"?#]+\.(?:css|js))"/g,
        (_, attr: string, asset: string) => {
          const on = join(root, asset)
          const v = existsSync(on) ? Math.floor(statSync(on).mtimeMs) : 0
          return `${attr}="${asset}?v=${v}"`
        },
      )
      return new Response(html.replace('</body>', `${film ? filmDesign : designScript}</body>`), {
        headers: { ...headers, 'Content-Type': 'text/html;charset=utf-8' },
      })
    }
    // The film can only be seeked when the server answers byte ranges.
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') ?? '')
    if (range) {
      const size = statSync(file).size
      const from = Number(range[1])
      const to = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1)
      if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
      return new Response(Bun.file(file).slice(from, to + 1), {
        status: 206,
        headers: { ...headers, 'Content-Type': Bun.file(file).type, 'Content-Range': `bytes ${from}-${to}/${size}` },
      })
    }
    return new Response(Bun.file(file), { headers })
  },
})

console.log(`site design server on http://localhost:${server.port}/`)
