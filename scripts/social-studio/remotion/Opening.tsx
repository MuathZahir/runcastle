import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import opening from '../launch/opening.json'
import { Arrow, Backdrop, Words, useFonts } from './Clip'

/**
 * The launch film's opening: one working day of minding coding agents, acted
 * out on a plain desktop. Six terminals, all called "agent", and a small
 * writing app. None of it is a runcastle screen, and none copies a real
 * product.
 *
 * Every moment is a number of seconds in launch/opening.json, which the sound
 * is placed from too (launch/mix.mjs), so picture and sound cannot drift apart.
 */
const B = opening.beats
export const openingSeconds = opening.seconds

const SANS = 'Geist, system-ui, sans-serif'
const MONO = '"Geist Mono", ui-monospace, monospace'
const TEXT = '#eceef4'
const DIM = '#7f899b'
const AMBER = '#e8b04b'
const GREEN = '#5fc992'
const BLUE = '#4f8ef7'
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const between = (t: number, from: number, to: number, a = 0, b = 1) => interpolate(t, [from, to], [a, b], clamp)

/**
 * The desk is as large as the picture; these are places on it. The last window
 * is the one that has been waiting: the fifth covers its question until you
 * find it.
 */
const W = 1920
const H = 1080
const WINDOWS = [
  { x: 64, y: 128, w: 820, h: 410 },
  { x: 560, y: 384, w: 700, h: 330 },
  { x: 1070, y: 150, w: 790, h: 390 },
  { x: 100, y: 652, w: 710, h: 360 },
  { x: 830, y: 684, w: 820, h: 350 },
  { x: 1180, y: 560, w: 700, h: 420 },
] as const
/** The first window while you argue with it, and the app beside it. */
const TALL = 690
const APP = { x: 920, y: 128, w: 880, h: 690 }

interface Line {
  text: string
  color?: string
  /** Draws the typing cursor after it. */
  caret?: boolean
  /** Words still to be typed. They hold their place, so a word never jumps to the next line half typed. */
  rest?: string
}
const typed = (t: number, [from, to]: number[], text: string) => {
  const n = Math.ceil(between(t, from!, to!) * text.length)
  return { text: '> ' + text.slice(0, n), rest: text.slice(n), color: '#ffffff', caret: t < to! + 0.12 }
}
const dots = (t: number) => '.'.repeat(1 + (Math.floor(t * 3) % 3))
const count = (t: number, from: number, to: number, a: number, b: number) => Math.round(between(t, from, to, a, b))

/** What each window says at a moment. */
const BODIES: Array<(t: number) => Line[]> = [
  (t) => {
    const out: Line[] = [{ text: '~/pagekiln $ agent', color: DIM }, typed(t, B.request, 'Add team plans: invite people, and pay per seat.')]
    if (t > B.onIt) out.push({ text: t < B.done ? `On it. Reading how accounts work today${dots(t)}` : 'On it. Reading how accounts work today.', color: DIM })
    if (t > B.done) out.push({ text: '✓ Done! Team plans are ready.', color: GREEN })
    if (t > B.tell[0]!) out.push(typed(t, B.tell, 'it’s broken'))
    if (t > B.right) out.push({ text: 'You’re right! Fixed now.' })
    if (t > B.tellAgain[0]!) out.push(typed(t, B.tellAgain, 'still broken'))
    if (t > B.rightAgain) out.push({ text: 'You’re right! Fixed now.' })
    if (t > B.tellThird[0]!) out.push(typed(t, B.tellThird, 'STILL broken'))
    if (t > B.rightThird) out.push({ text: 'You’re right!' })
    if (t > B.needsYou[0]!) out.push({ text: '✓ Done! (probably)', color: GREEN })
    return out
  },
  (t) => [
    { text: '~/pixelpond $ agent', color: DIM },
    { text: `Running tests${dots(t)}` },
    { text: `${count(t, B.open[1]!, B.wrong, 12, 128)} passed, ${count(t, B.open[1]!, B.wrong, 119, 3)} to go`, color: DIM },
    ...(t > B.wrong && t < B.needsYou[1]! ? [{ text: 'Nothing needed from you.', color: DIM }] : []),
    ...(t > B.needsYou[1]! ? [{ text: 'It’s broken again. Look?', color: '#ffffff' }] : []),
  ],
  (t) => [
    { text: '~/ledgerline $ agent', color: DIM },
    { text: 'Editing src/auth/session.ts' },
    t > B.needsYou[2]! ? { text: 'Which database should I use?', color: '#ffffff' } : { text: `+ ${count(t, B.open[2]!, 9, 3, 41)}  - ${count(t, B.open[2]!, 9, 0, 12)}`, color: DIM },
  ],
  (t) => [
    { text: '~/fernpost $ agent', color: DIM },
    { text: `Reading ${count(t, B.open[3]!, 8, 1, 14)} files` },
    { text: t > B.needsYou[3]! ? 'I lost the context.' : `Thinking${dots(t)}`, color: t > B.needsYou[3]! ? '#ffffff' : DIM },
    ...(t > B.needsYou[3]! ? [{ text: 'What were we building?', color: '#ffffff' }] : []),
  ],
  (t) => [
    { text: '~/tidewater $ agent', color: DIM },
    { text: 'Updating the docs' },
    { text: 'Edited README.md', color: DIM },
    ...(t > B.needsYou[4]! ? [{ text: 'Can I run the tests?', color: '#ffffff' }] : []),
  ],
  (t) => {
    const out: Line[] = [{ text: '~/larkmap $ agent', color: DIM }]
    if (t < B.ping) return [...out, { text: `Installing packages${dots(t)}` }]
    if (t > B.needsYou[5]!) return [...out, { text: 'Migration finished.', color: DIM }, { text: 'Can I delete this file?', color: '#ffffff' }]
    const yes = t > B.yes
    out.push({ text: 'Can I run the migration?', color: '#ffffff' }, { text: yes ? '› 1. Yes' : '  1. Yes', color: yes ? '#7aaafa' : undefined }, { text: '  2. No', color: yes ? DIM : undefined })
    out.push(yes ? { text: `Running${dots(t)}`, color: DIM } : { text: `Waiting for you · 3h ${t > B.found ? 12 : 11}m`, color: AMBER })
    return out
  },
]

