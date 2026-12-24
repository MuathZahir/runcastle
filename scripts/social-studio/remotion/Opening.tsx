import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import opening from '../launch/opening.json'
import { Arrow, Words } from './Clip'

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
const openingSeconds = opening.seconds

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
/** A terminal's measures: the title bar, a line of text and the gap after it, the box you write in, the foot. */
const BAR = 50
const ROW = 36
const GAP = 9
const WRITE = 56
const FOOT = 44
const PAD = 13
const APP = { x: 920, y: 128, w: 880, h: 690 }

/** One line of an agent's log. */
interface Line {
  text: string
  color?: string
  /** `you`: what you sent. `say`: the agent talks (a dot in front). `sub`: what came of the line above. `+` and `-`: a changed line of code. */
  kind: 'you' | 'say' | 'sub' | '+' | '-'
  /** The dot's colour. */
  dot?: string
}
/** What the agent stops to ask, in the place where you would write. */
interface Ask {
  question: string
  options: string[]
  /** An amber line under the options. */
  note?: string
}
interface Body {
  lines: Line[]
  ask?: Ask
  /** What is in the box you write in. */
  draft?: string
  /** The foot of the window: which project, and what the agent is doing. */
  project: string
  status: string
  busy?: boolean
}
const draft = (t: number, ranges: number[][], texts: string[]) => {
  const i = ranges.findIndex(([from, to]) => t >= from! && t < to! + 0.1)
  return i < 0 ? '' : texts[i]!.slice(0, Math.ceil(between(t, ranges[i]![0]!, ranges[i]![1]!) * texts[i]!.length))
}
const count = (t: number, from: number, to: number, a: number, b: number) => Math.round(between(t, from, to, a, b))
const you = (text: string): Line => ({ kind: 'you', text, color: '#ffffff' })
const say = (text: string, dot = DIM, color?: string): Line => ({ kind: 'say', text, dot, color })
const sub = (text: string): Line => ({ kind: 'sub', text, color: DIM })

const REQUEST = 'Add team plans: invite people, and pay per seat.'
const WAITING = 'Waiting for you'

