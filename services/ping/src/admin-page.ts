/**
 * The admin dashboard's two pages, as plain HTML strings: the sign-in page and
 * the dashboard itself. Pure: no IO, no Worker APIs, so the design server and
 * the tests render them with sample numbers exactly as the Worker serves them.
 *
 * Each page is one self-contained response: inline styles, no scripts, no
 * fonts, no images. The charts are inline SVG drawn here.
 */

export interface Count {
  name: string
  count: number
}

export interface DayCount {
  day: string // YYYY-MM-DD, UTC
  count: number
}

/** The numbers the dashboard shows. Its fields match the terminal report's. */
export interface DashboardData {
  today: string
  installs: number
  active: { today: number; d7: number; d30: number }
  newPerDay: DayCount[]
  /** Installs that pinged on each day; null hides the chart. */
  activePerDay: DayCount[] | null
  retention: {
    d1: { eligible: number; returned: number }
    d7: { eligible: number; returned: number }
  }
  platforms: Count[]
  versions: Count[]
}

export type SignInState =
  | { kind: 'ask' }
  | { kind: 'wrong'; triesLeft: number }
  | { kind: 'locked'; minutesLeft: number }
  | { kind: 'unset' }

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const fmt = (n: number) => n.toLocaleString('en-US')

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "10 Dec" from "2026-12-10". */
function shortDay(day: string): string {
  const [, m, d] = day.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`
}

const STYLE = `
:root{color-scheme:dark;
--canvas:#0a0c11;--surface:#10131a;--raised:#161a24;--inset:#0c0e14;
--border:#222837;--border-subtle:rgb(200 215 255/.06);--border-strong:#333a4d;
--text:#eceef4;--text-2:#a2a8b9;--text-3:#8a91a5;
--accent:#4f8ef7;--accent-text:#7aaafa;--accent-subtle:#16213a;
--success:#46b67a;--warning:#e2a53b;--danger:#f06363;--danger-subtle:#2a1515;
--primary:#eceef4;--on-primary:#0a0c11;
--sans:'Segoe UI Variable',system-ui,-apple-system,'Helvetica Neue',sans-serif;
--mono:ui-monospace,'SF Mono','Cascadia Code',Consolas,monospace}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--canvas);color:var(--text);font:14px/1.5 var(--sans);-webkit-font-smoothing:antialiased}
a{color:var(--accent-text);text-decoration:none}
a:hover{text-decoration:underline}
.num{font-family:var(--mono);font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.muted{color:var(--text-3)}
`

function page(title: string, extraStyle: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#0a0c11">
<title>${esc(title)}</title>
<style>${STYLE}${extraStyle}</style>
</head>
<body>
${body}
</body>
</html>`
}

const MARK = `<svg class="mark" viewBox="6 6 20 20" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M6.4 25.2 V6.8 H11.2 V10.8 H13.6 V6.8 H18.4 V10.8 H20.8 V6.8 H25.6 V25.2 H6.4 Z M13.2 14 L20.4 18 L13.2 22 Z" fill="currentColor"/></svg>`

// ---------------------------------------------------------------- sign-in page

const SIGN_IN_STYLE = `
body{display:flex;justify-content:center;padding:max(48px,14vh) 20px 32px}
.card{width:100%;max-width:340px}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;margin-bottom:28px}
.mark{width:18px;height:18px;color:var(--text)}
.brand span{color:var(--text-3);font-weight:400}
h1{font-size:22px;line-height:1.25;font-weight:600;margin:0 0 6px;letter-spacing:-.01em}
p{margin:0;color:var(--text-2)}
form{margin-top:24px;display:grid;gap:12px}
label{font-size:13px;color:var(--text-2)}
input{width:100%;height:44px;padding:0 12px;border-radius:6px;border:1px solid var(--border-strong);
background:var(--inset);color:var(--text);font:16px var(--sans);outline:none}
input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-subtle)}
input:disabled{opacity:.5}
.field{display:grid;gap:6px}
.wrong input{border-color:var(--danger)}
button{height:44px;border:0;border-radius:6px;background:var(--primary);color:var(--on-primary);
font:600 15px var(--sans);cursor:pointer}
button:disabled{opacity:.4;cursor:default}
.note{font-size:13px;padding:10px 12px;border-radius:6px;line-height:1.45}
.note.error{background:var(--danger-subtle);color:#f8a5a5}
.note.wait{background:var(--raised);color:var(--text-2);border:1px solid var(--border)}
.foot{margin-top:28px;font-size:12px;color:var(--text-3)}
`

