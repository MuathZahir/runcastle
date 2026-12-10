/**
 * Serves the ping Worker's admin pages for design review, with sample numbers:
 * `/admin` (the dashboard) and `/admin/login` (sign-in). The pages are the real
 * templates the Worker serves (services/ping/src/admin-page.ts); only the data
 * and the corner "Design · states" panel are made up here.
 * Run by the feature's design server: `bun .runcastle/ping-design-server.ts`.
 */
import { buildReport, shiftDay, type PingRow } from '../scripts/ping-stats.ts'
import { renderDashboard, renderSignIn, type DashboardData, type SignInState } from '../services/ping/src/admin-page.ts'

const port = Number(process.env.RUNCASTLE_DESIGN_PORT ?? 4601)
const TODAY = '2026-12-10'

// ---------------------------------------------------------------- sample rows

/** A small seeded random, so every load shows the same sample. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

const PLATFORMS: [string, number][] = [['darwin', 0.52], ['win32', 0.3], ['linux', 0.18]]
const VERSIONS = ['0.31.2', '0.31.1', '0.31.0', '0.30.4', '0.30.2', '0.29.0', '0.28.1']

function pick<T>(r: () => number, weighted: [T, number][]): T {
  let x = r()
  for (const [v, w] of weighted) if ((x -= w) <= 0) return v
  return weighted[weighted.length - 1]![0]
}

/** Months of installs, growing slowly, with a spike from a post 12 days ago. */
function fullRows(): PingRow[] {
  const r = rng(7)
  const rows: PingRow[] = []
  let id = 0
  for (let ago = 120; ago >= 0; ago--) {
    const start = shiftDay(TODAY, -ago)
    let born = Math.round(r() * 2 + (120 - ago) / 40)
    if (ago === 12) born += 26
    if (ago === 11) born += 11
    if (ago === 10) born += 5
    for (let k = 0; k < born; k++) {
      const install = `i${id++}`
      const platform = pick(r, PLATFORMS)
      const stays = r() < 0.45
      const life = stays ? Math.floor(r() * 120) + 3 : r() < 0.4 ? 1 : 0
      const vIdx = Math.min(VERSIONS.length - 1, Math.floor(ago / 18))
      for (let d = 0; d <= Math.min(life, ago); d++) {
        if (d > 0 && r() < 0.35) continue // not every day
        const day = shiftDay(start, d)
        const v = VERSIONS[Math.max(0, vIdx - Math.floor(d / 18))]!
        rows.push({ install_id: install, day, version: v, platform })
      }
    }
  }
  return rows
}

/** The first days after launch: a handful of installs. */
function earlyRows(): PingRow[] {
  const day = (ago: number) => shiftDay(TODAY, -ago)
  const p = (id: string, ago: number, platform = 'darwin', version = '0.31.2'): PingRow => ({
    install_id: id,
    day: day(ago),
    version,
    platform,
  })
  return [p('a', 3), p('a', 2), p('a', 0), p('b', 3, 'win32'), p('c', 2, 'linux', '0.31.1'), p('c', 1, 'linux'), p('d', 1), p('e', 0, 'win32')]
}

/** Installs that pinged on each of the last `n` days. */
function activePerDay(rows: PingRow[], n: number) {
  const by = new Map<string, Set<string>>()
  for (const r of rows) (by.get(r.day) ?? by.set(r.day, new Set()).get(r.day)!).add(r.install_id)
  return Array.from({ length: n }, (_, i) => {
    const day = shiftDay(TODAY, i - n + 1)
    return { day, count: by.get(day)?.size ?? 0 }
  })
}

function newPerDay(rows: PingRow[], n: number) {
  const first = new Map<string, string>()
  for (const r of rows) {
    const f = first.get(r.install_id)
    if (!f || r.day < f) first.set(r.install_id, r.day)
  }
  const by = new Map<string, number>()
  for (const d of first.values()) by.set(d, (by.get(d) ?? 0) + 1)
  return Array.from({ length: n }, (_, i) => {
    const day = shiftDay(TODAY, i - n + 1)
    return { day, count: by.get(day) ?? 0 }
  })
}

