import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { Ticks } from './OldWay'

/**
 * The old way of checking a change, acted out for the test drive clip: some
 * other agent says it is done, and the human makes the state by hand: signs
 * up, confirms the email, spends the free credits one press at a time, and
 * twenty minutes later finds the screen broken. Neither screen is a runcastle
 * screen or copies a real product: the chat is OldWay.tsx's, plainer than the
 * app that follows, and pixelpond is the clip's made-up app.
 */
export interface OldWayTestDriveScene {
  scene: 'old-way-test-drive'
  /** What the human asked the other agent, and its answer. */
  ask: string
  done: string
  /** The email typed into the sign-up form. */
  email: string
  /** The free credits a new account starts with. */
  credits: number
  /** The words over the app once time has passed. */
  later: string
  /** The line above the window at each step. */
  captions: { done: string; account: string; spend: string; broken: string }
}

/** Where each step starts, in frames from the scene's start, and the scene's length. */
const AT = {
  /** The chat slides away and the app comes in: the sign-up form. */
  app: 220,
  /** The form fills and is sent. */
  types: 250,
  sends: 330,
  /** The inbox line, then the confirmed account with its credits. */
  confirms: 395,
  home: 445,
  /** Generate is pressed again and again. */
  spend: 505,
  presses: 10,
  every: 24,
  /** The words over the app come and go; the counter is at 0 under them. */
  later: [770, 786, 856, 872] as const,
  /** The last press, and the broken screen it opens. */
  last: 890,
  broken: 912,
  end: 1100,
}
export const oldWayTestDriveFrames = (_s: OldWayTestDriveScene) => AT.end

/** The scene's caption line: which words show from which frame. */
export function oldWayTestDriveCaptions(s: OldWayTestDriveScene): Array<{ f: number; text: string }> {
  return [
    { f: 0, text: s.captions.done },
    { f: AT.app, text: s.captions.account },
    { f: AT.spend, text: s.captions.spend },
    { f: AT.broken, text: s.captions.broken },
  ]
}

const SANS = 'Geist, system-ui, sans-serif'
const MONO = '"Geist Mono", ui-monospace, monospace'
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const SLIDE = { damping: 200, stiffness: 150 }
const BLUE = '#3b5bdb'
const HUES = [212, 28, 150, 268, 340, 52, 190]

/** The other agent's chat: the human's ask, and its "done". */
function Chat({ scene, g, u, side }: { scene: OldWayTestDriveScene; g: number; u: number; side: string }) {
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
  const dIn = spring({ frame: g - 30, fps, config: SLIDE })
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#121316', display: 'flex', flexDirection: 'column', fontFamily: SANS }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 * u, padding: `${18 * u}px ${28 * u}px`, borderBottom: '1px solid rgba(255,255,255,0.07)', color: 'rgba(227,229,234,0.72)', fontSize: 24 * u, fontWeight: 500 }}>
        <div style={{ width: 12 * u, height: 12 * u, borderRadius: '50%', background: '#6d7480' }} />
        Some other coding agent
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 18 * u, padding: `${24 * u}px ${side}`, overflow: 'hidden' }}>
        <div style={bubble(true)}>{scene.ask}</div>
        {g >= 30 && (
          <div style={{ ...bubble(false), opacity: dIn, transform: `translateY(${(1 - dIn) * 18}px)` }}>
            <div style={{ fontFamily: MONO, fontSize: 17 * u, letterSpacing: '0.08em', color: 'rgba(227,229,234,0.45)', marginBottom: 6 * u }}>AGENT</div>
            {scene.done}
          </div>
        )}
      </div>
      <div style={{ margin: `0 ${side} ${30 * u}px`, padding: `${18 * u}px ${22 * u}px`, borderRadius: 16 * u, background: '#1a1c21', border: '1px solid rgba(255,255,255,0.09)', fontSize: 28 * u, color: 'rgba(227,229,234,0.32)' }}>Reply…</div>
    </div>
  )
}

