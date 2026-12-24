import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { OldWay, Ticks, oldWayCaptions, oldWayFrames, type OldWayScene } from './OldWay'
import { OldWayTestDrive, oldWayTestDriveCaptions, oldWayTestDriveFrames, type OldWayTestDriveScene } from './OldWayTestDrive'
import { AbsoluteFill, Img, Sequence, continueRender, delayRender, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'

/** What the filming step wrote down (record.mjs `film`). Positions are the app's own pixels. */
export interface Track {
  fps: number
  w: number
  h: number
  touch: boolean
  frames: number
  /** Per frame: x, y, size (0 hidden), and how far a finger is pressed. */
  cursor: Array<[number, number, number, number]>
  clicks: Array<{ f: number; x: number; y: number }>
  keys: Array<{ f: number; parts: string[]; hold: number }>
  zooms: Array<{ f: number; z: number; cx: number; cy: number }>
  captions: Array<{ f: number; text: string | null }>
  /** Where the film cuts to another shot (record.mjs `stage.shot`); none, it is one shot. */
  shots?: Shot[]
}

/** A box of the app's pixels, or of the picture's. */
type Box = { x: number; y: number; w: number; h: number }

/** One shot of the film, from frame `f` on: taps or the mouse, and the part of the picture shown in a phone's frame. */
interface Shot {
  f: number
  touch: boolean
  phone: { x: number; y: number; width: number; height: number } | null
}

export interface Card {
  kicker?: string
  lines: string[]
  seconds: number
  /** Cross the lines out before the card leaves. */
  strike?: boolean
  /** Words of the lines drawn in the accent gradient. */
  accent?: string
}

export type ClipProps = {
  format: 'wide' | 'tall'
  width: number
  height: number
  /** Where the frames and the fonts are served from. */
  base: string
  track: Track
  /** What plays before the app: text cards, and scenes drawn here. */
  intro: Array<Card | Scene>
  headline: string
  outro: { line: string }
  /** The frame the app's film starts on. Worked out here (index.tsx), read back by record.mjs to place the cover. */
  appStart?: number
}

const ENTER = 20
const OUTRO = 130
/** A scene drawn here, acting out the old way before the app. */
type Scene = OldWayScene | OldWayTestDriveScene
const sceneFrames = (s: Scene) => (s.scene === 'old-way' ? oldWayFrames(s) : oldWayTestDriveFrames(s))
const sceneCaptions = (s: Scene) => (s.scene === 'old-way' ? oldWayCaptions(s) : oldWayTestDriveCaptions(s))
const partFrames = (part: Card | Scene, fps: number) => ('scene' in part ? sceneFrames(part) : Math.round(part.seconds * fps))
const introFrames = (p: ClipProps) => p.intro.reduce((n, part) => n + partFrames(part, p.track.fps), 0)
export const clipFrames = (p: ClipProps) => introFrames(p) + ENTER + p.track.frames + OUTRO
/** The frame of the finished clip that shows the film's first frame. */
export const appStart = (p: ClipProps) => introFrames(p) + ENTER

const SANS = 'Geist, system-ui, sans-serif'
const MONO = '"Geist Mono", ui-monospace, monospace'
const TEXT = '#eceef4'
const DIM = 'rgba(236, 238, 244, 0.5)'
const ACCENT = '#4f8ef7'
/** Words picked out on a card wear the app's accent (theme.css `accent-text`). */
const ACCENT_TEXT = '#7aaafa'
const SOFT = { damping: 200 }
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const

/** Where the app's window sits in each format, in picture pixels. */
export const LAYOUT = {
  wide: { x: 192, y: 118, w: 1536, radius: 20, caption: { y: 59, size: 50, width: 1536 }, card: 104 },
  tall: { x: 60, y: 350, w: 960, radius: 30, caption: { y: 228, size: 74, width: 960 }, card: 96 },
}

export function useFonts(base: string) {
  const [handle] = useState(() => delayRender('fonts'))
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const faces = [
      new FontFace('Geist', `url(${base}/geist-latin-wght-normal.woff2)`, { weight: '100 900' }),
      new FontFace('Geist Mono', `url(${base}/geist-mono-latin-wght-normal.woff2)`, { weight: '100 900' }),
    ]
    Promise.all(faces.map((f) => f.load()))
      .then((loaded) => loaded.forEach((f) => document.fonts.add(f)))
      .finally(() => setReady(true))
  }, [base])
  // Only once everything is drawn again: whatever measures its words did so with the wrong font before.
  useEffect(() => {
    if (ready) continueRender(handle)
  }, [ready, handle])
}

