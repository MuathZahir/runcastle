import type { Server, ServerWebSocket, WebSocketHandler } from 'bun'
import { DESIGN_AHEAD_FRAME, DESIGN_SHOWN_MESSAGE, type RuncastleConfig } from '@runcastle/core'
import { SERVE_HOSTNAME, SERVE_IDLE_TIMEOUT_SECONDS } from '../config'
import { phoneDesignPort } from '../services/phone-link'
import { DESIGN_OPEN_PREFIX, WORKER_OPEN_SEGMENT, type WorkerPreviews } from './design-pass-paths'

/**
 * The design pass-through (runcastle-on-your-phone, decision 5): the phone's
 * Design screen reaches a feature's design server through this listener, on
 * `serverPort + 2`, behind `tailscale serve`.
 *
 * A design server is a dev server on the host's localhost that refuses any
 * other hostname (Vite's "Blocked request. This host is not allowed"), and on
 * Windows answers on `::1` rather than `127.0.0.1`. So every request goes to the
 * URL the server printed, with `Host`, `Origin` and `Referer` rewritten to it.
 *
 * Which feature a request is for comes from a cookie the entry path sets:
 * `GET /__runcastle/open/<featureId>?path=/x` sets it and redirects to `/x`, so
 * the page and everything it loads afterwards — scripts, styles, the hot-reload
 * WebSocket — carry it. Staying on its own port keeps project code on a
 * different origin from runcastle's API. A worker's preview is reached the
 * same way, by worker id (`/__runcastle/open/worker/<workerId>`).
 */

/** The cookie naming the feature whose design server this listener forwards to. */
export const DESIGN_COOKIE = 'runcastle_design'
export { DESIGN_OPEN_PREFIX, type WorkerPreviews } from './design-pass-paths'

/**
 * The page's reachability probe (decisions 23, 26): a browser on another
 * machine asks this before it loads a design, so a port its tunnel does not
 * forward is said in words rather than as a browser error. Readable from any
 * origin, since the app is on a different port.
 */
export const DESIGN_PING_PATH = '/__runcastle/ping'

/**
 * Where the pass-through serves its own frame script (the-design-tab-shows-it-is-loading
 * decision 3): on the design's origin, so a page's `script-src 'self'` allows it.
 */
export const DESIGN_FRAME_SCRIPT_PATH = '/__runcastle/frame.js'

/** Sets the cookie for a target without going anywhere; what the frame script asks when its page is looked at again. */
const DESIGN_CLAIM_PREFIX = '/__runcastle/claim/'

/**
 * The frame script. In a frame or a tab of its own, a page looked at again
 * points the shared cookie back at its own server: another design may have
 * loaded meanwhile, in another tab or out of sight (designs-open-ready), and
 * this page's next request would go to that one's server. `named` is the
 * cookie's value when the page loaded.
 *
 * Inside a frame it also tells the window around the page
 * how many of the page's files have arrived (`loading`) and when the page
 * starts to go (`leaving`: a reload after a change, a navigation), so the
 * Design tab covers the white page in between. It reads nothing of the page
 * and stops counting once the page has loaded.
 *
 * A page loaded out of sight (`DESIGN_AHEAD_FRAME`) has its calls for the
 * keyboard focus ignored until the window around it says it is shown, so a
 * design that focuses a field never takes the human's typing.
 */
