import type { CSSProperties, ReactNode } from 'react'
import { interpolate, spring, useVideoConfig } from 'remotion'
import film from '../launch/film.json'
import { LAYOUT, WINDOW_RING } from './Clip'

/**
 * The launch film's two drawn scenes, in the place the app's window has in the
 * others: the chores before you can look at one moment of your app, and the
 * wall of small annoyances. Both show the old way first, then cross it out.
 * Their moments are `beats` in launch/film.json, which the sound reads too.
 */
const beatsOf = <T,>(name: string) => (film.scenes.find((s) => s.name === name) as unknown as { beats: T }).beats

const SANS = 'Geist, system-ui, sans-serif'
const MONO = '"Geist Mono", ui-monospace, monospace'
const TEXT = '#eceef4'
const DIM = '#7f899b'
const BLUE = '#4f8ef7'
const AMBER = '#e8b04b'
const GREEN = '#5fc992'
/** The line through what runcastle takes away, and the words under it. */
export const STRIKE = '#e5605e'
export const STRUCK_TEXT = '#a87f86'
const SOFT = { damping: 200, stiffness: 150 }

const L = LAYOUT.wide
const H = (L.w * 9) / 16

/** Goes from 0 to 1 at second `at`, settling softly. */
function useRise() {
  const { fps } = useVideoConfig()
  return (t: number, at: number, config: { damping: number; stiffness: number; mass?: number } = SOFT) => (t < at ? 0 : spring({ frame: (t - at) * fps, fps, config }))
}
/** Mixes two colours written as #rrggbb. */
export const mixed = (a: string, b: string, p: number) =>
  `rgb(${[1, 3, 5].map((i) => Math.round(interpolate(p, [0, 1], [parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16)], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }))).join(',')})`

