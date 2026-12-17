import { describe, expect, it } from 'vitest'
import worker, { type Env } from '../src/index'
import { handleAdmin, makeSession, sessionValid } from '../src/admin'
import { renderDashboard, renderSignIn } from '../src/admin-page'
import { buildReport, type PingRow } from '../src/stats'

/**
 * The admin dashboard at its seams: the Worker's `fetch` (and `handleAdmin`
 * with a fixed clock), against a fake D1 that holds `pings` and
 * `admin_attempts` in memory. No network, no wrangler, no Cloudflare account.
 */

const PASSWORD = 'correct horse battery staple'
const NOW = Date.parse('2026-12-10T12:00:00Z')
const MIN = 60_000

const row = (install_id: string, day: string, platform = 'linux', version = '1.0.0'): PingRow => ({
  install_id,
  day,
  platform,
  version,
})

const ROWS: PingRow[] = [
  row('a', '2026-11-01'),
  row('a', '2026-12-10', 'darwin', '1.1.0'),
  row('b', '2026-12-08'),
  row('b', '2026-12-09'),
  row('c', '2026-12-09', 'win32'),
  row('d', '2026-12-10', 'win32'),
  row('e', '2026-12-01'),
  row('f', '2026-10-01'),
]

/** A D1 fake for the statements the admin routes run; anything else throws. */
function fakeDb(opts: { pings?: PingRow[]; noAttemptsTable?: boolean } = {}) {
  const attempts: { ip_hash: string; at: number }[] = []
  const exec = (sql: string, b: unknown[]) => {
    if (sql.startsWith('SELECT install_id, day, version, platform FROM pings')) return { results: opts.pings ?? [] }
    if (sql.includes('admin_attempts') && opts.noAttemptsTable) throw new Error('D1_ERROR: no such table: admin_attempts')
    if (sql.startsWith('SELECT at FROM admin_attempts')) {
      const results = attempts.filter((a) => a.ip_hash === b[0] && a.at > (b[1] as number)).sort((x, y) => x.at - y.at)
      return { results: results.map((a) => ({ at: a.at })) }
    }
    if (sql.startsWith('INSERT INTO admin_attempts')) {
      attempts.push({ ip_hash: b[0] as string, at: b[1] as number })
      return { results: [] }
    }
    if (sql.startsWith('DELETE FROM admin_attempts WHERE at <=')) {
      for (let i = attempts.length - 1; i >= 0; i--) if (attempts[i]!.at <= (b[0] as number)) attempts.splice(i, 1)
      return { results: [] }
    }
    if (sql.startsWith('DELETE FROM admin_attempts WHERE ip_hash')) {
      for (let i = attempts.length - 1; i >= 0; i--) if (attempts[i]!.ip_hash === b[0]) attempts.splice(i, 1)
      return { results: [] }
    }
    throw new Error(`unexpected SQL: ${sql}`)
  }
  const statement = (sql: string, bindings: unknown[] = []) => ({
    sql,
    bindings,
    bind: (...b: unknown[]) => statement(sql, b),
    all: async () => exec(sql, bindings),
    run: async () => exec(sql, bindings),
  })
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (stmts: ReturnType<typeof statement>[]) => stmts.map((s) => exec(s.sql, s.bindings)),
  }
  return { attempts, db: db as unknown as D1Database }
}

function env(opts: { password?: string | null; pings?: PingRow[]; noAttemptsTable?: boolean } = {}) {
  const { attempts, db } = fakeDb(opts)
  const e: Env = { DB: db }
  if (opts.password !== null) e.ADMIN_PASSWORD = opts.password ?? PASSWORD
  return { attempts, env: e }
}

const URL_BASE = 'https://ping.runcastle.dev'

function get(path = '/admin', cookie?: string, ip = '203.0.113.7'): Request {
  const headers: Record<string, string> = { 'CF-Connecting-IP': ip }
  if (cookie) headers.Cookie = cookie
  return new Request(URL_BASE + path, { headers })
}