interface Move {
  t: number
  d: number
  x: number
  y: number
  z: number
}
/** The camera: where it goes, when, and for how long. It rests between moves. */
const CAMERA: Move[] = [
  { t: 0, d: 0, x: 474, y: 333, z: 1.72 },
  { t: B.pullOut, d: 1.9, x: 960, y: 560, z: 1 },
  { t: B.wrong - 0.75, d: 1.0, x: 900, y: 600, z: 1.16 },
  { t: B.found, d: 0.95, x: 1530, y: 770, z: 1.85 },
  { t: B.toDone, d: 1.05, x: 932, y: 473, z: 1.03 },
  { t: B.pullBack, d: 1.2, x: 960, y: 560, z: 0.97 },
]
const FINAL_CREEP = 0.05

/** Where the pointer goes, on the desk. It eases into each place and arrives at `t + d`. */
const POINTER = [
  { t: 0, d: 0, x: 1180, y: 1000 },
  { t: B.wrong - 0.65, d: 0.55, x: 985, y: 450 },
  { t: B.wrongAgain - 0.55, d: 0.47, x: 470, y: 890 },
  { t: B.found - 0.55, d: 0.47, x: 1735, y: 610 },
  { t: B.yes - 0.6, d: 0.5, x: 1420, y: 768 },
  { t: B.look - 0.75, d: 0.6, x: 1240, y: 640 },
  { t: B.send - 0.65, d: 0.55, x: 1158, y: 506 },
  { t: B.pullBack + 0.2, d: 0.9, x: 970, y: 280 },
]
const CLICKS = [B.wrong, B.wrongAgain, B.found, B.yes, B.send, B.retry, B.retryAgain]

function along(moves: Array<{ t: number; d: number; x: number; y: number; z?: number }>, t: number) {
  let at = { x: moves[0]!.x, y: moves[0]!.y, z: moves[0]!.z ?? 1 }
  for (const m of moves) {
    if (m.t > t) break
    const p = m.d ? inOut(Math.min(1, (t - m.t) / m.d)) : 1
    const z = m.z ?? 1
    // Zoom moves by ratio, so it feels even all the way.
    at = { x: at.x + (m.x - at.x) * p, y: at.y + (m.y - at.y) * p, z: at.z * Math.pow(z / at.z, p) }
  }
  return at
}

