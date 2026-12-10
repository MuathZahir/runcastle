/**
 * The private usage dashboard at `/admin`, locked with one password.
 *
 * - The password is the Worker secret `ADMIN_PASSWORD`. Without it every
 *   request gets the "Not set up yet" page: the lock fails closed.
 * - A correct password sets a cookie holding an expiry signed with a key
 *   derived from the password, so changing the password signs every device out.
 *   It lasts a year and is renewed on each visit.
 * - Wrong guesses are counted per network in the `admin_attempts` table
 *   (admin-schema.sql), keyed by a keyed hash of the address, never the address
 *   itself. Five wrong in 15 minutes and that network waits.
 *
 * The data is anonymous counts, so this guards against casual snooping, not a
 * determined attacker; it still never logs or echoes the password.
 */
import { renderDashboard, renderSignIn, type SignInState } from './admin-page'
import { buildReport, type PingRow } from './stats'

export interface AdminEnv {
  DB: D1Database
  /** Worker secret; unset means the page refuses everyone. */
  ADMIN_PASSWORD?: string
}

const COOKIE = 'rc_admin'
const SESSION_MS = 365 * 86_400_000
const MAX_WRONG = 5
const WINDOW_MS = 15 * 60_000
/** A password field and a username; anything larger is not a sign-in. */
const MAX_FORM_BYTES = 4096
/** Days the dashboard's charts cover (approved design: 30). */
const CHART_DAYS = 30

const enc = new TextEncoder()

const HTML_HEADERS = {
  'Content-Type': 'text/html;charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
}

function html(body: string, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...HTML_HEADERS, ...extra } })
}

function redirect(to: string, extra: Record<string, string> = {}): Response {
  return new Response(null, { status: 303, headers: { Location: to, 'Cache-Control': 'no-store', ...extra } })
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))
}

/** Same-length digests compared without an early exit. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

/** Both sides hashed first, so the comparison time says nothing about the password. */
async function passwordMatches(given: string, secret: string): Promise<boolean> {
  return sameBytes(await sha256(given), await sha256(secret))
}

/** An HMAC key for one purpose, derived from the password. */
async function keyFor(secret: string, purpose: 'session' | 'attempts'): Promise<CryptoKey> {
  const raw = await sha256(`runcastle-admin:${purpose}:${secret}`)
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

function fromHex(hex: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/.test(hex)) return null
  return new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)))
}

// ---------------------------------------------------------------- the session

export async function makeSession(secret: string, now: number): Promise<string> {
  const expires = String(now + SESSION_MS)
  const sig = await crypto.subtle.sign('HMAC', await keyFor(secret, 'session'), enc.encode(expires))
  return `${expires}.${toHex(sig)}`
}

export async function sessionValid(value: string | null, secret: string, now: number): Promise<boolean> {
  if (!value) return false
  const [expires, sigHex, ...rest] = value.split('.')
  if (rest.length || !expires || !/^\d+$/.test(expires) || Number(expires) <= now) return false
  const sig = fromHex(sigHex ?? '')
  if (!sig) return false
  // `verify` compares in constant time.
  return crypto.subtle.verify('HMAC', await keyFor(secret, 'session'), sig, enc.encode(expires))
}

function sessionCookie(value: string): string {
  return `${COOKIE}=${value}; Path=/admin; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Lax`
}

const CLEAR_COOKIE = `${COOKIE}=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=Lax`

function readCookie(request: Request): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [name, ...v] = part.trim().split('=')
    if (name === COOKIE) return v.join('=')
  }
  return null
}

// ---------------------------------------------------------------- wrong guesses

async function networkKey(request: Request, secret: string): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  return toHex(await crypto.subtle.sign('HMAC', await keyFor(secret, 'attempts'), enc.encode(ip)))
}

/** Wrong guesses from this network still inside the window, oldest first. */
async function recentWrong(db: D1Database, key: string, now: number): Promise<number[]> {
  const { results } = await db
    .prepare('SELECT at FROM admin_attempts WHERE ip_hash = ?1 AND at > ?2 ORDER BY at')
    .bind(key, now - WINDOW_MS)
    .all<{ at: number }>()
  return results.map((r) => r.at)
}