function login(password: string, ip = '203.0.113.7'): Request {
  return new Request(`${URL_BASE}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip },
    body: new URLSearchParams({ username: 'admin', password }).toString(),
  })
}

/** The `rc_admin=…` pair from a Set-Cookie header. */
const cookieOf = (res: Response) => res.headers.get('Set-Cookie')!.split(';')[0]!

describe('before the password is set', () => {
  it('refuses everyone, sign-in included', async () => {
    const { env: e } = env({ password: null, pings: ROWS })
    for (const req of [get(), login(PASSWORD), login('')]) {
      const res = await handleAdmin(req, e, NOW)
      expect(res.status).toBe(503)
      const body = await res.text()
      expect(body).toContain('Not set up yet')
      expect(body).not.toContain('Installs')
      expect(res.headers.get('Set-Cookie')).toBeNull()
    }
  })
})

describe('signing in', () => {
  it('shows the sign-in page, never the numbers, without a cookie', async () => {
    const { env: e } = env({ pings: ROWS })
    const res = await worker.fetch(get(), e)
    expect(res.status).toBe(200)
    const body = await res.text()
    expect(body).toContain('Sign in')
    expect(body).not.toContain('Active today')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex')
  })

  it('sets a year-long HttpOnly, Secure, SameSite cookie on the right password', async () => {
    const { env: e } = env({ pings: ROWS })
    const res = await handleAdmin(login(PASSWORD), e, NOW)
    expect(res.status).toBe(303)
    expect(res.headers.get('Location')).toBe('/admin')
    const set = res.headers.get('Set-Cookie')!
    expect(set).toMatch(/^rc_admin=\d+\.[0-9a-f]{64};/)
    expect(set).toContain('HttpOnly')
    expect(set).toContain('Secure')
    expect(set).toContain('SameSite=Lax')
    expect(set).toContain('Path=/admin')
    expect(set).toContain(`Max-Age=${365 * 86_400}`)
    expect(set).not.toContain(PASSWORD)
  })

  it('shows the dashboard with the cookie, and renews it', async () => {
    const { env: e } = env({ pings: ROWS })
    const cookie = cookieOf(await handleAdmin(login(PASSWORD), e, NOW))
    const later = NOW + 200 * 86_400_000
    const res = await handleAdmin(get('/admin', cookie), e, later)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Active today')
    const renewed = res.headers.get('Set-Cookie')!.split(';')[0]!.split('=')[1]!
    expect(Number(renewed.split('.')[0])).toBe(later + 365 * 86_400_000)
  })

  it('refuses a forged, expired or old-password cookie', async () => {
    const { env: e } = env({ pings: ROWS })
    const good = await makeSession(PASSWORD, NOW)
    expect(await sessionValid(good, PASSWORD, NOW)).toBe(true)

    const [expires, sig] = good.split('.')
    const forged = `${Number(expires) + 1}.${sig}`
    const expired = await makeSession(PASSWORD, NOW - 366 * 86_400_000)
    const otherPassword = await makeSession('an old password', NOW)
    for (const value of [forged, expired, otherPassword, 'garbage', `${expires}.zz`]) {
      expect(await sessionValid(value, PASSWORD, NOW)).toBe(false)
      const body = await (await handleAdmin(get('/admin', `rc_admin=${value}`), e, NOW)).text()
      expect(body).toContain('Sign in')
      expect(body).not.toContain('Active today')
    }
  })

  it('signs out by clearing the cookie', async () => {
    const { env: e } = env()
    const res = await handleAdmin(new Request(`${URL_BASE}/admin/logout`, { method: 'POST' }), e, NOW)
    expect(res.status).toBe(303)
    expect(res.headers.get('Set-Cookie')).toMatch(/^rc_admin=; .*Max-Age=0/)
  })
})

describe('wrong guesses', () => {
  it('counts down, locks after five, and lifts after 15 minutes', async () => {
    const { env: e, attempts } = env()
    for (let i = 1; i <= 4; i++) {
      const res = await handleAdmin(login('nope'), e, NOW + i * MIN)
      expect(res.status).toBe(401)
      expect(await res.text()).toContain(`${5 - i === 1 ? '1 more try' : `${5 - i} more tries`}`)
    }
    const fifth = await handleAdmin(login('nope'), e, NOW + 5 * MIN)
    expect(fifth.status).toBe(429)
    expect(await fifth.text()).toContain('Try again in 11 minutes')

    // Locked: even the right password is refused, and nothing more is counted.
    const right = await handleAdmin(login(PASSWORD), e, NOW + 6 * MIN)
    expect(right.status).toBe(429)
    expect(right.headers.get('Set-Cookie')).toBeNull()
    expect(attempts).toHaveLength(5)
    expect(await (await handleAdmin(get(), e, NOW + 6 * MIN)).text()).toContain('Too many wrong tries')

    // Another network is not locked.
    expect((await handleAdmin(login(PASSWORD, '198.51.100.9'), e, NOW + 6 * MIN)).status).toBe(303)

    // The oldest guess leaves the window at NOW + 16 min.
    const after = await handleAdmin(login(PASSWORD), e, NOW + 16 * MIN + 1)
    expect(after.status).toBe(303)
    expect(attempts).toHaveLength(0)
  })

  it('never stores the address or the password', async () => {
    const { env: e, attempts } = env()
    await handleAdmin(login('a-wrong-guess'), e, NOW)
    expect(attempts).toHaveLength(1)
    expect(JSON.stringify(attempts)).not.toContain('203.0.113.7')
    expect(JSON.stringify(attempts)).not.toContain('a-wrong-guess')
  })

  it('fails closed when the attempts table is missing', async () => {
    const { env: e } = env({ noAttemptsTable: true })
    const res = await handleAdmin(login(PASSWORD), e, NOW)
    expect(res.status).toBe(503)
    expect(res.headers.get('Set-Cookie')).toBeNull()
  })
})

describe('the numbers', () => {
  it('match the terminal report’s maths for the same rows, over 30 days', async () => {
    const { env: e } = env({ pings: ROWS })
    const cookie = `rc_admin=${await makeSession(PASSWORD, NOW)}`
    const body = await (await handleAdmin(get('/admin', cookie), e, NOW)).text()
    const expected = renderDashboard(buildReport(ROWS, '2026-12-10', 30))
    expect(body).toBe(expected)
    expect(body).toContain('4 in 30 days') // b, c, d and e first pinged inside the window
  })

  it('shows the not-yet-eligible and empty cases plainly', () => {
    const empty = renderDashboard(buildReport([], '2026-12-10', 30))
    expect(empty).toContain('No pings yet')
    expect(empty).toContain('No install is 7 days old yet')
    expect(empty).toContain('No installs active in the last 30 days')
  })
})

describe('names anyone can write through /ping', () => {
  it('are escaped on the dashboard', () => {
    const evil = '<script>alert(1)</script>'
    const page = renderDashboard(buildReport([row('x', '2026-12-10', evil, `"><img src=x>${evil}`)], '2026-12-10', 30))
    expect(page).not.toContain('<script>')
    expect(page).not.toContain('<img')
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})

