import { memo, useEffect, useRef } from 'react'

/**
 * The home's living background (a-home-screen-worth-opening decisions 1, 5, 8):
 * a field of small, faint dots behind the New screen. Dots near the pointer
 * swell and light up, and a click sends a ring out.
 *
 * A slow noise pattern drifts through the field on its own
 * (the-home-dots-move-on-their-own decisions 1, 5, 6): where it passes the dots
 * swell and brighten a little; no dot leaves its place. A phone has the same
 * drift, fainter, and a touch sends the ring.
 *
 * The loop runs outside React: nothing here re-renders on a key in the
 * composer, so it can never make typing lag. It stops while the tab is hidden
 * and draws at half rate while only the drift moves; with motion turned off in
 * the system settings it draws one still frame and listens to nothing.
 *
 * Colours come from the theme (`--color-text` at rest, `--color-accent` where
 * the pointer is), read again when the theme flips.
 */
const BASE_R = 0.55
// Dots are batched by alpha into this many steps, spaced on a square-root
// scale so the faint edge of the field fades smoothly instead of in rings.
const LEVELS = 16

// The grid's spacing in px.
const GAP = 15
// The drift's patches: about this wide in px, and the noise level a patch
// starts at (lower lights more of the field). The human's picks on the design.
const PATCH = 300
const START = -0.22

// Perlin's gradient noise in three dimensions (x, y across the field, z through
// time), from his reference implementation: smooth, about -1..1.
const PERM = (() => {
  const p = new Uint8Array(256)
  for (let i = 0; i < 256; i++) p[i] = i
  // A fixed shuffle, so the pattern is the same on every load.
  let seed = 1013904223
  for (let i = 255; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const j = seed % (i + 1)
    const t = p[i]!
    p[i] = p[j]!
    p[j] = t
  }
  const out = new Uint8Array(512)
  for (let i = 0; i < 512; i++) out[i] = p[i & 255]!
  return out
})()
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
const lerp = (a: number, b: number, t: number) => a + t * (b - a)
const grad = (h: number, x: number, y: number, z: number) => {
  const g = h & 15
  const u = g < 8 ? x : y
  const v = g < 4 ? y : g === 12 || g === 14 ? x : z
  return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v)
}
function noise3(x: number, y: number, z: number): number {
  const xf = Math.floor(x)
  const yf = Math.floor(y)
  const zf = Math.floor(z)
  const X = xf & 255
  const Y = yf & 255
  const Z = zf & 255
  x -= xf
  y -= yf
  z -= zf
  const u = fade(x)
  const v = fade(y)
  const w = fade(z)
  const P = PERM
  const A = P[X]! + Y
  const AA = P[A]! + Z
  const AB = P[A + 1]! + Z
  const B = P[X + 1]! + Y
  const BA = P[B]! + Z
  const BB = P[B + 1]! + Z
  return lerp(
    lerp(lerp(grad(P[AA]!, x, y, z), grad(P[BA]!, x - 1, y, z), u), lerp(grad(P[AB]!, x, y - 1, z), grad(P[BB]!, x - 1, y - 1, z), u), v),
    lerp(
      lerp(grad(P[AA + 1]!, x, y, z - 1), grad(P[BA + 1]!, x - 1, y, z - 1), u),
      lerp(grad(P[AB + 1]!, x, y - 1, z - 1), grad(P[BB + 1]!, x - 1, y - 1, z - 1), u),
      v,
    ),
    w,
  )
}

/**
 * How far the drift lifts the dot at (x, y) at time t (ms): 0 between the
 * patches, easing up to 1 inside the soft patches that wander across it.
 */
function driftAt(x: number, y: number, t: number): number {
  // The pattern slides slowly up and to the right while it changes shape.
  const nx = (x + t * 0.011) / PATCH
  const ny = (y - t * 0.006) / PATCH
  const nz = t * 0.000045
  const n = noise3(nx, ny, nz) * 0.75 + noise3(nx * 2.1 + 17, ny * 2.1 + 31, nz * 1.6) * 0.25
  // n sits mostly within ±0.5: keep the low half still, ease into the top.
  const v = Math.min(1, Math.max(0, (n - START) / 0.4))
  return v * v * (3 - 2 * v)
}

