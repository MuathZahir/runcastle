// Install and retention report from the usage pings. Read-only: runs one
// SELECT against the remote D1 table through wrangler and prints a terminal
// report. Run it with `bun run ping:stats`. The maths is in `buildReport`
// (services/ping/src/stats.ts, shared with the admin dashboard) and
// `formatReport`, so it is tested against fake rows (services/ping/test).
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildReport, type PingRow, type Report } from '../services/ping/src/stats.ts'

// The maths lives with the Worker so the admin dashboard shares it.
export { buildReport, shiftDay, type PingRow, type Report } from '../services/ping/src/stats.ts'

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
  out.push('  Share of installs old enough (first day at least 1 / 7 days ago) seen again on day 1 / day 7 or later.')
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
