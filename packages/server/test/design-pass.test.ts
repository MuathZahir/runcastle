import { spawn } from 'node:child_process'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { gunzipSync } from 'node:zlib'
import { DESIGN_AHEAD_FRAME, DESIGN_SHOWN_MESSAGE } from '@runcastle/core'
import { DESIGN_COOKIE, DESIGN_FRAME_SCRIPT_PATH, designPassFetch, withFrameScript } from '../src/routes/design-pass'
import { resolveBun } from './helpers/bun'

/**
 * The design pass-through (routes/design-pass.ts), the phone's way to a
 * feature's design server. HTTP is driven through `designPassFetch` against a
 * plain node HTTP server that, like Vite, refuses any Host but its own; the
 * listener and its WebSocket piping need Bun, so they run in a spawned fixture.
 */

const TAILNET_HOST = 'desk.tail1234.ts.net:4514'
const PASS = `http://${TAILNET_HOST}`

interface Seen {
  method: string
  url: string
  host?: string
  origin?: string
  referer?: string
  body: string
}

/** A script big enough to be worth gzipping. */
const BIG_JS = `export const words = ${JSON.stringify('the design page '.repeat(400))}\n`

let stub: Server
let printed: string
const seen: Seen[] = []
/** Ends the streaming response the test holds open. */
let finishStream: (() => void) | undefined

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (c: string) => (body += c))
    req.on('end', () => resolve(body))
  })
}

beforeAll(async () => {
  stub = createServer(async (req, res) => {
    const body = await readBody(req)
    seen.push({
      method: req.method ?? '',
      url: req.url ?? '',
      ...(req.headers.host ? { host: req.headers.host } : {}),
      ...(req.headers.origin ? { origin: req.headers.origin } : {}),
      ...(req.headers.referer ? { referer: req.headers.referer } : {}),
      body,
    })
    const own = `localhost:${(stub.address() as AddressInfo).port}`
    if (req.headers.host !== own) {
      res.writeHead(403).end('Blocked request. This host is not allowed.')
    } else if (req.url === '/stream') {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.write('first ')
      finishStream = () => res.end('last')
    } else if (req.url === '/immutable.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'max-age=31536000,immutable' }).end('1')
    } else if (req.url === '/big.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', etag: '"big-1"' }).end(BIG_JS)
    } else if (req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${'x'.repeat(4000)}\n\n`)
    } else if (req.url === '/page.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><html><head><title>p</title></head><body></body></html>')
    } else if (req.url === '/moved') {
      res.writeHead(302, { location: `http://${own}/preview/x.html` }).end()
    } else {
      res.writeHead(200, { 'content-type': 'text/html' }).end(`<p>${req.method} ${req.url}</p>`)
    }
  })
  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve))
  printed = `http://localhost:${(stub.address() as AddressInfo).port}/`
})

afterAll(() => {
  finishStream?.()
  stub.close()
})

const lookup = (featureId: string) => (featureId === 'feat' ? printed : undefined)
const withCookie = (path: string, init: RequestInit = {}) =>
  new Request(`${PASS}${path}`, {
    ...init,
    headers: { host: TAILNET_HOST, cookie: `other=1; ${DESIGN_COOKIE}=feat`, ...(init.headers as Record<string, string>) },
  })