export const DotField = memo(function DotField({
  touch = false,
  className,
}: {
  /** No hover to answer: drift on its own, rings on touch. */
  touch?: boolean
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const host = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    if (!canvas || !host || !ctx) return

    const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    // A standard screen's dots are drawn a touch larger and brighter, or a dot
    // this small covers barely one pixel and all but vanishes (decision 7).
    let sharp = true

    let w = 0
    let h = 0
    let cols = 0
    let rows = 0
    // Per dot: home position, offset, velocity, glow.
    let hx = new Float32Array(0)
    let hy = new Float32Array(0)
    let ox = new Float32Array(0)
    let oy = new Float32Array(0)
    let vx = new Float32Array(0)
    let vy = new Float32Array(0)
    let glow = new Float32Array(0)

    let base = 'rgb(200 200 210)'
    let accent = 'rgb(90 140 255)'
    let baseAlpha = 0.11
    const readColours = () => {
      const s = getComputedStyle(host)
      base = s.getPropertyValue('--color-text').trim() || base
      accent = s.getPropertyValue('--color-accent').trim() || accent
      baseAlpha = (document.documentElement.dataset.theme === 'light' ? 0.13 : 0.085) * (touch ? 0.55 : 1) * (sharp ? 1 : 1.5)
    }

    const layout = () => {
      const r = host.getBoundingClientRect()
      w = Math.max(1, Math.round(r.width))
      h = Math.max(1, Math.round(r.height))
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
      const wasSharp = sharp
      sharp = dpr >= 1.5
      if (sharp !== wasSharp) readColours()
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      cols = Math.ceil(w / GAP) + 1
      rows = Math.ceil(h / GAP) + 1
      const n = cols * rows
      hx = new Float32Array(n)
      hy = new Float32Array(n)
      ox = new Float32Array(n)
      oy = new Float32Array(n)
      vx = new Float32Array(n)
      vy = new Float32Array(n)
      glow = new Float32Array(n)
      // Each dot sits on a device pixel's centre: a dot this small drawn on a
      // pixel corner smears over four pixels at a quarter strength each, and
      // vanishes on a 1x screen.
      const snap = (v: number) => (Math.round(v * dpr - 0.5) + 0.5) / dpr
      const x0 = (w - (cols - 1) * GAP) / 2
      const y0 = (h - (rows - 1) * GAP) / 2
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i
          hx[k] = snap(x0 + i * GAP)
          hy[k] = snap(y0 + j * GAP)
        }
    }

    // The pointer, in the host's coordinates; far away while it is elsewhere.
    const FAR = -1e5
    let px = FAR
    let py = FAR
    let lastMove = 0
    const rings: { x: number; y: number; t: number }[] = []

    // A soft fade toward the edges and around the heading, so the field frames
    // the middle instead of sitting under the words at full strength.
    const vignette = (x: number, y: number) => {
      const dx = (x - w / 2) / (w * 0.62)
      const dy = (y - h * 0.42) / (h * 0.7)
      const d = Math.sqrt(dx * dx + dy * dy)
      return Math.max(0, 1 - d * d) * 0.85 + 0.15
    }

    let baseR = BASE_R
    const paths: Path2D[][] = [[], []]
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h)
      baseR = sharp ? BASE_R : 0.7
      for (let c = 0; c < 2; c++) for (let l = 0; l < LEVELS; l++) paths[c]![l] = new Path2D()
      const n = hx.length
      for (let k = 0; k < n; k++) {
        const x = hx[k]! + ox[k]!
        const y = hy[k]! + oy[k]!
        const g = glow[k]!
        const d = still ? 0 : driftAt(hx[k]!, hy[k]!, t) * (touch ? 0.6 : 1)
        const r = baseR + g * 0.9 + d * 0.5
        const a = Math.min(1, (baseAlpha + d * 0.075) * vignette(hx[k]!, hy[k]!) + g * (touch ? 0.3 : 0.5))
        const level = Math.min(LEVELS - 1, Math.floor(Math.sqrt(a) * LEVELS))
        const path = paths[g > 0.28 ? 1 : 0]![level]!
        path.moveTo(x + r, y)
        path.arc(x, y, r, 0, Math.PI * 2)
      }
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = c === 0 ? base : accent
        for (let l = 0; l < LEVELS; l++) {
          const q = (l + 0.5) / LEVELS
          ctx.globalAlpha = q * q
          ctx.fill(paths[c]![l]!)
        }
      }
      ctx.globalAlpha = 1
    }

    const RADIUS = touch ? 0 : 150
    const step = (t: number, dt: number): boolean => {
      let moving = false
      const n = hx.length
      for (let i = rings.length - 1; i >= 0; i--) if (t - rings[i]!.t > 1600) rings.splice(i, 1)
      for (let k = 0; k < n; k++) {
        const x = hx[k]!
        const y = hy[k]!
        const dx = x - px
        const dy = y - py
        const d = Math.sqrt(dx * dx + dy * dy)
        const near = RADIUS > 0 && d < RADIUS ? 1 - d / RADIUS : 0
        let target = near * near
        let tx = 0
        let ty = 0
        for (const ring of rings) {
          const front = ((t - ring.t) / 1000) * 520
          const rd = Math.hypot(x - ring.x, y - ring.y)
          const band = 1 - Math.abs(rd - front) / 46
          if (band > 0) {
            const fade = 1 - (t - ring.t) / 1600
            target = Math.max(target, band * fade * 0.9)
            if (rd > 0.001) {
              tx += ((x - ring.x) / rd) * band * fade * 7
              ty += ((y - ring.y) / rd) * band * fade * 7
            }
          }
        }

        // Spring toward the target offset; glow eases toward its target.
        const ax = (tx - ox[k]!) * 0.12
        const ay = (ty - oy[k]!) * 0.12
        vx[k] = (vx[k]! + ax) * 0.78
        vy[k] = (vy[k]! + ay) * 0.78
        ox[k] = ox[k]! + vx[k]! * dt
        oy[k] = oy[k]! + vy[k]! * dt
        glow[k] = glow[k]! + (target - glow[k]!) * (target > glow[k]! ? 0.35 : 0.08)
        if (Math.abs(vx[k]!) + Math.abs(vy[k]!) > 0.01 || glow[k]! > 0.005) moving = true
      }
      return moving || rings.length > 0 || t - lastMove < 400
    }

    let frame = 0
    let last = 0
    let drawn = 0
    const tick = (t: number) => {
      frame = 0
      const dt = last ? Math.min(2.5, (t - last) / 16.67) : 1
      last = t
      const busy = step(t, dt)
      // With only the slow drift moving, every other frame is enough.
      if (busy || t - drawn > 28) {
        draw(t)
        drawn = t
      }
      wake()
    }
    const wake = () => {
      if (!frame && !document.hidden && !still) frame = requestAnimationFrame(tick)
    }

    readColours()
    layout()
    if (still) {
      draw(0)
    }

    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      if (x < 0 || y < 0 || x > r.width || y > r.height) {
        if (px !== FAR) onLeave()
        return
      }
      px = x
      py = y
      lastMove = performance.now()
      wake()
    }
    const onLeave = () => {
      px = FAR
      py = FAR
      wake()
    }
    const onDown = (e: PointerEvent) => {
      const r = host.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      if (x < 0 || y < 0 || x > r.width || y > r.height) return
      rings.push({ x, y, t: performance.now() })
      if (rings.length > 4) rings.shift()
      wake()
    }
    const onVisible = () => {
      if (document.hidden) {
        cancelAnimationFrame(frame)
        frame = 0
        last = 0
      } else wake()
    }
    const ro = new ResizeObserver(() => {
      layout()
      if (still) draw(0)
      else wake()
    })
    ro.observe(host)
    const themeWatch = new MutationObserver(() => {
      readColours()
      if (still) draw(0)
      else wake()
    })
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })

    if (!still) {
      // Listen on the window: the field lies under the page and takes no
      // pointer events of its own. Passive, so it never holds up a scroll or a key.
      if (!touch) window.addEventListener('pointermove', onMove, { passive: true })
      if (!touch) document.documentElement.addEventListener('pointerleave', onLeave, { passive: true })
      window.addEventListener('pointerdown', onDown, { passive: true })
      document.addEventListener('visibilitychange', onVisible)
      wake()
    }
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      themeWatch.disconnect()
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('pointerdown', onDown)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [touch])

  return <canvas ref={canvasRef} aria-hidden data-dot-field="" className={className ?? 'pointer-events-none absolute inset-0'} />
})