function lockState(wrong: number[], now: number): SignInState | null {
  if (wrong.length < MAX_WRONG) return null
  // Lifts when the oldest of the last five leaves the window.
  const oldest = wrong[wrong.length - MAX_WRONG]!
  return { kind: 'locked', minutesLeft: Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 60_000)) }
}

async function recordWrong(db: D1Database, key: string, now: number): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM admin_attempts WHERE at <= ?1').bind(now - WINDOW_MS),
    db.prepare('INSERT INTO admin_attempts (ip_hash, at) VALUES (?1, ?2)').bind(key, now),
  ])
}

async function clearWrong(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM admin_attempts WHERE ip_hash = ?1').bind(key).run()
}

// ---------------------------------------------------------------- routes

async function readPassword(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > MAX_FORM_BYTES) return null
  const raw = await request.text()
  if (raw.length > MAX_FORM_BYTES) return null
  const value = new URLSearchParams(raw).get('password')
  return value ? value : null
}

async function dashboard(env: AdminEnv, now: number): Promise<string> {
  // Every row, as the terminal report reads them. At today's scale that is a
  // few thousand rows a load; if it grows, aggregate per install in SQL here.
  const { results } = await env.DB.prepare('SELECT install_id, day, version, platform FROM pings').all<PingRow>()
  const today = new Date(now).toISOString().slice(0, 10)
  return renderDashboard(buildReport(results, today, CHART_DAYS))
}

async function signIn(request: Request, env: AdminEnv, secret: string, now: number): Promise<Response> {
  const key = await networkKey(request, secret)
  const wrong = await recentWrong(env.DB, key, now)
  const locked = lockState(wrong, now)
  if (locked) return html(renderSignIn(locked), 429)

  const given = await readPassword(request)
  if (given !== null && (await passwordMatches(given, secret))) {
    await clearWrong(env.DB, key)
    return redirect('/admin', { 'Set-Cookie': sessionCookie(await makeSession(secret, now)) })
  }

  await recordWrong(env.DB, key, now)
  const after = [...wrong, now]
  const nowLocked = lockState(after, now)
  if (nowLocked) return html(renderSignIn(nowLocked), 429)
  return html(renderSignIn({ kind: 'wrong', triesLeft: MAX_WRONG - after.length }), 401)
}

/** Everything under `/admin`. */
export async function handleAdmin(request: Request, env: AdminEnv, now = Date.now()): Promise<Response> {
  const { pathname } = new URL(request.url)
  const route = `${request.method} ${pathname.replace(/\/+$/, '') || '/'}`
  const secret = env.ADMIN_PASSWORD

  if (route === 'GET /admin/login') return redirect('/admin')
  if (route === 'POST /admin/logout') return redirect('/admin', { 'Set-Cookie': CLEAR_COOKIE })
  if (route !== 'GET /admin' && route !== 'POST /admin/login') {
    const known = ['/admin', '/admin/login', '/admin/logout'].includes(pathname.replace(/\/+$/, ''))
    return new Response(known ? 'method not allowed' : 'not found', { status: known ? 405 : 404 })
  }

  if (!secret) return html(renderSignIn({ kind: 'unset' }), 503)

  try {
    if (route === 'POST /admin/login') return await signIn(request, env, secret, now)

    if (await sessionValid(readCookie(request), secret, now)) {
      const page = await dashboard(env, now)
      return html(page, 200, { 'Set-Cookie': sessionCookie(await makeSession(secret, now)) })
    }
    const locked = lockState(await recentWrong(env.DB, await networkKey(request, secret), now), now)
    return html(renderSignIn(locked ?? { kind: 'ask' }), 200)
  } catch (err) {
    // A D1 failure (or the attempts table never created): fail closed. The
    // message names the error only, never anything from the request.
    console.error('admin: database error', err instanceof Error ? err.message : 'unknown')
    return new Response('temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