export function renderSignIn(state: SignInState): string {
  let body: string
  if (state.kind === 'unset') {
    body = `
<h1>Not set up yet</h1>
<p>This page is locked until it is set up.</p>`
  } else {
    const locked = state.kind === 'locked'
    const note =
      state.kind === 'wrong'
        ? `<div class="note error" role="alert">Wrong password. ${
            state.triesLeft === 1 ? '1 more try' : `${state.triesLeft} more tries`
          } before a 15‑minute wait.</div>`
        : locked
          ? `<div class="note wait" role="alert">Too many wrong tries. Try again in ${
              state.minutesLeft === 1 ? '1 minute' : `${state.minutesLeft} minutes`
            }.</div>`
          : ''
    body = `
<h1>Sign in</h1>
<p>Usage numbers for runcastle. Only you can see them.</p>
<form method="post" action="/admin/login"${state.kind === 'wrong' ? ' class="wrong"' : ''}>
  <input type="hidden" name="username" value="admin" autocomplete="username">
  <div class="field">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required${
      locked ? ' disabled' : ' autofocus'
    }>
  </div>
  ${note}
  <button type="submit"${locked ? ' disabled' : ''}>Sign in</button>
</form>
<p class="foot">This device stays signed in for a year.</p>`
  }
  return page(
    'runcastle usage',
    SIGN_IN_STYLE,
    `<main class="card">
<div class="brand">${MARK}runcastle <span>usage</span></div>${body}
</main>`,
  )
}

// ---------------------------------------------------------------- dashboard

const DASH_STYLE = `
.wrap{max-width:1040px;margin:0 auto;padding:20px 16px 48px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px}
.mark{width:18px;height:18px}
.brand span{color:var(--text-3);font-weight:400}
.out{font-size:13px;color:var(--text-3)}
.asof{font-size:13px;color:var(--text-3);margin:0 0 20px}
.grid{display:grid;gap:12px}
.figures{grid-template-columns:repeat(2,1fr)}
.panel{background:var(--surface);border:1px solid var(--border-subtle);border-radius:10px;padding:14px 16px}
.label{font-size:13px;color:var(--text-2);margin:0}
.big{font-size:30px;line-height:1.15;font-weight:600;margin-top:6px}
.sub{font-size:12px;color:var(--text-3);margin-top:2px}
h2{font-size:13px;font-weight:600;color:var(--text-2);margin:0;text-transform:none}
.head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px}
.head .num{font-size:13px;color:var(--text-2)}
.chart{position:relative;padding-top:18px}
.chart svg{display:block;width:100%;height:120px}
.yaxis{position:absolute;top:0;left:0;font-size:11px;line-height:14px;color:var(--text-3)}
.xaxis{display:flex;justify-content:space-between;font-size:11px;color:var(--text-3);margin-top:6px}
.bar{fill:var(--accent);opacity:.55}
.bar.today{opacity:1}
.line{fill:none;stroke:var(--success);stroke-width:2;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.area{fill:var(--success);opacity:.12}
.base{stroke:var(--border-strong);stroke-width:1;vector-effect:non-scaling-stroke}
.top{stroke:var(--border);stroke-width:1;stroke-dasharray:3 3;vector-effect:non-scaling-stroke}
.ret .big{display:flex;align-items:baseline;gap:8px}
.def{font-size:12px;color:var(--text-3);margin:10px 0 0;line-height:1.45}
.rows{display:grid;gap:10px}
.row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:baseline;font-size:13px}
.row .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .num{color:var(--text-2)}
.track{grid-column:1/-1;height:4px;border-radius:2px;background:var(--raised);overflow:hidden}
.track i{display:block;height:100%;background:var(--accent);border-radius:2px}
.empty{font-size:13px;color:var(--text-3);margin:0}
.notice{background:var(--accent-subtle);color:var(--accent-text);border-radius:10px;padding:12px 16px;font-size:13px}
footer{margin-top:24px;font-size:12px;color:var(--text-3);line-height:1.5}
footer code{font-family:var(--mono);font-size:11.5px;color:var(--text-2)}
.section{margin-top:12px}
.two{grid-template-columns:1fr}
.pair{grid-template-columns:1fr 1fr}
@media (min-width:720px){
 .wrap{padding:32px 32px 64px}
 .figures{grid-template-columns:repeat(4,1fr)}
 .two{grid-template-columns:1fr 1fr}
 .chart svg{height:150px}
}
`