/** What each window shows at a moment. */
const BODIES: Array<(t: number) => Body> = [
  (t) => {
    const sent = (range: number[]) => t >= range[1]! + 0.1
    const lines: Line[] = []
    if (sent(B.request)) lines.push(you(REQUEST))
    if (t > B.onIt) lines.push(say('On it. Reading how accounts work today.', BLUE))
    if (t > B.onIt + 0.5) lines.push(say(`Read ${count(t, B.onIt + 0.5, 4.6, 1, 23)} files`))
    if (t > B.toDone) lines.push(say(`Edited 14 files, +612 −48`))
    if (t > B.done) lines.push(say('Done! Team plans are ready.', GREEN, GREEN))
    if (sent(B.tell)) lines.push(you('it’s broken'))
    if (t > B.right) lines.push(say('You’re right! Fixed now.', GREEN))
    if (sent(B.tellAgain)) lines.push(you('still broken'))
    if (t > B.rightAgain) lines.push(say('You’re right! Fixed now.', GREEN))
    if (sent(B.tellThird)) lines.push(you('STILL broken'))
    if (t > B.rightThird) lines.push(say('You’re right!', BLUE))
    if (t > B.needsYou[0]!) lines.push(say('Done! (probably)', GREEN, GREEN))
    const busy = sent(B.request) && t < B.done
    return {
      lines,
      draft: draft(t, [B.request, B.tell, B.tellAgain, B.tellThird], [REQUEST, 'it’s broken', 'still broken', 'STILL broken']),
      project: 'pagekiln',
      busy,
      status: busy ? 'Working' : t > B.needsYou[0]! ? WAITING : 'Ready',
    }
  },
  (t) => ({
    project: 'pixelpond',
    busy: t < B.needsYou[1]!,
    status: t < B.needsYou[1]! ? 'Working' : WAITING,
    lines: [
      say('Running the tests', BLUE),
      sub(`${count(t, B.open[1]!, B.wrong, 12, 128)} passed, ${count(t, B.open[1]!, B.wrong, 119, 3)} to go`),
      ...(t > B.needsYou[1]! ? [say('It’s broken again. Look?', AMBER, '#ffffff')] : t > B.wrong ? [say('Nothing needed from you.')] : []),
    ],
  }),
  (t) => ({
    project: 'ledgerline',
    busy: t < B.needsYou[2]!,
    status: t < B.needsYou[2]! ? 'Working' : WAITING,
    lines: [
      say('Editing src/auth/session.ts', BLUE),
      { kind: '-', text: 'const user = find(id)' },
      ...(t > B.open[2]! + 0.35 ? [{ kind: '+', text: 'const user = await find(id)' } as Line] : []),
      ...(t > B.open[2]! + 0.7 && t < B.needsYou[2]! ? [{ kind: '+', text: 'if (!user) return login()' } as Line] : []),
    ],
    ...(t > B.needsYou[2]! ? { ask: { question: 'Which database should I use?', options: ['Postgres', 'SQLite'] } } : {}),
  }),
  (t) => ({
    project: 'fernpost',
    busy: t < B.needsYou[3]!,
    status: t < B.needsYou[3]! ? 'Working' : WAITING,
    lines: [
      say(`Reading ${count(t, B.open[3]!, 8, 1, 14)} files`, BLUE),
      sub(['src/feed/list.ts', 'src/feed/sort.ts', 'src/feed/cache.ts', 'src/lib/dates.ts'][Math.floor(t * 2) % 4]!),
      ...(t > B.needsYou[3]! ? [say('I lost the context.', AMBER, '#ffffff'), say('What were we building?', AMBER, '#ffffff')] : []),
    ],
  }),
  (t) => ({
    project: 'tidewater',
    busy: t < B.needsYou[4]!,
    status: t < B.needsYou[4]! ? 'Working' : WAITING,
    lines: [say('Updating the docs', BLUE), sub('README.md, +18 −4')],
    ...(t > B.needsYou[4]! ? { ask: { question: 'Can I run the tests?', options: ['Yes', 'No'] } } : {}),
  }),
  (t) => {
    const asks = t >= B.ping && t < B.yes + 0.14
    const last = t > B.needsYou[5]!
    return {
      project: 'larkmap',
      busy: !asks && !last,
      status: asks ? '' : last ? WAITING : 'Working',
      lines: [say('Installing packages', t < B.ping ? BLUE : DIM), sub('41 added'), ...(t >= B.yes + 0.14 ? [say(last ? 'The migration is finished.' : 'Running the migration', last ? DIM : BLUE)] : [])],
      ...(asks ? { ask: { question: 'Can I run the migration?', options: ['Yes', 'No'], note: `Waiting for you · 3h ${t > B.found ? 12 : 11}m` } } : {}),
      ...(last ? { ask: { question: 'Can I delete this file?', options: ['Yes', 'No'] } } : {}),
    }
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
  { t: B.yes - 0.6, d: 0.5, x: 1360, y: 832 },
  { t: B.look - 0.75, d: 0.6, x: 1240, y: 640 },
  { t: B.send - 0.65, d: 0.55, x: 1744, y: 426 },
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
export const CLOCK: Array<[number, number]> = [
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
/** The time of day in the picture's corner. `minutes` counts from midnight. */
export function Clock({ minutes, opacity }: { minutes: number; opacity: number }) {
  const m = Math.floor(minutes)
  const h = Math.floor(m / 60)
  return (
    <div style={{ position: 'absolute', right: 48, top: 34, padding: '10px 22px', borderRadius: 14, background: 'rgba(14,19,30,0.92)', border: '1px solid rgba(200,215,255,0.14)', fontFamily: MONO, fontSize: 36, fontWeight: 500, color: '#c9d0de', opacity }}>
      {((h + 11) % 12) + 1}:{String(m % 60).padStart(2, '0')} {h < 12 ? 'AM' : 'PM'}
    </div>
  )
}

function Frame({ style, title, tag, light, children }: { style: CSSProperties; title: ReactNode; tag?: ReactNode; light?: boolean; children: ReactNode }) {
  return (
    <div style={{ position: 'absolute', borderRadius: 16, overflow: 'hidden', background: light ? '#faf8f6' : 'linear-gradient(#0f131b, #0b0e15)', ...style }}>
      <div style={{ position: 'relative', height: BAR, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px', background: light ? '#efebe6' : 'linear-gradient(#1c222d, #171c26)', borderBottom: `1.5px solid ${light ? '#e0d9d1' : '#0a0d13'}`, fontFamily: SANS, fontSize: 22, fontWeight: 560, color: light ? '#6f655c' : '#aeb7c7' }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ width: 13, height: 13, borderRadius: 13, background: light ? '#cfc7be' : '#3b4353' }} />
        ))}
        {title}
        {tag}
      </div>
      {children}
      {/* The light a window's top edge catches. */}
      {light ? null : <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1.5, background: 'rgba(210,225,255,0.13)' }} />}
    </div>
  )
}

