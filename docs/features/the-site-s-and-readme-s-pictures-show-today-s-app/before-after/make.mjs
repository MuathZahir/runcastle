// Builds the before-and-after page: each picture on main beside its replacement on this branch.
// Usage: node make.mjs <worktree> <main-site-dir> <out-dir>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const [wt, mainSite, out] = process.argv.slice(2).map((p) => resolve(p))
const { chromium } = createRequire(join(wt, 'package.json'))('playwright-core')
mkdirSync(join(out, 'img'), { recursive: true })

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
function serve(root, port) {
  return createServer((req, res) => {
    let p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html')
    if (!existsSync(p)) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' })
    res.end(readFileSync(p))
  }).listen(port)
}
const servers = [serve(join(mainSite, 'site'), 4701), serve(join(wt, 'site'), 4702)]

const cache = join(homedir(), '.cache/ms-playwright')
const dir = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))[0]
const browser = await chromium.launch({ executablePath: join(cache, dir, 'chrome-linux64/chrome') })

const pairs = []
async function webp(page, png, width) {
  return page.evaluate(async ({ src, width }) => {
    const img = new Image()
    img.src = `data:image/png;base64,${src}`
    await img.decode()
    const w = Math.min(width, img.naturalWidth)
    const h = Math.round((img.naturalHeight * w) / img.naturalWidth)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, w, h)
    return c.toDataURL('image/webp', 0.8).split(',')[1]
  }, { src: png.toString('base64'), width })
}

try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' })
  const enc = await browser.newPage()

  // Docs pictures: each figure on main and on the branch, matched by its marker name.
  for (const doc of ['docs/', 'docs/features/', 'docs/orchestrator/']) {
    const shots = {}
    for (const [side, port] of [['before', 4701], ['after', 4702]]) {
      await page.goto(`http://localhost:${port}/${doc}`, { waitUntil: 'load' })
      await page.waitForTimeout(1200)
      const names = await page.evaluate(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT)
        const found = []
        while (walker.nextNode()) {
          const m = /^ app:([a-z-]+) $/.exec(walker.currentNode.data)
          if (!m) continue
          const fig = walker.currentNode.parentElement.closest('figure') ?? walker.currentNode.parentElement
          fig.setAttribute('data-proof', m[1])
          found.push(m[1])
        }
        return found
      })
      for (const name of names) {
        const el = page.locator(`[data-proof="${name}"]`)
        await el.scrollIntoViewIfNeeded()
        ;(shots[name] ??= {})[side] = { png: await el.locator('.doc-app').screenshot(), caption: await el.locator('figcaption').textContent().catch(() => '') }
      }
    }
    for (const [name, s] of Object.entries(shots)) {
      const files = {}
      for (const side of ['before', 'after']) {
        if (!s[side]) continue
        const f = `docs-${name}-${side}.webp`
        writeFileSync(join(out, 'img', f), Buffer.from(await webp(enc, s[side].png, 1400), 'base64'))
        files[side] = { file: f, caption: s[side].caption }
      }
      pairs.push({ where: `runcastle.dev/${doc} · "${name}" picture`, ...files })
    }
  }

  // Files: the README's screens and banner, the posts' WebPs.
  const FILES = [
    ['README · banner', 'site/assets/readme-banner.png'],
    ...['tickets', 'build', 'review', 'project-chat', 'drive', 'note', 'project'].map((n) => [`README · screens/${n}.png`, `site/assets/screens/${n}.png`]),
    ...['build', 'review', 'drive'].map((n) => [`Compare posts · posts/${n}.webp`, `site/assets/posts/${n}.webp`]),
  ]
  for (const [where, rel] of FILES) {
    const files = {}
    for (const [side, root] of [['before', mainSite], ['after', wt]]) {
      const raw = readFileSync(join(root, rel))
      const mime = rel.endsWith('.png') ? 'image/png' : 'image/webp'
      const png = await enc.evaluate(async ({ src, mime }) => {
        const img = new Image()
        img.src = `data:${mime};base64,${src}`
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.naturalWidth
        c.height = img.naturalHeight
        c.getContext('2d').drawImage(img, 0, 0)
        return c.toDataURL('image/png').split(',')[1]
      }, { src: raw.toString('base64'), mime })
      const f = `${rel.split('/').slice(-2).join('-').replace(/\.(png|webp)$/, '')}-${side}.webp`
      writeFileSync(join(out, 'img', f), Buffer.from(await webp(enc, Buffer.from(png, 'base64'), 1400), 'base64'))
      files[side] = { file: f }
    }
    pairs.push({ where, ...files })
  }

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const html = `<!doctype html><meta charset="utf-8"><title>Before and after: the site's and README's pictures</title>
<style>body{background:#0b0d12;color:#e6e8ee;font:15px/1.5 system-ui,sans-serif;margin:32px}h1{font-size:22px}
section{margin:40px 0;border-top:1px solid #2a2f3a;padding-top:16px}h2{font-size:16px;margin:0 0 12px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:20px;align-items:start}figure{margin:0}img{width:100%;border:1px solid #2a2f3a;border-radius:6px;background:#000}
figcaption{color:#9aa3b2;font-size:13px;margin-top:6px}.tag{font-weight:600;color:#cfd5df}</style>
<h1>Before (main) and after (this branch): every picture of the app on the site and in the README</h1>
${pairs.map((p) => `<section><h2>${esc(p.where)}</h2><div class="row">${['before', 'after'].map((side) => `<figure>${p[side] ? `<img src="img/${p[side].file}" loading="lazy">` : '<p>(none)</p>'}<figcaption><span class="tag">${side === 'before' ? 'Before' : 'After'}</span>${p[side]?.caption ? ` · ${esc(p[side].caption)}` : ''}</figcaption></figure>`).join('')}</div></section>`).join('\n')}`
  writeFileSync(join(out, 'index.html'), html)
  console.log(`${pairs.length} pairs`)
} finally {
  await browser.close()
  servers.forEach((s) => s.close())
}