describe('buildReport’s chart series', () => {
  it('keeps 14 days by default and counts actives per day', () => {
    const r14 = buildReport(ROWS, '2026-12-10')
    expect(r14.newPerDay).toHaveLength(14)
    expect(r14.activePerDay).toHaveLength(14)
    const r30 = buildReport(ROWS, '2026-12-10', 30)
    expect(r30.newPerDay[0]!.day).toBe('2026-11-11')
    expect(r30.activePerDay.at(-1)).toEqual({ day: '2026-12-10', count: 2 })
    expect(r30.activePerDay.find((d) => d.day === '2026-12-09')!.count).toBe(2)
  })
})

describe('the sign-in page', () => {
  it('names the tries left and the wait', () => {
    expect(renderSignIn({ kind: 'wrong', triesLeft: 1 })).toContain('1 more try')
    expect(renderSignIn({ kind: 'locked', minutesLeft: 1 })).toContain('Try again in 1 minute.')
    expect(renderSignIn({ kind: 'unset' })).not.toContain('<form')
  })
})

describe('the rest of the Worker', () => {
  it('still answers 404 off its routes', async () => {
    const { env: e } = env()
    expect((await worker.fetch(get('/administrator'), e)).status).toBe(404)
    expect((await worker.fetch(get('/admin/nope'), e)).status).toBe(404)
    expect((await worker.fetch(new Request(`${URL_BASE}/admin`, { method: 'DELETE' }), e)).status).toBe(405)
  })
})