function Spinner({ t, size, color }: { t: number; size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" style={{ transform: `rotate(${t * 400}deg)`, flexShrink: 0 }}>
      <circle cx="10" cy="10" r="7.6" fill="none" stroke={color} strokeOpacity="0.25" strokeWidth="2.6" />
      <path d="M10 2.4 A7.6 7.6 0 0 1 17.6 10" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
    </svg>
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

function LogLine({ line }: { line: Line }) {
  const code = line.kind === '+' || line.kind === '-'
  const mark: CSSProperties = { width: 30, flexShrink: 0 }
  return (
    <div
      style={{
        display: 'flex',
        height: ROW,
        margin: '0 -10px',
        padding: '0 10px',
        borderRadius: line.kind === 'you' ? 7 : 0,
        color: line.color ?? (line.kind === '+' ? '#a9e5c4' : line.kind === '-' ? '#eeb0ac' : '#c9cfdb'),
        background: line.kind === 'you' ? 'rgba(190,210,255,0.09)' : line.kind === '+' ? 'rgba(74,190,130,0.13)' : line.kind === '-' ? 'rgba(226,92,84,0.13)' : undefined,
        whiteSpace: 'pre',
      }}
    >
      {line.kind === 'say' ? (
        <div style={{ ...mark, display: 'flex', alignItems: 'center' }}>
          <div style={{ width: 11, height: 11, borderRadius: 11, background: line.dot }} />
        </div>
      ) : line.kind === 'sub' ? (
        <div style={{ ...mark, position: 'relative' }}>
          <div style={{ position: 'absolute', left: 4.5, top: 0, width: 13, height: ROW / 2, borderLeft: '2px solid #3b4456', borderBottom: '2px solid #3b4456', borderBottomLeftRadius: 5 }} />
        </div>
      ) : (
        <div style={{ ...mark, color: code ? undefined : DIM }}>{code ? (line.kind === '+' ? '+' : '−') : '>'}</div>
      )}
      {line.text}
    </div>
  )
}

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
  const body = BODIES[i]!(t)
  const lines = [...body.lines]
  const z = 10 + WINDOWS.filter((_, n) => raisedAt(n, t) < raisedAt(i, t)).length
  const gapAfter = (n: number) => (['sub', '+', '-'].includes(lines[n + 1]?.kind ?? '') ? 0 : GAP)
  const box2 = body.ask ? PAD * 2 + ROW * (1 + body.ask.options.length + (body.ask.note ? 1 : 0)) : WRITE
  // A terminal: once the lines are taller than the room for them, the oldest go, a whole line at a time.
  while (lines.reduce((sum, _, n) => sum + ROW + gapAfter(n), 0) > h - BAR - 18 - 10 - box2 - FOOT) lines.shift()
  const edge = needs ? `rgba(232,176,75,${0.75 * Math.min(1, needs)})` : ring ? BLUE : '#29303d'
  const waiting = body.status === WAITING || !!body.ask
  return (
    <Frame
      title={<div style={{ position: 'absolute', left: 0, right: 0, textAlign: 'center' }}>agent</div>}
      tag={needs ? <div style={{ position: 'absolute', right: 10, padding: '2px 13px', borderRadius: 20, background: AMBER, color: '#191204', fontSize: 21, fontWeight: 650, transform: `scale(${needs})` }}>needs you</div> : undefined}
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
      <div style={{ position: 'absolute', inset: `${BAR}px 0 0`, overflow: 'hidden', fontFamily: MONO, fontSize: 25, lineHeight: `${ROW}px` }}>
        <div style={{ position: 'absolute', left: 26, right: 26, top: 18 }}>
          {lines.map((l, n) => (
            <div key={n} style={{ marginBottom: gapAfter(n) }}>
              <LogLine line={l} />
            </div>
          ))}
        </div>
        {body.ask ? (
          <div style={{ position: 'absolute', left: 14, right: 14, bottom: FOOT, height: box2, padding: `${PAD - 1.5}px 18px`, borderRadius: 11, border: `1.5px solid ${waiting ? 'rgba(232,176,75,0.5)' : '#2f3746'}`, background: '#12161f' }}>
            <div style={{ color: '#ffffff' }}>{body.ask.question}</div>
            {body.ask.options.map((o, n) => (
              <div key={o} style={{ display: 'flex', margin: '0 -8px', padding: '0 8px', borderRadius: 7, color: n ? '#aab2c1' : '#a9c8ff', background: n ? undefined : `rgba(79,142,247,${i === 5 && t >= B.yes && t < B.yes + 0.14 ? 0.5 : 0.16})` }}>
                <span style={{ width: 30 }}>{n ? '' : '›'}</span>
                {n + 1}. {o}
              </div>
            ))}
            {body.ask.note ? <div style={{ color: AMBER }}>{body.ask.note}</div> : null}
          </div>
        ) : (
          <div style={{ position: 'absolute', left: 14, right: 14, bottom: FOOT, height: WRITE, padding: `${(WRITE - ROW) / 2 - 1.5}px 14px`, borderRadius: 11, border: '1.5px solid #2f3746', background: '#12161f', color: '#ffffff', whiteSpace: 'pre', display: 'flex' }}>
            <span style={{ width: 30, color: DIM }}>{'>'}</span>
            {body.draft}
            <span style={{ width: 13, height: 28, marginTop: 4, marginLeft: 2, background: body.draft || i === 0 ? '#dfe4ee' : '#4a5365' }} />
          </div>
        )}
        <div style={{ position: 'absolute', left: 28, right: 26, bottom: 0, height: FOOT, display: 'flex', alignItems: 'center', gap: 11, fontSize: 19, color: '#6b7486' }}>
          <span style={{ flex: 1 }}>~/{body.project}</span>
          {body.busy ? <Spinner t={t} size={17} color="#8d97aa" /> : null}
          <span style={{ color: waiting ? AMBER : undefined }}>{body.status}</span>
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
  const waiting = reloading || (t >= B.send && t < B.error)
  return (
    <Frame
      light
      title={
        <div style={{ position: 'absolute', left: 92, right: 18, display: 'flex', alignItems: 'center', gap: 14 }}>
          <svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="#8b8077" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16.5 10a6.5 6.5 0 1 1-2-4.7M16.6 2.6v3.6H13" />
          </svg>
          <div style={{ flex: 1, height: 34, borderRadius: 9, background: '#faf8f6', padding: '0 16px', fontSize: 20, lineHeight: '34px', fontWeight: 450 }}>localhost:3000/settings/team</div>
        </div>
      }
      style={{ left: APP.x, top: APP.y, width: APP.w, height: APP.h, zIndex: 40, opacity: Math.min(1, enter * 1.5) * (1 - leave), transform: `translateY(${(1 - enter) * 44 + leave * 60}px) scale(${(0.92 + 0.08 * enter) * (1 - 0.08 * leave)})`, boxShadow: '0 0 0 1px rgba(0,0,0,0.4), 0 36px 90px rgba(0,0,0,0.65)' }}
    >
      <div style={{ fontFamily: SANS, color: '#241d18', letterSpacing: '-0.01em' }}>
        <div style={{ height: 66, padding: '0 28px', display: 'flex', alignItems: 'center', gap: 12, background: '#fff', borderBottom: '1.5px solid #ece6e1', fontSize: 25, fontWeight: 680 }}>
          <div style={{ width: 24, height: 24, borderRadius: 7, background: '#d9480f' }} />
          pagekiln
          <div style={{ marginLeft: 'auto', width: 38, height: 38, borderRadius: 38, background: '#e9ecef', color: '#495057', fontSize: 18, lineHeight: '38px', textAlign: 'center' }}>AR</div>
        </div>
        <div style={{ display: 'flex' }}>
          <div style={{ width: 196, flexShrink: 0, padding: '28px 16px', fontSize: 21, color: '#6b625a' }}>
            {['Profile', 'Billing', 'Team', 'Security'].map((n) => (
              <div key={n} style={{ padding: '9px 14px', borderRadius: 9, ...(n === 'Team' ? { background: '#fff0e8', color: '#b93c0b', fontWeight: 620 } : {}) }}>{n}</div>
            ))}
          </div>
          <div style={{ flex: 1, padding: '30px 34px 0 18px' }}>
            <div style={{ fontSize: 42, fontWeight: 680, letterSpacing: '-0.03em', lineHeight: 1.15 }}>Invite your team</div>
            <div style={{ marginTop: 6, fontSize: 23, color: '#7b7067' }}>They can write and comment with you.</div>
            <div style={{ marginTop: 26, display: 'flex', gap: 12 }}>
              <div style={{ flex: 1, height: 60, borderRadius: 11, border: '1.5px solid #d8d0c7', background: '#fff', padding: '0 18px', fontSize: 24, lineHeight: '57px' }}>noor@inkwell.example</div>
              <div style={{ width: 166, height: 60, borderRadius: 11, background: press ? '#a8380b' : '#d9480f', color: '#fff', fontSize: 24, fontWeight: 620, display: 'grid', placeItems: 'center', transform: `scale(${press ? 0.97 : 1})` }}>
                {waiting ? <Spinner t={t} size={26} color="#ffffff" /> : 'Send invite'}
              </div>
            </div>
            {/* The error opens a space for itself and pushes the list down. */}
            <div style={{ height: 24 + 128 * Math.min(1, err) }}>
              {err ? (
                <div style={{ position: 'relative', top: 22, height: 112, padding: '19px 22px', display: 'flex', gap: 16, borderRadius: 13, background: '#fdecec', border: '1.5px solid #f3b4b4', color: '#8f1d1d', opacity: Math.min(1, err), transform: `translateX(${shake}px) scale(${0.94 + 0.06 * err})`, transformOrigin: '20% 0' }}>
                  <div style={{ width: 36, height: 36, borderRadius: 36, background: '#c92a2a', color: '#fff', fontSize: 24, fontWeight: 750, lineHeight: '36px', textAlign: 'center' }}>!</div>
                  <div>
                    <div style={{ fontSize: 27, fontWeight: 680, lineHeight: '36px' }}>Something went wrong.</div>
                    <div style={{ marginTop: 3, fontFamily: MONO, fontSize: 21, letterSpacing: 0 }}>TypeError: team is undefined</div>
                  </div>
                </div>
              ) : null}
            </div>
            <div style={{ borderRadius: 13, border: '1.5px solid #e6dfd8', background: '#fff' }}>
              {[
                ['AR', 'Ana Ruiz', 'Owner'],
                ['TM', 'Theo Marsh', 'Editor'],
              ].map(([mark, name, role], n) => (
                <div key={name} style={{ display: 'flex', alignItems: 'center', gap: 16, height: 72, padding: '0 20px', fontSize: 23, borderTop: n ? '1.5px solid #f0ebe6' : undefined }}>
                  <div style={{ width: 42, height: 42, borderRadius: 42, background: '#e9ecef', color: '#495057', fontSize: 18, fontWeight: 650, lineHeight: '42px', textAlign: 'center' }}>{mark}</div>
                  <div style={{ flex: 1, fontWeight: 600 }}>{name}</div>
                  <div style={{ fontSize: 20, color: '#7b7067' }}>{role}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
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
    <div style={{ position: 'absolute', right: 48, top: 114, display: 'flex', alignItems: 'center', gap: 18, padding: '20px 32px 20px 22px', borderRadius: 20, background: '#232a38', border: '1.5px solid #46526b', boxShadow: '0 24px 70px rgba(0,0,0,0.7)', fontFamily: SANS, fontSize: 34, lineHeight: 1.22, fontWeight: 580, letterSpacing: '-0.02em', color: TEXT, opacity: Math.min(1, p * 1.4) * (1 - out), transform: `translateX(${(1 - p) * 120 + out * 60}px)` }}>
      <div style={{ width: 60, height: 60, borderRadius: 14, background: '#0f131b', border: '1.5px solid #3a4457', display: 'grid', placeItems: 'center' }}>
        <div style={{ width: 17, height: 17, borderRadius: 17, background: AMBER, boxShadow: `0 0 0 ${9 * between(t, from, from + 0.5)}px rgba(232,176,75,${0.4 * (1 - between(t, from, from + 0.7))})` }} />
      </div>
      <div>
        <div style={{ fontSize: 23, fontWeight: 520, color: '#9aa5b8', letterSpacing: 0 }}>agent · now</div>
        {text}
      </div>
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
      <Clock minutes={interpolate(t, CLOCK.map((c) => c[0]), CLOCK.map((c) => c[1]), clamp)} opacity={between(t, 0.1, 0.5)} />
    </>
  )
}

export function Opening() {
  const { fps } = useVideoConfig()
  const t = useCurrentFrame() / fps
  const out = between(t, openingSeconds - 0.25, openingSeconds)
  return (
    <AbsoluteFill>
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