/** A plain pointer, drawn: the hand doing the clicking in the made-up app. */
function Pointer({ x, y, u, down }: { x: number; y: number; u: number; down: number }) {
  const s = 34 * u * (1 - down * 0.12)
  return (
    <svg width={s} height={s * 1.4} viewBox="0 0 20 28" style={{ position: 'absolute', left: x, top: y, filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.35))' }}>
      <path d="M1 1 L1 22 L6.5 16.8 L10.5 26 L14 24.4 L10 15.6 L17.5 15.6 Z" fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

/** How hard the pointer is pressing at `g`: a quick dip at each press frame. */
const pressing = (g: number, presses: number[]) => Math.max(0, ...presses.map((p) => interpolate(g - p, [-4, 0, 8], [0, 1, 0], clamp)))

/** pixelpond, drawn: the sign-up, the confirmed account, the Generate presses, and the broken Buy credits screen. */
function App({ scene, g, u }: { scene: OldWayTestDriveScene; g: number; u: number }) {
  const presses = Array.from({ length: AT.presses }, (_, i) => AT.spend + 40 + i * AT.every)
  const spent = presses.filter((p) => g >= p).length
  // Under the "later" words the counter runs out.
  const credits = g >= AT.later[1] ? 0 : scene.credits - spent
  const signedIn = g >= AT.home
  const broken = g >= AT.broken
  const field = (label: string, value: string, caret: boolean): ReactNode => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 * u }}>
      <div style={{ fontSize: 20 * u, color: '#6e7781' }}>{label}</div>
      <div style={{ padding: `${14 * u}px ${16 * u}px`, borderRadius: 10 * u, border: `${1.5 * u}px solid ${caret ? BLUE : '#c9ced4'}`, fontSize: 24 * u, color: '#1f2328', minHeight: 30 * u }}>
        {value}
        {caret ? <span style={{ display: 'inline-block', width: 2 * u, height: 26 * u, background: '#1f2328', marginLeft: 2, verticalAlign: 'text-bottom' }} /> : null}
      </div>
    </div>
  )
  const card: CSSProperties = { width: '62%', minWidth: 420 * u, maxWidth: 640 * u, background: '#fff', borderRadius: 18 * u, border: '1px solid #e3e6ea', padding: `${34 * u}px ${36 * u}px`, display: 'flex', flexDirection: 'column', gap: 20 * u, boxShadow: '0 10px 30px rgba(0,0,0,0.06)' }
  const button = (text: string, down = 0, color = BLUE): ReactNode => (
    <div style={{ padding: `${16 * u}px`, borderRadius: 10 * u, background: color, color: '#fff', fontSize: 26 * u, fontWeight: 600, textAlign: 'center', transform: `scale(${1 - down * 0.04})` }}>{text}</div>
  )

  let body: ReactNode
  if (broken) {
    body = (
      <div style={{ ...card, gap: 14 * u }}>
        <div style={{ fontSize: 36 * u, fontWeight: 700, color: '#1f2328' }}>Buy credits</div>
        <div style={{ padding: `${18 * u}px ${20 * u}px`, borderRadius: 10 * u, background: '#fdecec', color: '#c92a2a', fontSize: 24 * u, fontWeight: 600 }}>
          Something went wrong.
          <div style={{ fontFamily: MONO, fontSize: 18 * u, fontWeight: 400, marginTop: 8 * u, opacity: 0.85 }}>TypeError: undefined is not an object (evaluating 'plan.price')</div>
        </div>
        <div style={{ height: 60 * u, borderRadius: 10 * u, background: '#eef0f2' }} />
        <div style={{ height: 60 * u, borderRadius: 10 * u, background: '#eef0f2' }} />
        {button('Buy', 0, '#a5b4e8')}
      </div>
    )
  } else if (signedIn) {
    const down = pressing(g, [...presses, AT.last])
    // A new picture for each press, the newest first.
    const pics = Array.from({ length: Math.min(spent, 6) }, (_, i) => spent - i)
    body = (
      <div style={{ ...card, width: '76%', maxWidth: 760 * u }}>
        <div style={{ padding: `${14 * u}px ${16 * u}px`, borderRadius: 10 * u, border: `${1.5 * u}px solid #c9ced4`, fontSize: 24 * u, color: '#1f2328' }}>a fox reading a newspaper</div>
        {button('Generate', down)}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 * u, minHeight: 240 * u, alignItems: 'start', alignContent: 'start' }}>
          {pics.map((n) => (
            <div key={n} style={{ aspectRatio: '1', borderRadius: 10 * u, background: `linear-gradient(135deg, hsl(${HUES[n % HUES.length]} 55% 70%), hsl(${HUES[(n + 3) % HUES.length]} 50% 52%))` }} />
          ))}
        </div>
      </div>
    )
  } else if (g >= AT.confirms) {
    body = (
      <div style={{ ...card, alignItems: 'center', textAlign: 'center' }}>
        <div style={{ fontSize: 34 * u, fontWeight: 700, color: '#1f2328' }}>Check your inbox</div>
        <div style={{ fontSize: 22 * u, color: '#6e7781' }}>We sent a link to {scene.email}</div>
        <div style={{ width: '100%' }}>{button('Confirm email', pressing(g, [AT.home - 14]))}</div>
      </div>
    )
  } else {
    const typed = interpolate(g, [AT.types, AT.types + 46], [0, scene.email.length], clamp)
    const dots = Math.round(interpolate(g, [AT.types + 52, AT.types + 72], [0, 10], clamp))
    body = (
      <div style={card}>
        <div style={{ fontSize: 34 * u, fontWeight: 700, color: '#1f2328' }}>Create your account</div>
        {field('Email', scene.email.slice(0, Math.round(typed)), g >= AT.types && g < AT.types + 50)}
        {field('Password', '•'.repeat(dots), g >= AT.types + 50 && g < AT.sends)}
        {button('Sign up', pressing(g, [AT.sends]))}
      </div>
    )
  }

  // The pointer rests on whatever is pressed next.
  const tip = broken ? null : signedIn ? { x: 0.56, y: 0.43 } : g >= AT.confirms ? { x: 0.56, y: 0.58 } : { x: 0.56, y: 0.7 }
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#f6f7f9', fontFamily: 'system-ui, sans-serif', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 * u, padding: `${16 * u}px ${28 * u}px`, background: '#fff', borderBottom: '1px solid #e3e6ea' }}>
        <div style={{ width: 22 * u, height: 22 * u, borderRadius: '50%', background: BLUE }} />
        <div style={{ fontSize: 26 * u, fontWeight: 700, color: '#1f2328' }}>pixelpond</div>
        <div style={{ flex: 1 }} />
        {signedIn ? (
          <div style={{ padding: `${6 * u}px ${18 * u}px`, borderRadius: 999, background: credits === 0 ? '#fdecec' : '#eef1fb', color: credits === 0 ? '#c92a2a' : BLUE, fontSize: 24 * u, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {credits} credits
          </div>
        ) : (
          <div style={{ fontSize: 22 * u, color: '#57606a' }}>Sign in</div>
        )}
      </div>
      <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 48 * u }}>{body}</div>
      {tip && <PointerAt tip={tip} u={u} down={pressing(g, [AT.sends, AT.home - 14, ...presses, AT.last])} />}
    </div>
  )
}