/** Words with a red line drawn through them, row by row, as `p` goes from 0 to 1. */
export function Struck({ p, children }: { p: number; children: ReactNode }) {
  return (
    <span style={{ color: mixed(TEXT, STRUCK_TEXT, p), backgroundImage: `linear-gradient(${STRIKE}, ${STRIKE})`, backgroundRepeat: 'no-repeat', backgroundPosition: '0 56%', backgroundSize: `${p * 100}% 0.075em`, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{children}</span>
  )
}

const panel: CSSProperties = { position: 'absolute', left: L.x, top: L.y, width: L.w, height: H, fontFamily: SANS, color: TEXT }

/** Everything it takes to look at one moment of your app, and then none of it. */
const CHORES = ['Make a team', 'Sign up four more accounts', 'Accept four invites in four inboxes', 'Pay for every seat', 'Or write a script to seed the database', 'Do it all again after the next change']
const CHORE = beatsOf<{ heading: number; rows: number[]; struck: number; button: number }>('chores')
export function Chores({ t }: { t: number }) {
  const rise = useRise()
  const heading = rise(t, CHORE.heading)
  const button = rise(t, CHORE.button, { damping: 18, stiffness: 240, mass: 0.8 })
  return (
    <div style={{ ...panel, borderRadius: L.radius, background: 'linear-gradient(#0b1019, #080b12)', boxShadow: WINDOW_RING }}>
      <div style={{ position: 'absolute', left: 350, top: 74, fontSize: 56, fontWeight: 640, letterSpacing: '-0.035em', opacity: heading, transform: `translateY(${(1 - heading) * 24}px)` }}>To see “every seat taken”</div>
      {CHORES.map((chore, i) => {
        const p = rise(t, CHORE.rows[i]!)
        const struck = rise(t, CHORE.struck + i * 0.055, { damping: 200, stiffness: 260 })
        return (
          <div key={chore} style={{ position: 'absolute', left: 350, top: 182 + i * 77, display: 'flex', alignItems: 'center', gap: 26, fontSize: 42, fontWeight: 500, letterSpacing: '-0.02em', opacity: p * (1 - 0.25 * struck), transform: `translateY(${(1 - p) * 22}px)` }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, border: `2.5px solid ${mixed('#5a6579', '#4a3b43', struck)}` }} />
            <Struck p={struck}>{chore}</Struck>
          </div>
        )
      })}
      <div style={{ position: 'absolute', left: 350, top: 684, display: 'flex', alignItems: 'center', gap: 22, height: 92, padding: '0 40px 0 34px', borderRadius: 18, background: BLUE, color: '#fff', fontSize: 44, fontWeight: 620, letterSpacing: '-0.025em', opacity: Math.min(1, button * 1.4), transform: `translateY(${(1 - button) * 30}px) scale(${0.9 + 0.1 * button})`, transformOrigin: '20% 50%', boxShadow: '0 18px 50px rgba(0,0,0,0.5)' }}>
        <svg width="30" height="34" viewBox="0 0 30 34">
          <path d="M3 3 L27 17 L3 31 Z" fill="#fff" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
        </svg>
        Every seat taken
      </div>
    </div>
  )
}

const dot = (color: string) => <span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 14, background: color, marginRight: 14, verticalAlign: 'middle', position: 'relative', top: -2 }} />
const cap = (key: string) => <span style={{ display: 'inline-block', fontFamily: MONO, fontSize: 23, lineHeight: '34px', padding: '0 12px', marginRight: 8, borderRadius: 8, background: '#262e3d', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), 0 2px 0 #0b0e14' }}>{key}</span>
/** The small things: what slows you down, what runcastle does about it, and a glimpse of it. */
const WALL: Array<{ old: string; now: string; seen: [ReactNode, ReactNode] }> = [
  { old: 'Which one needs me?', now: 'One list of what waits on you', seen: [<>{dot(AMBER)}Seats page</>, '1 question'] },
  { old: 'You spot a bug mid-test', now: 'Jot it down, keep testing', seen: [<>{cap('Ctrl')}{cap('J')}</>, 'Total is wrong on mobile'] },
  { old: 'Stuck until you’re at your desk', now: 'Answer and merge from your phone', seen: [<span style={{ color: GREEN }}>✓ Approved</span>, 'from the sofa'] },
  { old: 'Agents breaking each other’s work', now: 'Each feature gets its own copy', seen: ['invites · seats · billing', <span style={{ color: GREEN }}>3 at once</span>] },
  { old: 'Usage limit, dead night', now: 'It can carry on when it resets', seen: ['3:00 AM, limit reset', <span style={{ color: GREEN }}>Working again</span>] },
  { old: 'What did it decide without me?', now: 'It keeps a list for you', seen: ['Decided without you', 'Invites expire in 7 days'] },
]
const WALLED = beatsOf<{ shown: number[]; struck: number[] }>('wall')
const GAP = 26
const CARD = { w: (L.w - 2 * GAP) / 3, h: (H - GAP) / 2 }
export function Wall({ t }: { t: number }) {
  const rise = useRise()
  return (
    <div style={panel}>
      {WALL.map(({ old, now, seen }, i) => {
        const p = rise(t, WALLED.shown[i]!)
        const struck = rise(t, WALLED.struck[i]!, { damping: 200, stiffness: 220 })
        const answer = rise(t, WALLED.struck[i]! + 0.16)
        const glimpse = rise(t, WALLED.struck[i]! + 0.34)
        return (
          <div
            key={old}
            style={{
              position: 'absolute',
              left: (i % 3) * (CARD.w + GAP),
              top: Math.floor(i / 3) * (CARD.h + GAP),
              width: CARD.w,
              height: CARD.h,
              padding: '34px 36px',
              boxSizing: 'border-box',
              borderRadius: 20,
              background: 'linear-gradient(#0e141f, #0a0e17)',
              boxShadow: `0 0 0 1.5px ${mixed('#222a39', '#2f4a7d', answer)}, 0 30px 80px rgba(0,0,0,0.5)`,
              opacity: p,
              transform: `translateY(${(1 - p) * 40}px) scale(${0.96 + 0.04 * p})`,
            }}
          >
            <div style={{ fontSize: 34, fontWeight: 540, lineHeight: 1.22, letterSpacing: '-0.02em', textWrap: 'balance' as never }}>
              <Struck p={struck}>{old}</Struck>
            </div>
            <div style={{ marginTop: 16, fontSize: 45, fontWeight: 640, lineHeight: 1.12, letterSpacing: '-0.035em', textWrap: 'balance' as never, opacity: answer, transform: `translateY(${(1 - answer) * 20}px)` }}>{now}</div>
            <div style={{ position: 'absolute', left: 28, right: 28, bottom: 28, padding: '16px 22px', borderRadius: 13, background: '#151c29', border: '1.5px solid #242d3e', fontSize: 27, lineHeight: '38px', fontWeight: 500, letterSpacing: '-0.01em', opacity: glimpse, transform: `translateY(${(1 - glimpse) * 16}px)` }}>
              {seen[0]}
              <div style={{ color: DIM }}>{seen[1]}</div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