const designFrameScript = (named: string | undefined): string => `(function () {
  var claim = ${JSON.stringify(named ? DESIGN_CLAIM_PREFIX + encodeURIComponent(named) : '')};
  var reclaim = function () { try { fetch(claim, { cache: 'no-store' }).catch(function () {}); } catch (e) {} };
  if (claim) {
    addEventListener('focus', reclaim);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reclaim(); });
  }
  if (window.parent === window) return;
  if (window.name === '${DESIGN_AHEAD_FRAME}') {
    [window, HTMLElement.prototype, SVGElement.prototype].forEach(function (owner) {
      var focus = owner.focus;
      owner.focus = function () {
        if (window.name !== '${DESIGN_AHEAD_FRAME}') return focus.apply(owner === window ? window : this, arguments);
      };
    });
    addEventListener('message', function (event) {
      if (event.source === window.parent && event.data && event.data.type === '${DESIGN_SHOWN_MESSAGE}') window.name = '';
    });
  }
  var post = function (message) { try { window.parent.postMessage(message, '*'); } catch (e) {} };
  var files = 0, timer = 0, observer = null;
  var report = function () { timer = 0; post({ type: 'runcastle-frame', phase: 'loading', files: files }); };
  addEventListener('pagehide', function () { post({ type: 'runcastle-frame', phase: 'leaving' }); });
  try {
    observer = new PerformanceObserver(function (list) {
      files += list.getEntries().length;
      if (!timer) timer = setTimeout(report, 200);
    });
    observer.observe({ type: 'resource', buffered: true });
  } catch (e) {}
  addEventListener('load', function () { if (observer) observer.disconnect(); });
  report();
})();
`

/** The tag the pass-through puts in a design page's HTML; async, so the page never waits on it. */
const FRAME_SCRIPT_TAG = `<script async src="${DESIGN_FRAME_SCRIPT_PATH}"></script>`

/**
 * A page's HTML with the frame script's tag in it: first in `<head>`, else
 * after `<html>` or the doctype, else at the very start.
 */
export function withFrameScript(html: string): string {
  const at = /<head(?:\s[^>]*)?>/i.exec(html) ?? /<html(?:\s[^>]*)?>/i.exec(html) ?? /<!doctype[^>]*>/i.exec(html)
  if (!at) return FRAME_SCRIPT_TAG + html
  const end = at.index + at[0].length
  return html.slice(0, end) + FRAME_SCRIPT_TAG + html.slice(end)
}

/** A request a browser makes to show a page, top-level or in a frame, rather than to fetch some HTML for a script. */
function opensPage(req: Request): boolean {
  if (req.method !== 'GET') return false
  const dest = req.headers.get('sec-fetch-dest')
  if (dest) return dest === 'document' || dest === 'iframe'
  return req.headers.get('accept')?.includes('text/html') === true
}

/** Content worth gzipping: text, scripts, styles, JSON, XML, SVG and WebAssembly; never a stream of events. */
function isCompressible(contentType: string): boolean {
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  if (type === 'text/event-stream') return false
  return (
    type.startsWith('text/') ||
    /^application\/(javascript|x-javascript|ecmascript|json|xml|wasm|manifest\+json)$/.test(type) ||
    type === 'image/svg+xml' ||
    type.endsWith('+json') ||
    type.endsWith('+xml')
  )
}

/** Whether the browser takes a gzipped body: `gzip` (or `*`) listed without `q=0`. */
function acceptsGzip(req: Request): boolean {
  for (const part of req.headers.get('accept-encoding')?.split(',') ?? []) {
    const [name, ...params] = part.split(';').map((p) => p.trim().toLowerCase())
    if (name !== 'gzip' && name !== '*') continue
    const q = params.find((p) => p.startsWith('q='))
    return !q || Number(q.slice(2)) > 0
  }
  return false
}

/** Bodies smaller than this go as they are: gzip saves nothing worth a header on them. */
const MIN_COMPRESS_BYTES = 1024

/** The URL a feature's running design server printed, or undefined when none runs. */
export type DesignLookup = (featureId: string) => string | undefined

/** What the cookie's value starts with when it names a worker's preview. */
const WORKER_COOKIE_PREFIX = 'worker:'

/** Headers that belong to one connection and never cross a proxy (RFC 9110 §7.6.1). */
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]

function withoutHopByHop(source: Headers): Headers {
  const headers = new Headers(source)
  const named = source.get('connection')?.split(',').map((h) => h.trim().toLowerCase()) ?? []
  for (const h of [...HOP_BY_HOP, ...named]) if (h) headers.delete(h)
  return headers
}