const SAMPLES: Record<string, PingRow[]> = { full: fullRows(), early: earlyRows(), empty: [] }

/** Approved: 30 days of charts, with the actives chart. */
function dashboard(state: string): DashboardData {
  const rows = SAMPLES[state] ?? SAMPLES.full!
  const report = buildReport(rows, TODAY)
  return { ...report, newPerDay: newPerDay(rows, 30), activePerDay: activePerDay(rows, 30) }
}

const SIGN_IN: Record<string, SignInState> = {
  ask: { kind: 'ask' },
  wrong: { kind: 'wrong', triesLeft: 3 },
  locked: { kind: 'locked', minutesLeft: 12 },
  'not-set-up': { kind: 'unset' },
}

// ---------------------------------------------------------------- the panel

const PAGES = {
  '/admin': ['full', 'early', 'empty'],
  '/admin/login': Object.keys(SIGN_IN),
} as const

function panel(path: keyof typeof PAGES): string {
  const states = PAGES[path]
  return `<div id="rc-design" style="position:fixed;right:12px;bottom:12px;z-index:99;font:12px/1.4 system-ui,sans-serif;
background:#fffbe6;color:#3b3200;border:1px solid #e6d27a;border-radius:8px;padding:8px 10px;box-shadow:0 4px 16px rgb(0 0 0/.4);max-width:260px">
<div style="font-weight:600;margin-bottom:6px">Design · states</div>
<div style="display:flex;flex-wrap:wrap;gap:4px">${states
    .map((s) => `<button data-state="${s}" style="font:inherit;border:1px solid #d9c56a;border-radius:5px;padding:2px 7px;background:#fff;color:#3b3200;cursor:pointer">${s}</button>`)
    .join('')}</div>
</div>
<script>
(() => {
  const path = ${JSON.stringify(path)}
  const states = ${JSON.stringify(states)}
  let state = new URLSearchParams(location.search).get('state') || states[0]
  const panel = document.getElementById('rc-design')
  const report = () => parent.postMessage({ type: 'runcastle-design-report', state, tweaks: {} }, '*')
  const mark = () => panel.querySelectorAll('[data-state]').forEach(b => {
    const on = b.dataset.state === state
    b.style.background = on ? '#3b3200' : '#fff'; b.style.color = on ? '#fffbe6' : '#3b3200'
  })
  async function render() {
    const html = await (await fetch('/frag' + path + '?' + new URLSearchParams({ state }))).text()
    const doc = new DOMParser().parseFromString(html, 'text/html')
    document.body.replaceChildren(...doc.body.childNodes, panel)
    const u = new URL(location.href); u.searchParams.set('state', state); history.replaceState(null, '', u)
    mark(); report()
  }
  panel.addEventListener('click', e => { const b = e.target.closest('[data-state]'); if (b) { state = b.dataset.state; render() } })
  // A design page is a dead end: links and forms do nothing.
  document.addEventListener('click', e => { if (e.target.closest('a,button') && !panel.contains(e.target)) e.preventDefault() }, true)
  document.addEventListener('submit', e => e.preventDefault(), true)
  mark(); report()
})()
</script>`
}

function renderPage(path: keyof typeof PAGES, q: URLSearchParams): string {
  const state = q.get('state') ?? PAGES[path][0]
  if (path === '/admin/login') return renderSignIn(SIGN_IN[state] ?? SIGN_IN.ask!)
  return renderDashboard(dashboard(state))
}

const server = Bun.serve({
  port,
  hostname: '127.0.0.1',
  fetch(req) {
    const url = new URL(req.url)
    const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'text/html;charset=utf-8' }
    const frag = url.pathname.startsWith('/frag/')
    const path = (frag ? url.pathname.slice(5) : url.pathname).replace(/\/$/, '') || '/admin'
    if (!(path in PAGES)) return new Response('Not found', { status: 404 })
    const p = path as keyof typeof PAGES
    const html = renderPage(p, url.searchParams)
    return new Response(frag ? html : html.replace('</body>', `${panel(p)}</body>`), { headers })
  },
})

console.log(`ping admin design server on http://localhost:${server.port}/admin`)