/** The time of day on the clock, in minutes, at moments of the film. It runs on between them. */
const CLOCK: Array<[number, number]> = [
  [0, 544],
  [2.5, 545],
  [4.3, 680],
  [4.9, 926],
  [B.found, 927],
  [B.toDone, 929],
  [B.done, 962],
  [B.error, 964],
  [B.rightThird, 1058],
  [19, 1127],
]
function Clock({ t }: { t: number }) {
  const m = Math.floor(interpolate(t, CLOCK.map((c) => c[0]), CLOCK.map((c) => c[1]), clamp))
  const h = Math.floor(m / 60)
  return (
    <div style={{ position: 'absolute', right: 48, top: 34, padding: '10px 22px', borderRadius: 14, background: 'rgba(14,19,30,0.92)', border: '1px solid rgba(200,215,255,0.14)', fontFamily: MONO, fontSize: 36, fontWeight: 500, color: '#c9d0de', opacity: between(t, 0.1, 0.5) }}>
      {((h + 11) % 12) + 1}:{String(m % 60).padStart(2, '0')} {h < 12 ? 'AM' : 'PM'}
    </div>
  )
}

function Frame({ style, title, tag, light, children }: { style: CSSProperties; title: ReactNode; tag?: ReactNode; light?: boolean; children: ReactNode }) {
  return (
    <div style={{ position: 'absolute', borderRadius: 18, overflow: 'hidden', background: light ? '#faf8f6' : '#10141c', ...style }}>
      <div style={{ position: 'relative', height: 54, display: 'flex', alignItems: 'center', gap: 11, padding: '0 20px', background: light ? '#efebe6' : '#191e28', fontFamily: MONO, fontSize: 24, color: light ? '#6f655c' : '#98a2b4' }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ width: 14, height: 14, borderRadius: 14, background: light ? '#cfc7be' : '#3a4252' }} />
        ))}
        <div style={{ position: 'absolute', left: 0, right: 0, textAlign: 'center' }}>{title}</div>
        {tag}
      </div>
      {children}
    </div>
  )
}

/** How far a window is lit: 1 in front, less when another has your eye. */
function focusAt(t: number): number | null {
  if (t >= B.pullBack) return null
  if (t >= B.toDone) return 0
  if (t >= B.found) return 5
  if (t >= B.wrongAgain) return 3
  if (t >= B.wrong) return 1
  return null
}
const FOCUS_CHANGES = [B.wrong, B.wrongAgain, B.found, B.toDone, B.pullBack]

const FOCUSED = [1, 3, 5, 0] as const
/** When a window last came to the front: as it opened, when you clicked it, or when it asked for you. */
const raisedAt = (i: number, t: number) => Math.max(...[B.open[i]!, ...FOCUS_CHANGES.filter((_, n) => FOCUSED[n] === i), B.needsYou[i]!].filter((r) => r <= t), 0)

/** A terminal line: how many characters fit in a window's width, and how tall a row and the gap after a line are. */
const CHAR = 18
const ROW = 42.6
const GAP = 9

