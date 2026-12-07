import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'

/**
 * The old way, acted out: a plain chat with some other agent that asks one
 * question and stops, and the feed its human drifts off to while it thinks.
 * Neither is a runcastle screen, and neither copies a real product: both are
 * drawn here, deliberately plainer than the app that follows.
 */
export interface OldWayScene {
  scene: 'old-way'
  /** One round each: the agent asks, the human answers, the agent thinks, the human scrolls. */
  rounds: Array<{ question: string; answer: string }>
  /** The words over the feed once time has passed. */
  later: string
  /** The made-up posts in the feed; an empty string is a post drawn as grey bars. */
  posts: string[]
  /** The line above the window at each step. */
  captions: { asks: string; scrolls: string; back: string; again: string }
}

/** A round's length in frames, and the last round's (it ends in the feed). */
const ROUND = 506
const LAST = 410
/** Within a round: the human starts typing, sends, switches to the feed; the words over the feed come and go. */
const TYPES = 84
const SENDS = 144
const LEAVE = 204
const LATER = [372, 388, 462, 478] as const
const RETURN = ROUND - 26
export const oldWayFrames = (s: OldWayScene) => (s.rounds.length - 1) * ROUND + LAST

/** The scene's caption line: which words show from which frame. */
export function oldWayCaptions(s: OldWayScene): Array<{ f: number; text: string }> {
  const out = [{ f: 0, text: s.captions.asks }]
  s.rounds.forEach((_, r) => {
    out.push({ f: r * ROUND + LEAVE, text: r === 0 ? s.captions.scrolls : s.captions.again })
    if (r < s.rounds.length - 1) out.push({ f: r * ROUND + RETURN, text: s.captions.back })
  })
  return out
}

const SANS = 'Geist, system-ui, sans-serif'
const MONO = '"Geist Mono", ui-monospace, monospace'
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const SLIDE = { damping: 200, stiffness: 150 }
const HUES = [212, 28, 150, 268, 340, 52, 190]

function Chat({ scene, g, u, side }: { scene: OldWayScene; g: number; u: number; side: string }) {
  const { fps } = useVideoConfig()
  const bubble = (mine: boolean): CSSProperties => ({
    alignSelf: mine ? 'flex-end' : 'flex-start',
    maxWidth: '82%',
    padding: `${15 * u}px ${22 * u}px`,
    borderRadius: 20 * u,
    background: mine ? '#2c3038' : '#1c1e23',
    border: mine ? undefined : '1px solid rgba(255,255,255,0.07)',
    color: '#e3e5ea',
    fontSize: 29 * u,
    lineHeight: 1.32,
  })
  const items: ReactNode[] = []
  let typing = ''
  scene.rounds.forEach((round, r) => {
    const asked = r === 0 ? 10 : r * ROUND - 26
    const types = r * ROUND + TYPES
    const sends = r * ROUND + SENDS
    const thinks = sends + 12
    if (g < asked) return
    // The first question arrives as we watch; later ones were already waiting when the human came back.
    const qIn = r === 0 ? spring({ frame: g - asked, fps, config: SLIDE }) : 1
    items.push(
      <div key={`q${r}`} style={{ ...bubble(false), opacity: qIn, transform: `translateY(${(1 - qIn) * 18}px)` }}>
        <div style={{ fontFamily: MONO, fontSize: 17 * u, letterSpacing: '0.08em', color: 'rgba(227,229,234,0.45)', marginBottom: 6 * u }}>AGENT</div>
        {round.question}
      </div>,
    )
    if (g >= types && g < sends) typing = round.answer.slice(0, Math.ceil(((g - types) / (sends - types - 10)) * round.answer.length))
    if (g >= sends) {
      const aIn = spring({ frame: g - sends, fps, config: SLIDE })
      items.push(
        <div key={`a${r}`} style={{ ...bubble(true), opacity: aIn, transform: `translateY(${(1 - aIn) * 18}px)` }}>
          {round.answer}
        </div>,
      )
    }
    const nextAsked = r + 1 < scene.rounds.length ? (r + 1) * ROUND - 26 : Infinity
    if (g >= thinks && g < nextAsked) {
      const dots = Math.floor((g - thinks) / 12) % 4
      items.push(
        <div key={`t${r}`} style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 12 * u, color: 'rgba(227,229,234,0.5)', fontSize: 26 * u, padding: `${4 * u}px ${6 * u}px` }}>
          <div style={{ width: 20 * u, height: 20 * u, borderRadius: '50%', border: `${3 * u}px solid rgba(227,229,234,0.18)`, borderTopColor: 'rgba(227,229,234,0.7)', transform: `rotate(${(g - thinks) * 9}deg)` }} />
          Thinking{'.'.repeat(dots)}
        </div>,
      )
    }
  })
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#121316', display: 'flex', flexDirection: 'column', fontFamily: SANS }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 * u, padding: `${18 * u}px ${28 * u}px`, borderBottom: '1px solid rgba(255,255,255,0.07)', color: 'rgba(227,229,234,0.72)', fontSize: 24 * u, fontWeight: 500 }}>
        <div style={{ width: 12 * u, height: 12 * u, borderRadius: '50%', background: '#6d7480' }} />
        Some other coding agent
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 18 * u, padding: `${24 * u}px ${side}`, overflow: 'hidden' }}>{items}</div>
      <div style={{ margin: `0 ${side} ${30 * u}px`, padding: `${18 * u}px ${22 * u}px`, borderRadius: 16 * u, background: '#1a1c21', border: '1px solid rgba(255,255,255,0.09)', fontSize: 28 * u, color: typing ? '#e3e5ea' : 'rgba(227,229,234,0.32)', minHeight: 38 * u }}>
        {typing || 'Reply…'}
        {typing ? <span style={{ display: 'inline-block', width: 2 * u, height: 30 * u, background: '#e3e5ea', marginLeft: 2, verticalAlign: 'text-bottom' }} /> : null}
      </div>
    </div>
  )
}

