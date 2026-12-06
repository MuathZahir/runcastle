// Install and retention report from the usage pings. Read-only: runs one
// SELECT against the remote D1 table through wrangler and prints a terminal
// report. Run it with `bun run ping:stats`. The maths is in `buildReport` /
// `formatReport` so it is tested against fake rows (services/ping/test).
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface PingRow {
  install_id: string
  day: string // YYYY-MM-DD, UTC
  version: string
  platform: string
}

export interface Report {
  today: string
  installs: number
  active: { today: number; d7: number; d30: number }
  newPerDay: { day: string; count: number }[]
  retention: {
    d1: { eligible: number; returned: number }
    d7: { eligible: number; returned: number }
  }
  platforms: { name: string; count: number }[]
  versions: { name: string; count: number }[]
}

const DAY_MS = 86_400_000

/** `day` shifted by `delta` days (days are plain UTC dates, so no zones). */
export function shiftDay(day: string, delta: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10)
}

function tally(values: string[]): { name: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export function buildReport(rows: PingRow[], today: string): Report {
  const perInstall = new Map<string, PingRow[]>()
  for (const r of rows) {
    const list = perInstall.get(r.install_id)
    if (list) list.push(r)
    else perInstall.set(r.install_id, [r])
  }

  const cut7 = shiftDay(today, -6) // "over 7 days" = today and the 6 before
  const cut30 = shiftDay(today, -29)
  const active = { today: 0, d7: 0, d30: 0 }
  const newByDay = new Map<string, number>()
  const retention = { d1: { eligible: 0, returned: 0 }, d7: { eligible: 0, returned: 0 } }
  const recentPlatforms: string[] = []
  const recentVersions: string[] = []

  for (const days of perInstall.values()) {
    days.sort((a, b) => a.day.localeCompare(b.day))
    const first = days[0]!.day
    const last = days[days.length - 1]!
    newByDay.set(first, (newByDay.get(first) ?? 0) + 1)
    if (last.day === today) active.today++
    if (last.day >= cut7) active.d7++
    if (last.day >= cut30) {
      active.d30++
      // Split by each active install's newest ping.
      recentPlatforms.push(last.platform)
      recentVersions.push(last.version)
    }
    const returned = days.length > 1
    if (first <= shiftDay(today, -1)) {
      retention.d1.eligible++
      if (returned) retention.d1.returned++
    }
    if (first <= shiftDay(today, -7)) {
      retention.d7.eligible++
      if (returned) retention.d7.returned++
    }
  }

  const newPerDay: Report['newPerDay'] = []
  for (let i = 13; i >= 0; i--) {
    const day = shiftDay(today, -i)
    newPerDay.push({ day, count: newByDay.get(day) ?? 0 })
  }

  return {
    today,
    installs: perInstall.size,
    active,
    newPerDay,
    retention,
    platforms: tally(recentPlatforms),
    versions: tally(recentVersions).slice(0, 5),
  }
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${Math.round((n / d) * 100)}%`)

export function formatReport(r: Report): string {
  const out: string[] = []
  out.push(`runcastle usage report, ${r.today} (UTC)`, '')
  out.push(`Installs (unique ids ever seen): ${r.installs}`)
  out.push(`Active today: ${r.active.today}   last 7 days: ${r.active.d7}   last 30 days: ${r.active.d30}`, '')
  out.push('New installs per day (last 14 days):')
  const max = Math.max(1, ...r.newPerDay.map((d) => d.count))
  for (const d of r.newPerDay) {
    out.push(`  ${d.day}  ${String(d.count).padStart(4)}  ${'#'.repeat(Math.round((d.count / max) * 30))}`)
  }
  out.push('')
  out.push('Retention:')
  const { d1, d7 } = r.retention
  out.push(`  day 1: ${pct(d1.returned, d1.eligible)} (${d1.returned} of ${d1.eligible})`)
  out.push(`  day 7: ${pct(d7.returned, d7.eligible)} (${d7.returned} of ${d7.eligible})`)
  out.push('  Share of installs old enough (first day at least 1 / 7 days ago) that pinged again on any later day.')
  out.push('')
  const list = (xs: Report['platforms']) =>
    xs.length ? xs.map((x) => `${x.name} ${x.count}`).join(', ') : 'none'
  out.push('Active in the last 30 days, by newest ping:')
  out.push(`  Platform: ${list(r.platforms)}`)
  out.push(`  Top versions: ${list(r.versions)}`)
  return out.join('\n')
}

/** Wrangler's entry point, called directly: `bunx` splits quoted SQL on Windows. */
function findWrangler(root: string): string | null {
  for (const p of [
    join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    join(root, 'services', 'ping', 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ]) {
    if (existsSync(p)) return p
  }
  return null
}

const NOT_LOGGED_IN =
  'wrangler is not logged in to Cloudflare. Run `bun node_modules/wrangler/bin/wrangler.js login` ' +
  '(or set CLOUDFLARE_API_TOKEN), then run this again.'

/** Turns wrangler's failure output into one plain line. */
export function explainFailure(output: string): string {
  if (/not authenticated|not logged in|wrangler login|CLOUDFLARE_API_TOKEN|authentication error|\[code: 10000\]|\[code: 9106\]/i.test(output)) {
    return NOT_LOGGED_IN
  }
  return `wrangler failed:\n${output.trim().split('\n').slice(-8).join('\n')}`
}

export function parseRows(stdout: string): PingRow[] {
  const parsed = JSON.parse(stdout.slice(stdout.indexOf('['))) as { results?: PingRow[] }[]
  return parsed.flatMap((p) => p.results ?? [])
}

async function main(): Promise<number> {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const wrangler = findWrangler(root)
  if (!wrangler) {
    console.error('wrangler is not installed. Run `bun install` in the repo root first.')
    return 1
  }
  const sql = 'SELECT install_id, day, version, platform FROM pings'
  const proc = Bun.spawn(
    [process.execPath, wrangler, 'd1', 'execute', 'runcastle-ping', '--remote', '--json', '--command', sql],
    { cwd: join(root, 'services', 'ping'), stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' },
  )
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (code !== 0) {
    console.error(explainFailure(`${stderr}\n${stdout}`))
    return 1
  }
  let rows: PingRow[]
  try {
    rows = parseRows(stdout)
  } catch {
    console.error(explainFailure(`${stderr}\n${stdout}`))
    return 1
  }
  console.log(formatReport(buildReport(rows, new Date().toISOString().slice(0, 10))))
  return 0
}

if (import.meta.main) process.exit(await main())