describe('the entry path', () => {
  it('remembers the feature in a cookie and goes to the page asked for', async () => {
    const res = await designPassFetch(new Request(`${PASS}/__runcastle/open/feat?path=/preview/x.html?a=1`), lookup)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/preview/x.html?a=1')
    expect(res.headers.get('set-cookie')).toBe(`${DESIGN_COOKIE}=feat; Path=/; HttpOnly; SameSite=Lax; Secure`)
  })

  it.each(['//evil.example/x', 'https://evil.example/', '/\\evil.example', 'preview/x.html'])(
    'refuses a path that leaves the site: %s',
    async (path) => {
      const res = await designPassFetch(
        new Request(`${PASS}/__runcastle/open/feat?path=${encodeURIComponent(path)}`),
        lookup,
      )
      expect(res.status).toBe(400)
      expect(res.headers.get('location')).toBeNull()
      expect(res.headers.get('set-cookie')).toBeNull()
    },
  )

  it('answers a link naming no feature with a page, not an error', async () => {
    const res = await designPassFetch(new Request(`${PASS}/__runcastle/open/%E0%A4%A?path=/`), lookup)
    expect(res.status).toBe(404)
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe('the reachability probe', () => {
  it('answers 204, readable from the app’s own origin, without a cookie or a running server', async () => {
    const res = await designPassFetch(new Request(`${PASS}/__runcastle/ping`), () => undefined)
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
  })
})

describe('forwarding', () => {
  it('returns the page, not the blocked-host 403, for a request from the tailnet', async () => {
    const res = await designPassFetch(
      withCookie('/preview/x.html?v=2', {
        headers: { origin: `https://${TAILNET_HOST}`, referer: `https://${TAILNET_HOST}/preview/` },
      }),
      lookup,
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('<p>GET /preview/x.html?v=2</p>')
    const port = new URL(printed).port
    expect(seen.at(-1)).toMatchObject({
      host: `localhost:${port}`,
      origin: `http://localhost:${port}`,
      referer: `http://localhost:${port}/preview/`,
    })
  })

  it('forwards the method and body', async () => {
    const res = await designPassFetch(withCookie('/api/save', { method: 'POST', body: 'hello' }), lookup)
    expect(await res.text()).toBe('<p>POST /api/save</p>')
    expect(seen.at(-1)).toMatchObject({ method: 'POST', body: 'hello' })
  })

  it('streams the response rather than waiting for its end', async () => {
    const res = await designPassFetch(withCookie('/stream'), lookup)
    const reader = res.body!.getReader()
    const first = await reader.read()
    expect(new TextDecoder().decode(first.value)).toBe('first ')
    finishStream?.()
    let rest = ''
    for (let r = await reader.read(); !r.done; r = await reader.read()) rest += new TextDecoder().decode(r.value)
    expect(rest).toBe('last')
  })

  it('asks the browser to check every time when the design server says nothing about caching', async () => {
    const res = await designPassFetch(withCookie('/preview/x.html'), lookup)
    expect(res.headers.get('cache-control')).toBe('no-cache')
  })

  it('keeps the design server’s own caching rule', async () => {
    const res = await designPassFetch(withCookie('/immutable.js'), lookup)
    expect(res.headers.get('cache-control')).toBe('max-age=31536000,immutable')
  })

  it('keeps a redirect to the design server’s own address on the pass-through', async () => {
    const res = await designPassFetch(withCookie('/moved'), lookup)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/preview/x.html')
  })
})

describe('what the Design tab needs to show it is loading (the-design-tab-shows-it-is-loading)', () => {
  it('serves the frame script itself, with no cookie or server', async () => {
    const res = await designPassFetch(new Request(`${PASS}${DESIGN_FRAME_SCRIPT_PATH}`), () => undefined)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('javascript')
    const script = await res.text()
    expect(script).toContain("'runcastle-frame'")
    expect(script).toContain('pagehide')
  })

  it('keeps a page loaded out of sight from taking the keyboard until it is shown', async () => {
    const script = await (await designPassFetch(new Request(`${PASS}${DESIGN_FRAME_SCRIPT_PATH}`), () => undefined)).text()
    const focused = vi.fn()
    class Field {
      focus() {
        focused()
      }
    }
    const heard: Record<string, (event: unknown) => void> = {}
    const parent = { postMessage: () => undefined }
    const page = { name: DESIGN_AHEAD_FRAME, parent, focus: focused }
    const listen = (type: string, on: (event: unknown) => void) => void (heard[type] = on)
    new Function('window', 'document', 'HTMLElement', 'SVGElement', 'addEventListener', script)(page, {}, Field, class extends Field {}, listen)

    new Field().focus()
    page.focus()
    heard.message!({ source: {}, data: { type: DESIGN_SHOWN_MESSAGE } })
    new Field().focus()
    expect(focused).not.toHaveBeenCalled()
    heard.message!({ source: parent, data: { type: DESIGN_SHOWN_MESSAGE } })
    new Field().focus()
    page.focus()
    expect(focused).toHaveBeenCalledTimes(2)
  })

  it('gives a page the way to take the shared cookie back for its own server', async () => {
    const script = await (await designPassFetch(withCookie(DESIGN_FRAME_SCRIPT_PATH), () => undefined)).text()
    const path = /"(\/__runcastle\/claim\/[^"]+)"/.exec(script)?.[1]
    expect(path).toBeTruthy()

    const entry = await designPassFetch(withCookie(path!, { headers: { 'sec-fetch-site': 'same-origin' } }), () => undefined)
    expect(entry.status).toBe(204)
    const named = decodeURIComponent(path!.slice(path!.lastIndexOf('/') + 1))
    expect(entry.headers.get('set-cookie')).toContain(`${DESIGN_COOKIE}=${encodeURIComponent(named)};`)

    // Another site's page may not point the cookie anywhere.
    const foreign = await designPassFetch(new Request(`${PASS}${path}`, { headers: { 'sec-fetch-site': 'cross-site' } }), () => undefined)
    expect(foreign.headers.get('set-cookie')).toBeNull()
  })

  it('puts the frame script in a page opened in a frame', async () => {
    const res = await designPassFetch(withCookie('/page.html', { headers: { 'sec-fetch-dest': 'iframe' } }), lookup)
    expect(await res.text()).toBe(
      `<!doctype html><html><head><script async src="${DESIGN_FRAME_SCRIPT_PATH}"></script><title>p</title></head><body></body></html>`,
    )
    expect(res.headers.get('content-length')).toBeNull()
  })

  it('leaves HTML a script fetches as it is', async () => {
    const res = await designPassFetch(withCookie('/page.html', { headers: { 'sec-fetch-dest': 'empty' } }), lookup)
    expect(await res.text()).not.toContain(DESIGN_FRAME_SCRIPT_PATH)
  })

  it('places the tag in a page with no head, and in a fragment', () => {
    expect(withFrameScript('<html lang="en"><p>x</p>')).toBe(`<html lang="en"><script async src="${DESIGN_FRAME_SCRIPT_PATH}"></script><p>x</p>`)
    expect(withFrameScript('<p>x</p>')).toBe(`<script async src="${DESIGN_FRAME_SCRIPT_PATH}"></script><p>x</p>`)
    expect(withFrameScript('<HEAD data-x="1"><p>x</p>')).toBe(`<HEAD data-x="1"><script async src="${DESIGN_FRAME_SCRIPT_PATH}"></script><p>x</p>`)
  })

  it('gzips a script for a browser that accepts it, its tag made weak', async () => {
    const res = await designPassFetch(withCookie('/big.js', { headers: { 'accept-encoding': 'gzip, deflate, br' } }), lookup)
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(res.headers.get('vary')).toContain('accept-encoding')
    expect(res.headers.get('etag')).toBe('W/"big-1"')
    const zipped = Buffer.from(await res.arrayBuffer())
    expect(zipped.length).toBeLessThan(BIG_JS.length / 4)
    expect(gunzipSync(zipped).toString()).toBe(BIG_JS)
  })

  it('gzips a page with the frame script in it', async () => {
    const res = await designPassFetch(
      withCookie('/page.html', { headers: { 'sec-fetch-dest': 'document', 'accept-encoding': 'gzip' } }),
      lookup,
    )
    // Too small to be worth it: sent as is, the tag still in it.
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(await res.text()).toContain(DESIGN_FRAME_SCRIPT_PATH)
  })

  it.each([
    ['a browser that does not accept gzip', '/big.js', 'identity'],
    ['a browser that refuses gzip', '/big.js', 'gzip;q=0, br'],
    ['a stream of events', '/events', 'gzip'],
  ])('sends the body as it is to %s', async (_, path, encoding) => {
    const res = await designPassFetch(withCookie(path, { headers: { 'accept-encoding': encoding } }), lookup)
    expect(res.headers.get('content-encoding')).toBeNull()
    expect((await res.text()).length).toBeGreaterThan(1024)
  })
})

describe('nothing to forward to', () => {
  it('says the design server is not running when there is no cookie', async () => {
    const res = await designPassFetch(new Request(`${PASS}/preview/x.html`), lookup)
    expect(res.status).toBe(503)
    expect(await res.text()).toContain('The design server is not running')
  })

  it('says so when the feature’s server is stopped', async () => {
    const res = await designPassFetch(
      new Request(`${PASS}/`, { headers: { cookie: `${DESIGN_COOKIE}=other` } }),
      lookup,
    )
    expect(res.status).toBe(503)
  })

  it('answers at once when the printed address no longer answers', async () => {
    const closed = createServer()
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
    const gone = `http://localhost:${(closed.address() as AddressInfo).port}/`
    await new Promise<void>((resolve) => closed.close(() => resolve()))
    const res = await designPassFetch(withCookie('/'), () => gone)
    expect(res.status).toBe(502)
    expect(await res.text()).toContain('did not answer')
  })
})

const BUN = resolveBun()
const FIXTURE = fileURLToPath(new URL('./fixtures/design-pass-bun.ts', import.meta.url))

interface FixtureResult {
  hostname: string
  port: number
  expectedPort: number
  socket: { protocol: string; received: string[] } | { error: string }
  busyStarted: boolean
  busyWarned: boolean
}

describe.skipIf(BUN === null)('the listener, under Bun', () => {
  let result: FixtureResult
  beforeAll(async () => {
    const child = spawn(BUN ?? 'bun', [FIXTURE], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let out = ''
    let err = ''
    child.stdout.on('data', (c: Buffer) => (out += c.toString()))
    child.stderr.on('data', (c: Buffer) => (err += c.toString()))
    await new Promise<void>((resolve) => child.once('exit', () => resolve()))
    const line = out.trim().split('\n').at(-1)
    if (!line) throw new Error(`fixture printed nothing; stderr:\n${err}`)
    result = JSON.parse(line) as FixtureResult
  }, 30_000)

  it('binds loopback only, on serverPort + 2', () => {
    expect(result.hostname).toBe('127.0.0.1')
    expect(result.port).toBe(result.expectedPort)
  })

  it('pipes a vite-hmr WebSocket both ways, token and subprotocol kept', () => {
    expect(result.socket).toEqual({
      protocol: 'vite-hmr',
      received: ['{"type":"connected","token":"abc"}', 'update:src/main.ts'],
    })
  })

  it('warns and carries on when its port is busy', () => {
    expect(result.busyStarted).toBe(false)
    expect(result.busyWarned).toBe(true)
  })
})