function PointerAt({ tip, u, down }: { tip: { x: number; y: number }; u: number; down: number }) {
  return (
    <div style={{ position: 'absolute', left: `${tip.x * 100}%`, top: `${tip.y * 100}%` }}>
      <Pointer x={0} y={0} u={u} down={down} />
    </div>
  )
}

/** Rendered inside a Sequence: frame 0 is where the window comes in. `box` is where the app's window will sit. */
export function OldWayTestDrive({ scene, box, tall }: { scene: OldWayTestDriveScene; box: { x: number; y: number; w: number; h: number; radius: number }; tall: boolean }) {
  const g = useCurrentFrame()
  const { fps, height } = useVideoConfig()
  const u = tall ? 1.28 : 1.35
  const total = oldWayTestDriveFrames(scene)
  const enter = spring({ frame: g, fps, config: { damping: 200, stiffness: 90 } })
  const leave = interpolate(g, [total - 16, total - 1], [0, 1], { ...clamp, easing: (t) => t * t })
  // 0 the chat in front, 1 the app.
  const at = spring({ frame: g - AT.app, fps, config: SLIDE })
  const dim = interpolate(g, [...AT.later], [0, 1, 1, 0], clamp)
  return (
    <AbsoluteFill style={{ opacity: 1 - leave, transform: `scale(${1 - leave * 0.05})`, filter: leave > 0 ? `blur(${leave * 14}px)` : undefined }}>
      <div style={{ position: 'absolute', inset: 0, opacity: enter, transform: `translateY(${(1 - enter) * 70}px) scale(${0.94 + 0.06 * enter})`, transformOrigin: `50% ${((box.y + box.h / 2) / height) * 100}%` }}>
        <Ticks box={box} />
        <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.radius, overflow: 'hidden', background: '#000', boxShadow: '0 0 0 1px rgba(255,255,255,0.11), 0 0 0 9px rgba(255,255,255,0.028), 0 60px 150px rgba(0,0,0,0.7)' }}>
          <div style={{ position: 'absolute', inset: 0, transform: `translateX(${-at * 100}%) scale(${1 - at * 0.04})`, opacity: 1 - at * 0.5 }}>
            <Chat scene={scene} g={g} u={u} side={tall ? '5%' : '13%'} />
          </div>
          <div style={{ position: 'absolute', inset: 0, transform: `translateX(${(1 - at) * 100}%)` }}>
            <App scene={scene} g={g} u={u} />
          </div>
          <div style={{ position: 'absolute', inset: 0, background: `rgba(4,5,9,${0.78 * dim})`, backdropFilter: dim > 0 ? `blur(${dim * 7}px)` : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontFamily: SANS, fontSize: 104 * (tall ? 1.05 : 1), fontWeight: 640, letterSpacing: '-0.045em', color: '#eceef4', opacity: dim, transform: `scale(${0.94 + 0.06 * dim})` }}>{scene.later}</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  )
}