function Terminal({ i, t }: { i: number; t: number }) {
  const { fps } = useVideoConfig()
  const opened = B.open[i]!
  if (t < opened) return null
  const box = WINDOWS[i]!
  const enter = spring({ frame: (t - opened) * fps, fps, config: { damping: 22, stiffness: 260, mass: 0.8 } })
  const changed = [...FOCUS_CHANGES].reverse().find((c) => c <= t) ?? 0
  const k = between(t, changed, changed + 0.22)
  const now = focusAt(t)
  const before = focusAt(changed - 0.01)
  const lit = (f: number | null) => (f === null || f === i ? 1 : 0)
  const light = changed ? lit(before) + (lit(now) - lit(before)) * k : 1
  const ring = changed ? (before === i ? 1 : 0) * (1 - k) + (now === i ? k : 0) : 0
  const needsAt = B.needsYou[i]!
  const needs = t >= needsAt ? spring({ frame: (t - needsAt) * fps, fps, config: { damping: 16, stiffness: 300, mass: 0.7 } }) : 0
  const tall = i === 0 ? inOut(between(t, B.toDone, B.toDone + 0.8)) - inOut(between(t, B.pullBack, B.pullBack + 0.8)) : 0
  const h = box.h + (TALL - box.h) * tall
  const lines = BODIES[i]!(t)
  const z = 10 + WINDOWS.filter((_, n) => raisedAt(n, t) < raisedAt(i, t)).length
  // A terminal: once the lines are taller than the window, the oldest go, a whole line at a time.
  const tallness = (l: Line) => Math.ceil((l.text + (l.rest ?? '')).length / Math.floor((box.w - 56) / CHAR)) * ROW + GAP
  while (lines.reduce((sum, l) => sum + tallness(l), 0) > h - 54 - 22 - 12) lines.shift()
  const edge = needs ? `rgba(232,176,75,${0.75 * Math.min(1, needs)})` : ring ? BLUE : '#2b3342'
  return (
    <Frame
      title="agent"
      tag={needs ? <div style={{ position: 'absolute', right: 12, padding: '4px 14px', borderRadius: 20, background: AMBER, color: '#191204', fontFamily: SANS, fontSize: 23, fontWeight: 650, transform: `scale(${needs})` }}>needs you</div> : undefined}
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: h,
        zIndex: z,
        opacity: Math.min(1, enter * 1.5),
        transform: `translateY(${(1 - enter) * 40}px) scale(${(0.9 + 0.1 * enter) * (1 + 0.012 * ring) * (1 + 0.03 * needs * (1 - between(t, needsAt, needsAt + 0.35)))})`,
        boxShadow: `0 0 0 ${needs || ring ? 2.5 : 1.5}px ${edge}, 0 30px 80px rgba(0,0,0,0.6)`,
      }}
    >
      <div style={{ position: 'absolute', left: 0, right: 0, top: 54, bottom: 0, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: 30, right: 26, top: 22, fontFamily: MONO, fontSize: 30, lineHeight: `${ROW}px`, color: '#c6ccd8' }}>
          {lines.map((l, n) => (
            <div key={n} style={{ color: l.color, whiteSpace: 'pre-wrap', marginBottom: GAP }}>
              {l.text}
              {l.caret ? (
                <span style={{ position: 'relative' }}>
                  <span style={{ position: 'absolute', left: 3, top: 2, width: 15, height: 32, background: '#dfe4ee' }} />
                </span>
              ) : null}
              {l.rest ? <span style={{ color: 'transparent' }}>{l.rest}</span> : null}
            </div>
          ))}
        </div>
      </div>
      <div style={{ position: 'absolute', inset: 0, background: '#04060b', opacity: 0.62 * (1 - light) }} />
    </Frame>
  )
}

/** pagekiln, the made-up writing app the first agent is working on. */
function WritingApp({ t }: { t: number }) {
  const { fps } = useVideoConfig()
  if (t < B.look || t > B.pullBack + 0.5) return null
  const enter = spring({ frame: (t - B.look) * fps, fps, config: { damping: 22, stiffness: 240, mass: 0.8 } })
  const leave = inOut(between(t, B.pullBack, B.pullBack + 0.45))
  const errors = [B.error, B.errorAgain, B.errorThird]
  const reloads = [B.retry, B.retryAgain]
  const shown = errors.findLast((e) => e <= t)
  const reloading = reloads.some((r, i) => t >= r && t < errors[i + 1]!)
  const err = shown !== undefined && !reloading ? spring({ frame: (t - shown) * fps, fps, config: { damping: 14, stiffness: 420, mass: 0.6 } }) : 0
  const shake = shown !== undefined && !reloading ? Math.sin((t - shown) * 70) * 9 * Math.exp(-(t - shown) * 11) : 0
  const press = [B.send, ...reloads].some((c) => t >= c && t < c + 0.13)
  return (
    <Frame
      light
      title={<span style={{ fontFamily: SANS }}>pagekiln</span>}
      style={{ left: APP.x, top: APP.y, width: APP.w, height: APP.h, zIndex: 40, opacity: Math.min(1, enter * 1.5) * (1 - leave), transform: `translate(${shake}px, ${(1 - enter) * 44 + leave * 60}px) scale(${(0.92 + 0.08 * enter) * (1 - 0.08 * leave)})`, boxShadow: '0 0 0 1px rgba(0,0,0,0.4), 0 36px 90px rgba(0,0,0,0.65)' }}
    >
      <div style={{ padding: '44px 52px', fontFamily: SANS, color: '#241d18' }}>
        <div style={{ fontSize: 50, fontWeight: 680, letterSpacing: '-0.03em' }}>Invite your team</div>
        <div style={{ marginTop: 10, fontSize: 28, color: '#7b7067' }}>They can write and comment with you.</div>
        <div style={{ marginTop: 32, height: 70, borderRadius: 12, border: '2px solid #ddd5cc', background: '#fff', display: 'flex', alignItems: 'center', padding: '0 24px', fontSize: 29 }}>noor@pagekiln.app</div>
        <div style={{ marginTop: 22, display: 'inline-block', padding: '17px 32px', borderRadius: 12, background: press ? '#a8380b' : '#d9480f', color: '#fff', fontSize: 29, fontWeight: 600, transform: `scale(${press ? 0.97 : 1})` }}>Send invite</div>
        {err ? (
          <div style={{ marginTop: 32, padding: '26px 30px', borderRadius: 14, background: '#fde8e7', border: '2px solid #f3b9b5', color: '#a81f14', opacity: Math.min(1, err), transform: `scale(${0.94 + 0.06 * err})`, transformOrigin: '20% 0' }}>
            <div style={{ fontSize: 33, fontWeight: 660 }}>Something went wrong.</div>
            <div style={{ marginTop: 8, fontFamily: MONO, fontSize: 26 }}>TypeError: team is undefined</div>
          </div>
        ) : null}
      </div>
    </Frame>
  )
}