/**
 * The app's own ground (theme.css `canvas`) with the site's drawing-board grid
 * on it: fine lines, a dot where they cross, fading out toward the edges, and
 * one quiet blue light behind the window. The grid drifts slowly, so the
 * picture never sits still.
 */
export function Backdrop() {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const t = frame / 60
  const cell = 64
  const drift = (t * 5) % cell
  const line = 'rgba(200, 215, 255, 0.085)'
  const fade = 'radial-gradient(ellipse 75% 70% at 50% 46%, black 30%, transparent 100%)'
  const glow = Math.max(width, height) * 0.62
  return (
    <AbsoluteFill style={{ background: 'linear-gradient(180deg, #080c13 0%, #04060b 70%)', overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          left: width / 2 - glow,
          top: height * 0.46 - glow,
          width: 2 * glow,
          height: 2 * glow,
          background: 'radial-gradient(closest-side, rgba(79, 142, 247, 0.13), rgba(79, 142, 247, 0.04) 55%, transparent)',
          opacity: 0.85 + 0.15 * Math.sin(t * 0.5),
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px), radial-gradient(circle at 0.5px 0.5px, rgba(200, 215, 255, 0.5) 1.8px, transparent 2.6px)`,
          backgroundSize: `${cell}px ${cell}px`,
          backgroundPosition: `${width / 2}px ${drift}px, ${width / 2}px ${drift}px, ${width / 2 - 0.5}px ${drift - 0.5}px`,
          maskImage: fade,
          WebkitMaskImage: fade,
        }}
      />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 46%, transparent 50%, rgba(2, 3, 6, 0.55) 100%)' }} />
    </AbsoluteFill>
  )
}

/** Words that rise into place one after another. */
export function Words({ text, from = 0, step = 3, accent }: { text: string; from?: number; step?: number; accent?: string }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const lit = new Set((accent ?? '').toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z']/g, '')).filter(Boolean))
  return (
    <>
      {text.split(' ').map((word, i) => {
        const p = spring({ frame: frame - from - i * step, fps, config: { damping: 200, stiffness: 170 } })
        const on = lit.has(word.toLowerCase().replace(/[^a-z']/g, ''))
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              whiteSpace: 'pre',
              opacity: p,
              transform: `translateY(${(1 - p) * 0.4}em)`,
              filter: p < 0.98 ? `blur(${(1 - p) * 10}px)` : undefined,
              ...(on ? { color: ACCENT_TEXT } : {}),
            }}
          >
            {word + ' '}
          </span>
        )
      })}
    </>
  )
}

function Logo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="4 4.4 24 23.2">
      <path fillRule="evenodd" clipRule="evenodd" d="M6.4 25.2 V6.8 H11.2 V10.8 H13.6 V6.8 H18.4 V10.8 H20.8 V6.8 H25.6 V25.2 H6.4 Z M13.2 14 L20.4 18 L13.2 22 Z" fill={TEXT} />
    </svg>
  )
}

/** A full-picture text card. Rendered inside a Sequence, so frame 0 is its first frame. */
export function TextCard({ card, size, frames }: { card: Card; size: number; frames: number }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const out = interpolate(frame, [frames - 14, frames - 2], [0, 1], clamp)
  const gap = 20
  const strikeAt = (card.kicker ? 10 : 0) + card.lines.length * gap + 18
  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '0 9%',
        opacity: 1 - out,
        transform: `translateY(${-out * 46}px) scale(${1 - out * 0.03})`,
        filter: out > 0 ? `blur(${out * 10}px)` : undefined,
      }}
    >
      {card.kicker ? (
        <div style={{ fontFamily: MONO, fontSize: size * 0.24, letterSpacing: '0.2em', textTransform: 'uppercase', color: '#7aaafa', marginBottom: size * 0.5, opacity: spring({ frame, fps, config: SOFT }) }}>
          {card.kicker}
        </div>
      ) : null}
      {card.lines.map((line, i) => {
        const from = (card.kicker ? 10 : 0) + i * gap
        const struck = card.strike ? spring({ frame: frame - strikeAt - i * 5, fps, config: { damping: 200, stiffness: 140 } }) : 0
        return (
          <div key={i} style={{ position: 'relative', fontFamily: SANS, fontSize: size, fontWeight: 620, lineHeight: 1.14, letterSpacing: '-0.04em', color: TEXT, opacity: 1 - struck * 0.62, textWrap: 'balance' as never }}>
            {/* The line through the words is the span's own background, so a line that wraps is crossed out row by row. */}
            <span style={card.strike ? { backgroundImage: `linear-gradient(${TEXT}, ${TEXT})`, backgroundRepeat: 'no-repeat', backgroundPosition: '0 56%', backgroundSize: `${struck * 100}% 0.055em`, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' } : undefined}>
              <Words text={line} from={from} accent={card.accent} />
            </span>
          </div>
        )
      })}
    </AbsoluteFill>
  )
}

/**
 * The camera at a frame of the footage: each zoom the script asked for is eased
 * into from the one before. A shot starting at `cut` starts where the zooms
 * before it asked, with no move across the cut.
 */
function camera(track: Track, f: number, fps: number, cut = 0) {
  let cam = { z: 1, cx: track.w / 2, cy: track.h / 2 }
  for (const zoom of track.zooms) {
    if (zoom.f > f) break
    const p = zoom.f < cut ? 1 : spring({ frame: f - zoom.f, fps, config: { damping: 200, stiffness: 46, mass: 1.15 } })
    cam = { z: cam.z + (zoom.z - cam.z) * p, cx: cam.cx + (zoom.cx - cam.cx) * p, cy: cam.cy + (zoom.cy - cam.cy) * p }
  }
  return cam
}

export function Arrow({ scale }: { scale: number }) {
  return (
    <svg width={34 * scale} height={34 * scale} viewBox="0 0 32 32" style={{ filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.5))', overflow: 'visible' }}>
      <path d="M6 3.5 L6 25 L11.4 20.2 L15 28.3 L18.9 26.6 L15.3 18.6 L22.6 18.6 Z" fill="#0b0d12" stroke="#ffffff" strokeWidth="1.9" strokeLinejoin="round" />
    </svg>
  )
}

/** The shot the film is in at frame `f`: the whole film's own when it never cuts. */
function shotAt(track: Track, f: number): Shot {
  return [...(track.shots ?? [])].reverse().find((s) => s.f <= f) ?? { f: 0, touch: track.touch, phone: null }
}

/** The phone's frame: a plain rounded slab around the phone's screen, its border as wide as this. */
const PHONE_BEZEL = 12
const PHONE_RADIUS = 52

/**
 * Where a shot is drawn: `view`, the part of the footage it shows, and `box`,
 * the place in the picture it fills. The app's window, or for a phone shot the
 * phone's screen, as tall as the window and centred in the picture.
 */
function shotPlace(props: ClipProps, shot: Shot): { view: Box; box: Box & { radius: number } } {
  const { track, format, width } = props
  const L = LAYOUT[format]
  const H = (track.h * L.w) / track.w
  const p = shot.phone
  if (!p) return { view: { x: 0, y: 0, w: track.w, h: track.h }, box: { x: L.x, y: L.y, w: L.w, h: H, radius: L.radius } }
  const h = H - 2 * PHONE_BEZEL
  const w = (h * p.width) / p.height
  return { view: { x: p.x, y: p.y, w: p.width, h: p.height }, box: { x: (width - w) / 2, y: L.y + PHONE_BEZEL, w, h, radius: PHONE_RADIUS - PHONE_BEZEL } }
}

/** The outside of what a shot is drawn in: the window, or the phone's frame. */
const outerBox = (props: ClipProps, shot: Shot): Box => {
  const { box } = shotPlace(props, shot)
  const b = shot.phone ? PHONE_BEZEL : 0
  return { x: box.x - b, y: box.y - b, w: box.w + 2 * b, h: box.h + 2 * b }
}

/** The edge and shadow of the app's window. */
export const WINDOW_RING = '0 0 0 1px rgba(255,255,255,0.11), 0 0 0 9px rgba(255,255,255,0.028), 0 60px 150px rgba(0,0,0,0.7), 0 0 140px rgba(79,142,247,0.1)'

/** The filmed app in its window (or a phone shot in the phone's frame), with the camera, the cursor and the clicks. */
export function AppWindow({ props, f }: { props: ClipProps; f: number }) {
  const { track, base } = props
  const { fps } = useVideoConfig()
  const at = Math.max(0, Math.min(track.frames - 1, f))
  const shot = shotAt(track, at)
  const { view, box } = shotPlace(props, shot)
  const s = box.w / view.w
  const cam = camera(track, at, fps, shot.f)
  const k = s * cam.z
  // Keep the app covering its window however far the camera is asked to look to a side.
  const left = Math.min(0, Math.max(box.w - view.w * k, box.w / 2 - (cam.cx - view.x) * k))
  const top = Math.min(0, Math.max(box.h - view.h * k, box.h / 2 - (cam.cy - view.y) * k))
  const place = (x: number, y: number) => ({ x: left + (x - view.x) * k, y: top + (y - view.y) * k })
  const [cx, cy, size, press] = track.cursor[at] ?? [0, 0, 0, 0]
  const c = place(cx, cy)
  const seen = track.cursor.findIndex((p) => p[2] > 0)
  const cursorIn = seen < 0 ? 0 : interpolate(at - seen, [0, 14], [0, 1], clamp)
  const ring = WINDOW_RING
  const screen = (
    <div
      style={{
        position: 'absolute',
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        borderRadius: box.radius,
        overflow: 'hidden',
        background: '#04060b',
        ...(shot.phone ? {} : { boxShadow: ring }),
      }}
    >
      <Img
        src={`${base}/frames/${String(at).padStart(5, '0')}.png`}
        style={{ position: 'absolute', left: 0, top: 0, width: track.w, height: track.h, maxWidth: 'none', transformOrigin: '0 0', transform: `translate(${left - view.x * k}px, ${top - view.y * k}px) scale(${k})` }}
      />
      {track.clicks.map((click, i) => {
        const age = at - click.f
        if (age < 0 || age > 34) return null
        const p = interpolate(age, [0, 34], [0, 1], { ...clamp, easing: (t) => 1 - Math.pow(1 - t, 3) })
        const o = place(click.x, click.y)
        const r = (shotAt(track, click.f).touch ? 54 : 30) * (0.35 + p * 0.9) * Math.sqrt(cam.z)
        return <div key={i} style={{ position: 'absolute', left: o.x - r, top: o.y - r, width: 2 * r, height: 2 * r, borderRadius: '50%', background: `rgba(255,255,255,${0.2 * (1 - p)})`, boxShadow: `0 0 0 2px rgba(255,255,255,${0.7 * (1 - p)})` }} />
      })}
      {shot.touch ? (
        <div style={{ position: 'absolute', left: c.x - 36, top: c.y - 36, width: 72, height: 72, borderRadius: '50%', background: 'rgba(255,255,255,0.3)', boxShadow: '0 0 0 2.5px rgba(255,255,255,0.75), 0 6px 20px rgba(0,0,0,0.4)', opacity: size > 0 ? press : 0, transform: `scale(${1.25 - 0.25 * press})` }} />
      ) : (
        <div style={{ position: 'absolute', left: c.x, top: c.y, opacity: size > 0 ? cursorIn : 0, transformOrigin: '0 0', transform: `translate(${-6 * 1.06}px, ${-3.5 * 1.06}px) scale(${(size || 1) * (0.85 + 0.2 * cam.z)})` }}>
          <Arrow scale={1} />
        </div>
      )}
      <div style={{ position: 'absolute', inset: 0, borderRadius: box.radius, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)', pointerEvents: 'none' }} />
    </div>
  )
  if (!shot.phone) return screen
  // A phone shot: the screen in a plain slab of the window's own ground and ring. No device is drawn.
  const o = outerBox(props, shot)
  return (
    <>
      <div style={{ position: 'absolute', left: o.x, top: o.y, width: o.w, height: o.h, borderRadius: PHONE_RADIUS, background: '#0b0f17', boxShadow: ring }} />
      {screen}
    </>
  )
}

/** How long a cut to another shot dissolves, in frames. */
export const CUT = 14

/** The film at frame `f`; just after a cut, the last frame of the shot before dissolves away over it. */
function Film({ props, f }: { props: ClipProps; f: number }) {
  const shot = shotAt(props.track, f)
  const age = f - shot.f
  const fading = (props.track.shots ?? []).length > 0 && shot.f > 0 && age >= 0 && age < CUT
  return (
    <>
      <AppWindow props={props} f={f} />
      {fading ? (
        <div style={{ position: 'absolute', inset: 0, opacity: 1 - interpolate(age, [0, CUT], [0, 1], { ...clamp, easing: (t) => t * t * (3 - 2 * t) }) }}>
          <AppWindow props={props} f={shot.f - 1} />
        </div>
      ) : null}
    </>
  )
}

/** The keys being pressed, as caps under the window. */
export function Keys({ track, f, y }: { track: Track; f: number; y: number }) {
  const { fps } = useVideoConfig()
  const key = [...track.keys].reverse().find((k) => k.f <= f && f < k.f + k.hold + 16)
  if (!key) return null
  const age = f - key.f
  const p = spring({ frame: age, fps, config: { damping: 16, stiffness: 240, mass: 0.6 } })
  const out = interpolate(age, [key.hold, key.hold + 14], [0, 1], clamp)
  const down = interpolate(age, [6, 11, 20], [0, 1, 0], clamp)
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: y, display: 'flex', justifyContent: 'center', opacity: Math.min(1, p * 1.4) * (1 - out), transform: `translateY(${(1 - p) * 18 + out * 8}px) scale(${0.9 + 0.1 * p})` }}>
      <div style={{ display: 'flex', gap: 10 }}>
        {key.parts.map((part, i) => (
          <div
            key={i}
            style={{
              fontFamily: SANS,
              fontSize: 26,
              fontWeight: 600,
              color: TEXT,
              minWidth: 34,
              textAlign: 'center',
              padding: '15px 20px',
              borderRadius: 14,
              background: 'linear-gradient(#333b4e, #1d2230)',
              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.18), 0 0 0 1px rgba(255,255,255,0.08), 0 ${5 - 4 * down}px 0 #0b0e14, 0 16px 40px rgba(0,0,0,0.5)`,
              transform: `translateY(${4 * down}px)`,
            }}
          >
            {part}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The line of words above the window: the newest one the script set. */
export function Caption({ captions, format, f }: { captions: Array<{ f: number; text: string | null }>; format: 'wide' | 'tall'; f: number }) {
  const C = LAYOUT[format].caption
  const { width } = useVideoConfig()
  const i = captions.findLastIndex((c) => c.f <= f)
  if (i < 0) return null
  const cap = captions[i]!
  const next = captions[i + 1]
  if (!cap.text) return null
  const out = next ? interpolate(f, [next.f - 12, next.f - 1], [0, 1], clamp) : 0
  return (
    <div style={{ position: 'absolute', left: (width - C.width) / 2, width: C.width, top: C.y, height: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ fontFamily: SANS, fontSize: C.size, fontWeight: 600, letterSpacing: '-0.035em', lineHeight: 1.1, color: TEXT, textAlign: 'center', textWrap: 'balance' as never, opacity: 1 - out, transform: `translateY(${-out * 14}px)`, filter: out > 0 ? `blur(${out * 6}px)` : undefined }}>
        <Sequence from={cap.f} layout="none">
          <Words text={cap.text} step={2} />
        </Sequence>
      </div>
    </div>
  )
}

export function Brand({ format }: { format: 'wide' | 'tall' }) {
  const { width, height } = useVideoConfig()
  const mark = (size: number): ReactNode => (
    <div style={{ display: 'flex', alignItems: 'center', gap: size * 0.4, fontFamily: SANS, fontSize: size, fontWeight: 600, letterSpacing: '-0.03em', color: TEXT }}>
      <Logo size={size * 1.05} />
      runcastle
    </div>
  )
  if (format === 'wide') {
    return (
      <>
        <div style={{ position: 'absolute', left: 192, top: 1012 }}>{mark(27)}</div>
        <div style={{ position: 'absolute', right: 192, top: 1014, fontFamily: SANS, fontSize: 25, fontWeight: 500, color: DIM }}>runcastle.dev</div>
      </>
    )
  }
  return (
    <>
      <div style={{ position: 'absolute', left: 0, width, top: 54, display: 'flex', justifyContent: 'center', opacity: 0.9 }}>{mark(34)}</div>
      <div style={{ position: 'absolute', left: 0, width, top: height - 96, textAlign: 'center', fontFamily: SANS, fontSize: 34, fontWeight: 500, color: DIM }}>runcastle.dev</div>
    </>
  )
}

/** The app's part of the clip. Rendered inside a Sequence: frame 0 is where the window comes in. */
function AppScene({ props }: { props: ClipProps }) {
  const frame = useCurrentFrame()
  const { fps, height } = useVideoConfig()
  const { track, format } = props
  const f = frame - ENTER
  const enter = spring({ frame, fps, config: { damping: 200, stiffness: 90 } })
  const leave = interpolate(f, [track.frames - 2, track.frames + 22], [0, 1], { ...clamp, easing: (t) => t * t })
  const L = LAYOUT[format]
  const H = (track.h * L.w) / track.w
  const shot = shotAt(track, Math.max(0, Math.min(track.frames - 1, f)))
  return (
    <AbsoluteFill style={{ opacity: 1 - leave, transform: `scale(${1 - leave * 0.05})`, filter: leave > 0 ? `blur(${leave * 14}px)` : undefined }}>
      <div style={{ position: 'absolute', inset: 0, opacity: enter, transform: `translateY(${(1 - enter) * 70}px) scale(${0.94 + 0.06 * enter})`, transformOrigin: `50% ${((L.y + H / 2) / height) * 100}%` }}>
        <Ticks box={shot.phone ? outerBox(props, shot) : { x: L.x, y: L.y, w: L.w, h: H }} />
        <Film props={props} f={f} />
      </div>
      <div style={{ opacity: enter }}>
        <Caption captions={track.captions.length ? track.captions : props.headline ? [{ f: -ENTER, text: props.headline }] : []} format={format} f={f} />
        <Brand format={format} />
        {format === 'wide' ? <Keys track={track} f={f} y={L.y + H - 34} /> : null}
      </div>
    </AbsoluteFill>
  )
}

export function EndCard({ line, format }: { line: string; format: 'wide' | 'tall' }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const big = format === 'wide' ? 120 : 112
  const p = spring({ frame: frame - 4, fps, config: { damping: 200, stiffness: 120 } })
  const url = spring({ frame: frame - 34, fps, config: SOFT })
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '0 9%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: big * 0.3, fontFamily: SANS, fontSize: big, fontWeight: 640, letterSpacing: '-0.045em', color: TEXT, opacity: p, transform: `scale(${0.92 + 0.08 * p})`, filter: p < 0.98 ? `blur(${(1 - p) * 12}px)` : undefined }}>
        <Logo size={big * 0.95} />
        runcastle
      </div>
      {line ? (
        <div style={{ fontFamily: SANS, fontSize: big * 0.4, fontWeight: 500, letterSpacing: '-0.025em', lineHeight: 1.2, color: 'rgba(236,238,244,0.78)', marginTop: big * 0.36, textWrap: 'balance' as never }}>
          <Words text={line} from={16} step={2} />
        </div>
      ) : null}
      <div style={{ fontFamily: MONO, fontSize: big * 0.25, letterSpacing: '0.04em', color: '#7aaafa', marginTop: big * 0.6, opacity: url, transform: `translateY(${(1 - url) * 12}px)` }}>runcastle.dev</div>
    </AbsoluteFill>
  )
}