function pct(returned: number, eligible: number): string {
  return eligible === 0 ? '–' : `${Math.round((returned / eligible) * 100)}%`
}

function figure(label: string, value: number, sub: string, lead = false): string {
  return `<div class="panel${lead ? ' lead' : ''}"><p class="label">${label}</p><div class="big num">${fmt(
    value,
  )}</div><div class="sub">${sub}</div></div>`
}

function retention(label: string, days: number, r: { eligible: number; returned: number }): string {
  const sub =
    r.eligible === 0
      ? `No install is ${days === 1 ? 'a day' : `${days} days`} old yet`
      : `${fmt(r.returned)} of ${fmt(r.eligible)} installs came back`
  return `<div class="panel ret"><p class="label">${label}</p><div class="big num">${pct(
    r.returned,
    r.eligible,
  )}</div><div class="sub">${sub}</div></div>`
}

/** Bars, one per day, today's at full strength. Hover or tap a bar for its day. */
function barChart(days: DayCount[]): string {
  const n = days.length
  const max = Math.max(1, ...days.map((d) => d.count))
  const step = 10
  const w = step * n
  const gap = n > 45 ? 1.5 : 3
  const bars = days
    .map((d, i) => {
      const h = d.count === 0 ? 0 : Math.max(1.5, (d.count / max) * 96)
      return `<rect class="bar${i === n - 1 ? ' today' : ''}" x="${i * step + gap / 2}" y="${100 - h}" width="${
        step - gap
      }" height="${h}"><title>${shortDay(d.day)}: ${d.count}</title></rect>`
    })
    .join('')
  return chartFrame(w, `${bars}<line class="base" x1="0" y1="100" x2="${w}" y2="100"/>`, max, days)
}

/** A line with a soft fill under it. */
function lineChart(days: DayCount[]): string {
  const n = days.length
  const max = Math.max(1, ...days.map((d) => d.count))
  const step = 10
  const w = step * n
  const pts = days.map((d, i) => `${i * step + step / 2},${100 - (d.count / max) * 96}`)
  const area = `M${step / 2},100L${pts.join('L')}L${(n - 1) * step + step / 2},100Z`
  const dots = days
    .map(
      (d, i) =>
        `<rect x="${i * step}" y="0" width="${step}" height="100" fill="transparent"><title>${shortDay(d.day)}: ${
          d.count
        }</title></rect>`,
    )
    .join('')
  return chartFrame(
    w,
    `<path class="area" d="${area}"/><polyline class="line" points="${pts.join(' ')}"/><line class="base" x1="0" y1="100" x2="${w}" y2="100"/>${dots}`,
    max,
    days,
  )
}