function Toast({ t, from, to, text }: { t: number; from: number; to: number; text: string }) {
  const { fps } = useVideoConfig()
  if (t < from || t > to + 0.3) return null
  const p = spring({ frame: (t - from) * fps, fps, config: { damping: 19, stiffness: 230, mass: 0.8 } })
  const out = inOut(between(t, to, to + 0.3))
  return (
    <div style={{ position: 'absolute', right: 48, top: 114, display: 'flex', alignItems: 'center', gap: 18, padding: '22px 32px', borderRadius: 20, background: '#232a38', border: '1.5px solid #46526b', boxShadow: '0 24px 70px rgba(0,0,0,0.7)', fontFamily: SANS, fontSize: 36, fontWeight: 560, letterSpacing: '-0.02em', color: TEXT, opacity: Math.min(1, p * 1.4) * (1 - out), transform: `translateX(${(1 - p) * 120 + out * 60}px)` }}>
      <div style={{ width: 17, height: 17, borderRadius: 17, background: AMBER, boxShadow: `0 0 0 ${7 * between(t, from, from + 0.5)}px rgba(232,176,75,${0.35 * (1 - between(t, from, from + 0.7))})` }} />
      {text}
    </div>
  )
}

function Desk({ t }: { t: number }) {
  const cam = along(CAMERA, t)
  const z = cam.z * (1 + FINAL_CREEP * between(t, B.pullBack + 1.2, B.cut))
  const at = along(POINTER, t)
  const click = CLICKS.findLast((c) => c <= t)
  const age = click === undefined ? 1 : (t - click) / 0.45
  const down = click !== undefined && t - click < 0.12
  return (
    <>
      <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: `translate(${W / 2 - cam.x * z}px, ${H / 2 - cam.y * z}px) scale(${z})` }}>
        {WINDOWS.map((_, i) => (
          <Terminal key={i} i={i} t={t} />
        ))}
        <WritingApp t={t} />
        <div style={{ position: 'absolute', left: at.x, top: at.y, zIndex: 100, transform: `scale(${1 / z})`, transformOrigin: '0 0', opacity: between(t, B.wrong - 0.7, B.wrong - 0.45) }}>
          {age < 1 ? <div style={{ position: 'absolute', left: -44, top: -44, width: 88, height: 88, borderRadius: 88, border: `3px solid rgba(255,255,255,${0.7 * (1 - age)})`, transform: `scale(${0.3 + 0.7 * (1 - Math.pow(1 - age, 3))})` }} /> : null}
          <div style={{ transform: `translate(-8px, -5px) scale(${down ? 0.88 : 1})`, transformOrigin: '8px 5px' }}>
            <Arrow scale={1.5} />
          </div>
        </div>
      </div>
      <Toast t={t} from={B.ping} to={B.found} text="An agent needs your input" />
      <Toast t={t} from={B.toast} to={B.pullBack + 0.5} text="3 agents need your input" />
      <Clock t={t} />
    </>
  )
}

export function Opening({ base }: { base: string }) {
  useFonts(base)
  const { fps } = useVideoConfig()
  const t = useCurrentFrame() / fps
  const out = between(t, openingSeconds - 0.25, openingSeconds)
  return (
    <AbsoluteFill>
      <Backdrop />
      {t < B.cut ? (
        <Desk t={t} />
      ) : (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', fontFamily: SANS, fontSize: 128, fontWeight: 640, lineHeight: 1.16, letterSpacing: '-0.045em', color: TEXT, opacity: 1 - out, transform: `translateY(${-out * 40}px)` }}>
          <div>
            <Words text="You’re not building." from={B.line * fps} />
          </div>
          <div>
            <Words text="You’re babysitting." from={B.hit * fps - 6} accent="babysitting" />
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  )
}