/** The old way's scene, in the place the app's window will take, with its own line of words above. */
function OldWayPart({ scene, props }: { scene: Scene; props: ClipProps }) {
  const frame = useCurrentFrame()
  const L = LAYOUT[props.format]
  const total = sceneFrames(scene)
  const box = { x: L.x, y: L.y, w: L.w, h: (props.track.h * L.w) / props.track.w, radius: L.radius }
  const tall = props.format === 'tall'
  return (
    <>
      {scene.scene === 'old-way' ? <OldWay scene={scene} box={box} tall={tall} /> : <OldWayTestDrive scene={scene} box={box} tall={tall} />}
      <div style={{ opacity: interpolate(frame, [0, 14, total - 16, total - 4], [0, 1, 1, 0], clamp) }}>
        <Caption captions={sceneCaptions(scene)} format={props.format} f={frame} />
      </div>
    </>
  )
}

export function Clip(props: ClipProps) {
  useFonts(props.base)
  const { fps } = props.track
  const intro = introFrames(props)
  const size = LAYOUT[props.format].card
  let at = 0
  return (
    <AbsoluteFill>
      <Backdrop />
      {props.intro.map((part, i) => {
        const frames = partFrames(part, fps)
        const from = at
        at += frames
        return (
          <Sequence key={i} from={from} durationInFrames={frames}>
            {'scene' in part ? <OldWayPart scene={part} props={props} /> : <TextCard card={part} size={size} frames={frames} />}
          </Sequence>
        )
      })}
      <Sequence from={intro} durationInFrames={ENTER + props.track.frames + 24}>
        <AppScene props={props} />
      </Sequence>
      <Sequence from={intro + ENTER + props.track.frames + 14}>
        <EndCard line={props.outro.line} format={props.format} />
      </Sequence>
    </AbsoluteFill>
  )
}