/** How far the feed has been flicked: a thumb's flick every so often, each one easing out. */
function scrolled(g: number, u: number) {
  let y = 0
  for (let k = 0; k * 58 <= g; k++) {
    const p = Math.min(1, (g - k * 58) / 40)
    y += (300 + 90 * ((k * 7) % 3)) * u * (1 - Math.pow(1 - p, 3))
  }
  return y
}

function Feed({ scene, g, u, side }: { scene: OldWayScene; g: number; u: number; side: string }) {
  const bar = (w: number, h = 15, o = 0.14): CSSProperties => ({ width: w * u, height: h * u, borderRadius: h * u, background: `rgba(255,255,255,${o})` })
  // Enough posts to scroll through for the whole scene.
  const posts = Array.from({ length: 60 }, (_, i) => scene.posts[i % scene.posts.length]!)
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000', fontFamily: SANS, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 78 * u, transform: `translateY(${-scrolled(g, u)}px)`, padding: `0 ${side}` }}>
        {posts.map((text, i) => (
          <div key={i} style={{ display: 'flex', gap: 18 * u, padding: `${22 * u}px ${8 * u}px`, borderBottom: '1px solid rgba(255,255,255,0.09)' }}>
            <div style={{ flex: 'none', width: 56 * u, height: 56 * u, borderRadius: '50%', background: `hsl(${HUES[i % HUES.length]} 45% 42%)` }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 13 * u }}>
              <div style={{ display: 'flex', gap: 10 * u, alignItems: 'center' }}>
                <div style={bar(120 + ((i * 37) % 70), 15, 0.3)} />
                <div style={bar(80 + ((i * 53) % 60), 13, 0.12)} />
              </div>
              {text ? (
                <div style={{ color: '#e7e9ea', fontSize: 28 * u, lineHeight: 1.3 }}>{text}</div>
              ) : (
                <>
                  <div style={bar(520)} />
                  <div style={bar(380)} />
                </>
              )}
              {i % 3 === 1 ? <div style={{ height: 230 * u, borderRadius: 20 * u, background: `linear-gradient(135deg, hsl(${HUES[(i + 2) % HUES.length]} 35% 22%), hsl(${HUES[(i + 4) % HUES.length]} 40% 14%))`, border: '1px solid rgba(255,255,255,0.08)' }} /> : null}
              <div style={{ display: 'flex', gap: 74 * u, marginTop: 4 * u }}>
                {[0, 1, 2, 3].map((k) => (
                  <div key={k} style={{ ...bar(18, 18, 0.13), borderRadius: 5 * u }} />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 76 * u, background: 'rgba(0,0,0,0.86)', borderBottom: '1px solid rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'center', gap: 110 * u, alignItems: 'stretch', fontSize: 25 * u, fontWeight: 600 }}>
        <div style={{ display: 'flex', alignItems: 'center', color: '#e7e9ea', borderBottom: `${4 * u}px solid #e7e9ea` }}>For you</div>
        <div style={{ display: 'flex', alignItems: 'center', color: 'rgba(231,233,234,0.45)' }}>Following</div>
      </div>
    </div>
  )
}

/** Four small corner marks just outside a window, as on a drawing board. */
export function Ticks({ box }: { box: { x: number; y: number; w: number; h: number } }) {
  const gap = 22
  const len = 20
  const color = 'rgba(200, 215, 255, 0.34)'
  return (
    <>
      {[0, 1, 2, 3].map((i) => {
        const right = i % 2 === 1
        const bottom = i > 1
        const x = right ? box.x + box.w + gap : box.x - gap
        const y = bottom ? box.y + box.h + gap : box.y - gap
        return (
          <div key={i} style={{ position: 'absolute', left: x - (right ? 0 : len), top: y - (bottom ? 0 : len), width: len, height: len }}>
            <div style={{ position: 'absolute', [right ? 'left' : 'right']: 0, top: 0, width: 1.5, height: len, background: color }} />
            <div style={{ position: 'absolute', left: 0, [bottom ? 'top' : 'bottom']: 0, width: len, height: 1.5, background: color }} />
          </div>
        )
      })}
    </>
  )
}

/** Rendered inside a Sequence: frame 0 is where the window comes in. `box` is where the app's window will sit. */
export function OldWay({ scene, box, tall }: { scene: OldWayScene; box: { x: number; y: number; w: number; h: number; radius: number }; tall: boolean }) {
  const g = useCurrentFrame()
  const { fps, height } = useVideoConfig()
  // Both screens are drawn large: they are read at a glance, on a phone.
  const u = tall ? 1.28 : 1.35
  const total = oldWayFrames(scene)
  const enter = spring({ frame: g, fps, config: { damping: 200, stiffness: 90 } })
  const leave = interpolate(g, [total - 16, total - 1], [0, 1], { ...clamp, easing: (t) => t * t })
  // Which screen is in front: 0 the chat, 1 the feed.
  let at = 0
  let dim = 0
  scene.rounds.forEach((_, r) => {
    at += spring({ frame: g - (r * ROUND + LEAVE), fps, config: SLIDE })
    if (r < scene.rounds.length - 1) {
      at -= spring({ frame: g - (r * ROUND + RETURN), fps, config: SLIDE })
      dim = Math.max(dim, interpolate(g, LATER.map((f) => r * ROUND + f), [0, 1, 1, 0], clamp))
    }
  })
  return (
    <AbsoluteFill style={{ opacity: 1 - leave, transform: `scale(${1 - leave * 0.05})`, filter: leave > 0 ? `blur(${leave * 14}px)` : undefined }}>
      <div style={{ position: 'absolute', inset: 0, opacity: enter, transform: `translateY(${(1 - enter) * 70}px) scale(${0.94 + 0.06 * enter})`, transformOrigin: `50% ${((box.y + box.h / 2) / height) * 100}%` }}>
        <Ticks box={box} />
        <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.radius, overflow: 'hidden', background: '#000', boxShadow: '0 0 0 1px rgba(255,255,255,0.11), 0 0 0 9px rgba(255,255,255,0.028), 0 60px 150px rgba(0,0,0,0.7)' }}>
          <div style={{ position: 'absolute', inset: 0, transform: `translateX(${-at * 100}%) scale(${1 - at * 0.04})`, opacity: 1 - at * 0.5 }}>
            <Chat scene={scene} g={g} u={u} side={tall ? '5%' : '13%'} />
          </div>
          <div style={{ position: 'absolute', inset: 0, transform: `translateX(${(1 - at) * 100}%)` }}>
            <Feed scene={scene} g={g} u={u} side={tall ? '3%' : '21%'} />
          </div>
          <div style={{ position: 'absolute', inset: 0, background: `rgba(4,5,9,${0.78 * dim})`, backdropFilter: dim > 0 ? `blur(${dim * 7}px)` : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontFamily: SANS, fontSize: 104 * (tall ? 1.05 : 1), fontWeight: 640, letterSpacing: '-0.045em', color: '#eceef4', opacity: dim, transform: `scale(${0.94 + 0.06 * dim})` }}>{scene.later}</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  )
}