function cookieFeature(req: Request): string | undefined {
  for (const part of req.headers.get('cookie')?.split(';') ?? []) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).trim() === DESIGN_COOKIE) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim()) || undefined
      } catch {
        return undefined
      }
    }
  }
  return undefined
}

/** A path on this same site: one leading slash, never `//host` or `/\host`, which a browser reads as another site. */
function isLocalPath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\')
}

/** A small page a phone can read, for when there is nothing to forward to. */
function page(status: number, title: string, body: string): Response {
  const html =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${title}</title>` +
    '<body style="font:16px/1.5 system-ui,sans-serif;margin:0;padding:32px 24px;color:#444">' +
    `<h1 style="font-size:18px;margin:0 0 8px">${title}</h1><p style="margin:0">${body}</p>`
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
}

const notRunning = () =>
  page(503, 'The design server is not running', 'Go back and open Design again to start it, or ask the chat to show you a design.')

/** The worker this request's cookie names, if it names one. */
function cookieWorker(req: Request): string | undefined {
  const named = cookieFeature(req)
  return named?.startsWith(WORKER_COOKIE_PREFIX) ? named.slice(WORKER_COOKIE_PREFIX.length) || undefined : undefined
}

/** The design server's (or worker preview's) URL for this request's cookie, or undefined when none runs. */
function targetFor(req: Request, lookup: DesignLookup, workers?: WorkerPreviews): URL | undefined {
  const named = cookieFeature(req)
  const workerId = cookieWorker(req)
  const printed = workerId ? workers?.url(workerId) : named ? lookup(named) : undefined
  if (!printed) return undefined
  try {
    return new URL(printed)
  } catch {
    return undefined
  }
}

/** The cookie that names whose server this origin's requests go to. */
function targetCookie(value: string): string {
  return `${DESIGN_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Secure`
}

/** The entry path: remember the feature (or the worker) in a cookie, then go to the page asked for. */
function open(url: URL): Response {
  let named = ''
  try {
    named = decodeURIComponent(url.pathname.slice(DESIGN_OPEN_PREFIX.length))
  } catch {
    // a malformed escape names no feature
  }
  const workerId = named.startsWith(WORKER_OPEN_SEGMENT) ? named.slice(WORKER_OPEN_SEGMENT.length) : undefined
  const id = workerId ?? named
  const path = url.searchParams.get('path') ?? '/'
  if (!id || id.includes('/')) return page(404, 'No such design', 'This link names no feature.')
  if (!isLocalPath(path)) return page(400, 'Not a page of this design', 'The link points somewhere else, so it is not followed.')
  const value = workerId ? `${WORKER_COOKIE_PREFIX}${workerId}` : id
  return new Response(null, {
    status: 302,
    headers: {
      location: path,
      'set-cookie': targetCookie(value),
      'cache-control': 'no-store',
    },
  })
}

/** A page taking the cookie back for its own target. Only a page of this origin may: another site must not redirect it. */
function claim(req: Request, url: URL): Response {
  const site = req.headers.get('sec-fetch-site')
  let named = ''
  try {
    named = decodeURIComponent(url.pathname.slice(DESIGN_CLAIM_PREFIX.length))
  } catch {
    // a malformed escape names nothing
  }
  if (!named || (site !== null && site !== 'same-origin')) return new Response(null, { status: 400 })
  return new Response(null, { status: 204, headers: { 'set-cookie': targetCookie(named), 'cache-control': 'no-store' } })
}

/** `Origin` and `Referer` as the design server would see them from its own page. */
function rewriteOrigins(headers: Headers, target: URL): void {
  headers.set('host', target.host)
  if (headers.has('origin')) headers.set('origin', target.origin)
  const referer = headers.get('referer')
  if (referer) {
    try {
      const r = new URL(referer)
      headers.set('referer', `${target.origin}${r.pathname}${r.search}`)
    } catch {
      headers.delete('referer')
    }
  }
}

/**
 * The listener's HTTP side, a function of the request and the lookup alone so
 * tests drive it against a stub server without binding this port. The entry
 * path sets the cookie; every other request is forwarded to the cookie's
 * design server and its response streamed back unbuffered.
 */
export async function designPassFetch(req: Request, lookup: DesignLookup, workers?: WorkerPreviews): Promise<Response> {
  const url = new URL(req.url)
  if (url.pathname === DESIGN_PING_PATH) {
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } })
  }
  if (url.pathname === DESIGN_FRAME_SCRIPT_PATH) {
    // Never stored: it names the page's own target.
    return new Response(designFrameScript(cookieFeature(req)), {
      headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  if (url.pathname.startsWith(DESIGN_CLAIM_PREFIX)) return claim(req, url)
  if (url.pathname.startsWith(DESIGN_OPEN_PREFIX)) {
    return req.method === 'GET' ? open(url) : page(405, 'Not allowed', 'Open the design with a link.')
  }
  const target = targetFor(req, lookup, workers)
  if (!target) return notRunning()

  const headers = withoutHopByHop(req.headers)
  rewriteOrigins(headers, target)
  // Ask for the body as is: fetch would decode a compressed one but keep its
  // `content-encoding`, and the browser would decode it a second time.
  headers.delete('accept-encoding')
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  let upstream: Response
  try {
    upstream = await fetch(new URL(`${url.pathname}${url.search}`, target), {
      method: req.method,
      headers,
      redirect: 'manual',
      ...(hasBody ? { body: req.body, duplex: 'half' } : {}),
    } as RequestInit)
  } catch {
    return page(502, 'The design server did not answer', 'It may still be starting. Reload in a moment.')
  }

  const out = withoutHopByHop(upstream.headers)
  // A body fetch decoded anyway is no longer the length or encoding it says.
  if (out.has('content-encoding')) {
    out.delete('content-encoding')
    out.delete('content-length')
  }
  // A design changes under the human's eyes. A server that says nothing about
  // caching (a plain static server) leaves the browser to guess, and a phone
  // then keeps showing a page it saved before the agent changed it. Ask it to
  // check every time; a server's own rule (Vite's hashed, immutable deps) stands.
  if (!out.has('cache-control')) out.set('cache-control', 'no-cache')
  // A redirect to the design server's own address stays on this one.
  const location = out.get('location')
  if (location?.startsWith(target.origin)) out.set('location', location.slice(target.origin.length) || '/')

  let body: ReadableStream<Uint8Array> | string | null = upstream.body
  const contentType = out.get('content-type') ?? ''
  // The Design tab hears a page reload through the frame script (decision 3).
  if (body && upstream.status === 200 && opensPage(req) && /^text\/html\b/i.test(contentType)) {
    body = withFrameScript(await upstream.text())
    out.delete('content-length')
  }
  // Dev servers send their pages unminified and uncompressed: 13 MB for one of
  // runcastle's own, which is most of the wait over an SSH tunnel (decision 2).
  const length = typeof body === 'string' ? body.length : Number(out.get('content-length') ?? Infinity)
  if (body && req.method !== 'HEAD' && acceptsGzip(req) && isCompressible(contentType) && length >= MIN_COMPRESS_BYTES) {
    const stream: ReadableStream<Uint8Array> = typeof body === 'string' ? new Response(body).body! : body
    // Bun's CompressionStream types its input as any BufferSource, which a stream of bytes is.
    const gzip = new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>
    body = stream.pipeThrough(gzip)
    out.set('content-encoding', 'gzip')
    out.delete('content-length')
    out.append('vary', 'accept-encoding')
    // The gzipped body is not the bytes a strong tag names; a weak one still revalidates.
    const etag = out.get('etag')
    if (etag && !etag.startsWith('W/')) out.set('etag', `W/${etag}`)
  }
  return new Response(body, { status: upstream.status, statusText: upstream.statusText, headers: out })
}

interface PassSocketData {
  /** The design server's WebSocket address: its printed URL's host, this request's path and query. */
  target: string
  origin: string
  protocols: string[]
}

interface PassSocket {
  upstream: WebSocket
  /** What the phone sent before the design server's side opened. */
  pending: (string | ArrayBuffer | Uint8Array)[]
}

const sockets = new WeakMap<ServerWebSocket<PassSocketData>, PassSocket>()

/** A close code a WebSocket may send: the reserved ones (1005, 1006, 1015) become a plain 1000. */
function sendableCode(code: number): number {
  return code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000
}

/**
 * Hot reload: a dev server's page connects a WebSocket to its own host and
 * port, which on the phone is this listener. Frames are piped both ways to the
 * design server, path, query (Vite's token) and subprotocols (`vite-hmr`) kept.
 */
export const designPassWebSocket: WebSocketHandler<PassSocketData> = {
  open(ws) {
    const { target, origin, protocols } = ws.data
    const upstream = new WebSocket(target, { protocols, headers: { origin } })
    upstream.binaryType = 'arraybuffer'
    const socket: PassSocket = { upstream, pending: [] }
    sockets.set(ws, socket)
    upstream.onopen = () => {
      for (const m of socket.pending) upstream.send(m)
      socket.pending = []
    }
    upstream.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      ws.send(e.data)
    }
    upstream.onclose = (e) => ws.close(sendableCode(e.code), e.reason)
    upstream.onerror = () => ws.close(1011, 'the design server refused the connection')
  },

  message(ws, message) {
    const socket = sockets.get(ws)
    if (!socket) return
    if (socket.upstream.readyState === WebSocket.OPEN) socket.upstream.send(message)
    else socket.pending.push(message)
  },

  close(ws, code, reason) {
    const socket = sockets.get(ws)
    sockets.delete(ws)
    if (socket && socket.upstream.readyState <= WebSocket.OPEN) socket.upstream.close(sendableCode(code), reason)
  },
}

function isWebSocketUpgrade(req: Request): boolean {
  return req.headers.get('upgrade')?.toLowerCase() === 'websocket'
}

/** Upgrade a WebSocket bound for the cookie's design server; a response when it cannot be. */
function upgrade(req: Request, server: Server<PassSocketData>, lookup: DesignLookup, workers?: WorkerPreviews): Response | undefined {
  const target = targetFor(req, lookup, workers)
  if (!target) return notRunning()
  const url = new URL(req.url)
  const ws = new URL(`${url.pathname}${url.search}`, target)
  ws.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:'
  const protocols = (req.headers.get('sec-websocket-protocol') ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  const accepted = protocols[0]
  const ok = server.upgrade(req, {
    data: { target: ws.toString(), origin: target.origin, protocols },
    ...(accepted ? { headers: { 'sec-websocket-protocol': accepted } } : {}),
  })
  return ok ? undefined : new Response('WebSocket upgrade failed', { status: 400 })
}

/**
 * Start the pass-through beside the main server: loopback only, so Tailscale's
 * proxy is the sole way in, on `serverPort + 2`. A busy port is warned about
 * and skipped — the phone's Design screen is the only thing that needs it, and
 * it must never stop runcastle booting.
 */
export function serveDesignPass(config: RuncastleConfig, lookup: DesignLookup, workers?: WorkerPreviews): Server<PassSocketData> | null {
  const port = phoneDesignPort(config)
  try {
    return Bun.serve<PassSocketData>({
      port,
      hostname: SERVE_HOSTNAME,
      idleTimeout: SERVE_IDLE_TIMEOUT_SECONDS,
      fetch(req, server) {
        if (isWebSocketUpgrade(req) && !new URL(req.url).pathname.startsWith(DESIGN_OPEN_PREFIX)) {
          return upgrade(req, server, lookup, workers)
        }
        return designPassFetch(req, lookup, workers)
      },
      websocket: designPassWebSocket,
    })
  } catch (err) {
    console.warn(
      `design pass-through not started: port ${port} is unavailable (${err instanceof Error ? err.message : String(err)}). ` +
        'Designs will not open on the phone until it is free.',
    )
    return null
  }
}