function chartFrame(w: number, inner: string, max: number, days: DayCount[]): string {
  const first = days[0]
  const any = days.some((d) => d.count > 0)
  const top = any ? `<line class="top" x1="0" y1="4" x2="${w}" y2="4"/>` : ''
  return `<div class="chart">${any ? `<span class="yaxis num">${fmt(max)}</span>` : ''}<svg viewBox="0 0 ${w} 100" preserveAspectRatio="none" role="img">${top}${inner}</svg><div class="xaxis num"><span>${
    first ? shortDay(first.day) : ''
  }</span><span>Today</span></div></div>`
}

/** A share as a whole percent; a share that rounds to 0 reads "<1%". */
function share(count: number, total: number): string {
  const p = Math.round((count / total) * 100)
  return p === 0 && count > 0 ? '&lt;1%' : `${p}%`
}

/** Node's platform names, as people say them. */
const PLATFORM_NAMES: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

function split(title: string, items: Count[], total: number, note: string, names: Record<string, string> = {}): string {
  const body =
    items.length === 0 || total === 0
      ? `<p class="empty">No installs active in the last 30 days.</p>`
      : `<div class="rows">${items
          .map(
            (it) =>
              `<div class="row"><span class="name">${esc(names[it.name] ?? it.name)}</span><span class="num">${fmt(it.count)} · ${share(it.count, total)}</span><span class="track"><i style="width:${(it.count / total) * 100}%"></i></span></div>`,
          )
          .join('')}</div>`
  return `<div class="panel"><div class="head"><h2>${title}</h2><span class="muted" style="font-size:12px">${note}</span></div>${body}</div>`
}

export function renderDashboard(d: DashboardData): string {
  const days = d.newPerDay.length
  const newTotal = d.newPerDay.reduce((s, x) => s + x.count, 0)
  const notice =
    d.installs === 0
      ? `<div class="notice section">No pings yet. The numbers fill in once a runcastle server pings this Worker.</div>`
      : ''
  const activesChart = d.activePerDay
    ? `<div class="panel"><div class="head"><h2>Active installs per day</h2><span class="num">today ${fmt(
        d.activePerDay[d.activePerDay.length - 1]?.count ?? 0,
      )}</span></div>${lineChart(d.activePerDay)}</div>`
    : ''
  const versionsShown = d.versions.reduce((s, x) => s + x.count, 0)
  const versionNote = versionsShown < d.active.d30 ? 'top 5 · last 30 days' : 'last 30 days'

  const body = `<div class="wrap">
<header>
  <div class="brand">${MARK}runcastle <span>usage</span></div>
  <form method="post" action="/admin/logout" style="margin:0"><button class="out" style="all:unset;cursor:pointer;font-size:13px;color:var(--text-3)">Sign out</button></form>
</header>
<p class="asof">${shortDay(d.today)} ${d.today.slice(0, 4)} · days are UTC</p>
${notice}
<div class="grid figures section">
  ${figure('Installs', d.installs, 'all time', true)}
  ${figure('Active today', d.active.today, 'pinged today')}
  ${figure('Active this week', d.active.d7, 'last 7 days')}
  ${figure('Active this month', d.active.d30, 'last 30 days')}
</div>
<div class="grid pair section">
  ${retention('Day-1 retention', 1, d.retention.d1)}
  ${retention('Day-7 retention', 7, d.retention.d7)}
</div>
<p class="def">Retention counts installs that pinged again on any later day, not exactly day 1 or day 7. Only installs at least 1 or 7 days old count.</p>
<div class="grid section">
  <div class="panel"><div class="head"><h2>New installs per day</h2><span class="num">${fmt(newTotal)} in ${days} days</span></div>${barChart(
    d.newPerDay,
  )}</div>
  ${activesChart}
</div>
<div class="grid two section">
  ${split('Platform', d.platforms, d.active.d30, 'last 30 days', PLATFORM_NAMES)}
  ${split('Version', d.versions, d.active.d30, versionNote)}
</div>
<footer>Anonymous counts from the daily ping: one row per install per day. Same numbers as <code>bun run ping:stats</code>.</footer>
</div>`
  return page('runcastle usage', DASH_STYLE, body)
}
