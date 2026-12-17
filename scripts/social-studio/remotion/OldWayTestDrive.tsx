import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { Ticks } from './OldWay'

/**
 * The old way of checking a change, acted out for the test drive clip: some
 * other agent says it is done, and the human makes the state by hand: signs up
 * and subscribes with a test card, then in the payment provider's test
 * dashboard swaps in a card that fails and moves the test clock on a month,
 * and twenty minutes later finds the screen broken. No screen is a runcastle
 * screen or copies a real product: the chat is OldWay.tsx's, plainer than the
 * app that follows, pagekiln is the clip's made-up app, and the dashboard is a
 * plain made-up one with no provider's name or test card numbers.
 */
export interface OldWayTestDriveScene {
  scene: 'old-way-test-drive'
  /** What the human asked the other agent, and its answer. */
  ask: string
  done: string
  /** The email typed into the sign-up form. */
  email: string
  /** The plan subscribed to, and its price line. */
  plan: string
  price: string
  /** The test clock's date before and after it is moved on. */
  from: string
  to: string
  /** The words over the screen once time has passed. */
  later: string
  /** The line above the window at each step. */
  captions: { done: string; account: string; fake: string; broken: string }
}

/** Where each step starts, in frames from the scene's start, and the scene's length. */
const AT = {
  /** The chat slides away and the app comes in: the sign-up form. */
  app: 220,
  /** The form fills and is sent. */
  types: 250,
  sends: 320,
  /** The plan's checkout: the test card is typed and Subscribe pressed. */
  checkout: 345,
  card: 372,
  subscribes: 430,
  /** Subscribed: the Pro badge. */
  pro: 450,
  /** Over to the payment dashboard. */
  dash: 505,
  /** The card is replaced with one that fails. */
  replace: 560,
  swapped: 578,
  /** The test clock is moved on a month, then the dashboard waits on the app. */
  advance: 640,
  ticks: [652, 712] as const,
  waits: 730,
  /** The words over the screen come and go. */
  later: [790, 806, 876, 892] as const,
  /** Back in the app, on the broken screen. */
  back: 900,
  broken: 912,
  end: 1110,
}
export const oldWayTestDriveFrames = (_s: OldWayTestDriveScene) => AT.end

/** The scene's caption line: which words show from which frame. */
export function oldWayTestDriveCaptions(s: OldWayTestDriveScene): Array<{ f: number; text: string }> {
  return [
    { f: 0, text: s.captions.done },
    { f: AT.app, text: s.captions.account },
    { f: AT.dash, text: s.captions.fake },
    { f: AT.broken, text: s.captions.broken },
  ]
}

const SANS = 'Geist, system-ui, sans-serif'
const MONO = '"Geist Mono", ui-monospace, monospace'
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const SLIDE = { damping: 200, stiffness: 150 }
/** pagekiln's own colour: deliberately not runcastle's blue. */
const BRAND = '#d9480f'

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

/** A made-up app's card, its field and its button, drawn at scale `u`. */
function kit(u: number, accent: string) {
  const card: CSSProperties = { width: '62%', minWidth: 420 * u, maxWidth: 640 * u, background: '#fff', borderRadius: 18 * u, border: '1px solid #e3e6ea', padding: `${34 * u}px ${36 * u}px`, display: 'flex', flexDirection: 'column', gap: 20 * u, boxShadow: '0 10px 30px rgba(0,0,0,0.06)' }
  const field = (label: string, value: string, caret: boolean): ReactNode => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 * u }}>
      <div style={{ fontSize: 20 * u, color: '#6e7781' }}>{label}</div>
      <div style={{ padding: `${14 * u}px ${16 * u}px`, borderRadius: 10 * u, border: `${1.5 * u}px solid ${caret ? accent : '#c9ced4'}`, fontSize: 24 * u, color: '#1f2328', minHeight: 30 * u, fontVariantNumeric: 'tabular-nums' }}>
        {value}
        {caret ? <span style={{ display: 'inline-block', width: 2 * u, height: 26 * u, background: '#1f2328', marginLeft: 2, verticalAlign: 'text-bottom' }} /> : null}
      </div>
    </div>
  )
  const button = (text: string, down = 0, color = accent, pointer = false): ReactNode => (
    <div style={{ position: 'relative' }}>
      <div style={{ padding: `${16 * u}px`, borderRadius: 10 * u, background: color, color: '#fff', fontSize: 26 * u, fontWeight: 600, textAlign: 'center', transform: `scale(${1 - down * 0.04})` }}>{text}</div>
      {pointer && <Tip u={u} down={down} />}
    </div>
  )
  return { card, field, button }
}

/** pagekiln, drawn: the sign-up, the Pro checkout with a test card, and later the broken Update your card screen. */
function App({ scene, g, u }: { scene: OldWayTestDriveScene; g: number; u: number }) {
  const { card, field, button } = kit(u, BRAND)
  const pro = g >= AT.pro
  const broken = g >= AT.broken
  const typing = (from: number, text: string, frames: number) => text.slice(0, Math.round(interpolate(g, [from, from + frames], [0, text.length], clamp)))

  let body: ReactNode
  if (broken) {
    body = (
      <div style={{ ...card, gap: 14 * u }}>
        <div style={{ fontSize: 34 * u, fontWeight: 700, color: '#1f2328' }}>Update your card</div>
        <div style={{ padding: `${18 * u}px ${20 * u}px`, borderRadius: 10 * u, background: '#fdecec', color: '#c92a2a', fontSize: 24 * u, fontWeight: 600 }}>
          Something went wrong.
          <div style={{ fontFamily: MONO, fontSize: 18 * u, fontWeight: 400, marginTop: 8 * u, opacity: 0.85 }}>TypeError: undefined is not an object (evaluating 'invoice.card.last4')</div>
        </div>
        <div style={{ height: 60 * u, borderRadius: 10 * u, background: '#eef0f2' }} />
        {button('Update card', 0, '#eea98a')}
      </div>
    )
  } else if (pro) {
    body = (
      <div style={{ ...card, alignItems: 'center', textAlign: 'center' }}>
        <div style={{ width: 64 * u, height: 64 * u, borderRadius: '50%', background: '#e6f4ea', display: 'grid', placeItems: 'center' }}>
          <svg width={34 * u} height={34 * u} viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#2f9e44" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
        <div style={{ fontSize: 34 * u, fontWeight: 700, color: '#1f2328' }}>You're on {scene.plan}</div>
        <div style={{ fontSize: 22 * u, color: '#6e7781' }}>Renews {scene.from}</div>
      </div>
    )
  } else if (g >= AT.checkout) {
    body = (
      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div style={{ fontSize: 34 * u, fontWeight: 700, color: '#1f2328' }}>{scene.plan}</div>
          <div style={{ fontSize: 24 * u, color: '#6e7781' }}>{scene.price}</div>
        </div>
        {field('Card number', typing(AT.card, '•••• •••• •••• 4444', 34), g >= AT.card && g < AT.card + 38)}
        {field('Expires', typing(AT.card + 40, '12 / 30', 12), g >= AT.card + 40 && g < AT.subscribes)}
        {button('Subscribe', pressing(g, [AT.subscribes]), BRAND, true)}
      </div>
    )
  } else {
    body = (
      <div style={card}>
        <div style={{ fontSize: 34 * u, fontWeight: 700, color: '#1f2328' }}>Create your account</div>
        {field('Email', typing(AT.types, scene.email, 40), g >= AT.types && g < AT.types + 44)}
        {field('Password', '•'.repeat(Math.round(interpolate(g, [AT.types + 46, AT.types + 64], [0, 10], clamp))), g >= AT.types + 44 && g < AT.sends)}
        {button('Sign up', pressing(g, [AT.sends]), BRAND, true)}
      </div>
    )
  }

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#faf8f6', fontFamily: 'system-ui, sans-serif', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 * u, padding: `${16 * u}px ${28 * u}px`, background: '#fff', borderBottom: '1px solid #ece6e1' }}>
        <div style={{ width: 22 * u, height: 22 * u, borderRadius: 6 * u, background: BRAND }} />
        <div style={{ fontSize: 26 * u, fontWeight: 700, color: '#1f2328' }}>pagekiln</div>
        <div style={{ flex: 1 }} />
        {pro ? (
          <div style={{ padding: `${6 * u}px ${18 * u}px`, borderRadius: 999, background: '#fff0e8', color: BRAND, fontSize: 22 * u, fontWeight: 700 }}>Pro</div>
        ) : (
          <div style={{ fontSize: 22 * u, color: '#57606a' }}>Sign in</div>
        )}
      </div>
      <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 48 * u }}>{body}</div>
    </div>
  )
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Mar 3" plus `days`, in a non-leap year: the test clock's face as it moves. */
function addDays(date: string, days: number): string {
  const [m, d] = date.split(' ')
  const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  let month = MONTHS.indexOf(m!)
  let day = Number(d) + days
  while (day > lengths[month]!) {
    day -= lengths[month]!
    month = (month + 1) % 12
  }
  return `${MONTHS[month]} ${day}`
}

/** A payment provider's test dashboard, made up and plain: the card swapped for one that fails, and the clock moved on a month. */
function Dash({ scene, g, u, tall }: { scene: OldWayTestDriveScene; g: number; u: number; tall: boolean }) {
  const { fps } = useVideoConfig()
  const swapped = g >= AT.swapped
  const span = (() => {
    const [fm, fd] = scene.from.split(' ')
    const [tm, td] = scene.to.split(' ')
    const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    let days = Number(td) - Number(fd)
    for (let m = MONTHS.indexOf(fm!); m !== MONTHS.indexOf(tm!); m = (m + 1) % 12) days += lengths[m]!
    return days
  })()
  const day = Math.round(interpolate(g, [...AT.ticks], [0, span], { ...clamp, easing: (t) => 1 - (1 - t) * (1 - t) }))
  const clock = addDays(scene.from, day)
  const waiting = g >= AT.waits
  const spin = (g * 9) % 360
  const row = (label: string, value: ReactNode, action: ReactNode): ReactNode => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 20 * u, padding: `${22 * u}px ${26 * u}px`, borderTop: '1px solid #eceef1' }}>
      <div style={{ width: (tall ? 120 : 170) * u, flexShrink: 0, fontSize: 21 * u, color: '#6e7781' }}>{label}</div>
      <div style={{ flex: 1, fontSize: (tall ? 22 : 24) * u, color: '#1f2328', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</div>
      {action}
    </div>
  )
  const small = (text: string, down: number, pointer: boolean): ReactNode => (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <div style={{ padding: `${10 * u}px ${20 * u}px`, borderRadius: 8 * u, border: '1px solid #c9ced4', background: '#fff', fontSize: 21 * u, fontWeight: 600, color: '#1f2328', whiteSpace: 'nowrap', transform: `scale(${1 - down * 0.06})` }}>{text}</div>
      {pointer && <Tip u={u} down={down} />}
    </div>
  )
  const flash = spring({ frame: g - AT.swapped, fps, config: SLIDE })
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#f3f4f6', fontFamily: 'system-ui, sans-serif', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 * u, padding: `${16 * u}px ${28 * u}px`, background: '#fff', borderBottom: '1px solid #e3e6ea' }}>
        <div style={{ fontSize: 26 * u, fontWeight: 700, color: '#1f2328' }}>Payments</div>
        <div style={{ padding: `${4 * u}px ${12 * u}px`, borderRadius: 6 * u, background: '#fff3bf', color: '#8a6100', fontSize: 18 * u, fontWeight: 700, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>TEST MODE</div>
        <div style={{ flex: 1 }} />
        {!tall && <div style={{ fontSize: 22 * u, color: '#57606a' }}>Customers › {scene.email}</div>}
      </div>
      <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 44 * u }}>
        <div style={{ width: tall ? '92%' : '80%', maxWidth: 880 * u, background: '#fff', borderRadius: 14 * u, border: '1px solid #e3e6ea', overflow: 'hidden', boxShadow: '0 10px 30px rgba(0,0,0,0.05)' }}>
          <div style={{ padding: `${22 * u}px ${26 * u}px`, fontSize: 28 * u, fontWeight: 700, color: '#1f2328' }}>Subscription · {scene.plan}</div>
          {row('Status', waiting ? <span style={{ color: '#c92a2a', fontWeight: 600 }}>Renewal failed</span> : <span style={{ color: '#2f9e44', fontWeight: 600 }}>Active</span>, null)}
          {row(
            'Card',
            <span style={{ background: swapped ? `rgba(255,236,153,${0.9 * (1 - flash)})` : undefined, borderRadius: 6 * u, padding: `0 ${4 * u}px` }}>
              {swapped ? 'Ending 0002 · always declines' : 'Ending 4444'}
            </span>,
            small('Replace', pressing(g, [AT.replace]), g < AT.swapped),
          )}
          {row('Test clock', <span style={{ fontWeight: 600 }}>{clock}, 9:00</span>, small('Advance 1 month', pressing(g, [AT.advance]), g >= AT.swapped && g < AT.waits))}
          {waiting && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 * u, padding: `${22 * u}px ${26 * u}px`, borderTop: '1px solid #eceef1', background: '#fafbfc', fontSize: 22 * u, color: '#57606a' }}>
              <div style={{ width: 22 * u, height: 22 * u, borderRadius: '50%', border: `${3 * u}px solid #d0d5db`, borderTopColor: '#57606a', transform: `rotate(${spin}deg)` }} />
              Sending the renewal notice to your app…
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** The pointer resting on the control it is drawn inside, pressing it on `down`. */
function Tip({ u, down }: { u: number; down: number }) {
  return (
    <div style={{ position: 'absolute', left: '58%', top: '48%' }}>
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
  // Where the strip of screens sits: 0 the chat, 1 the app, 2 the dashboard, then back to the app.
  const at = spring({ frame: g - AT.app, fps, config: SLIDE }) + spring({ frame: g - AT.dash, fps, config: SLIDE }) - spring({ frame: g - AT.back, fps, config: SLIDE })
  const slot = (i: number): CSSProperties => ({ position: 'absolute', inset: 0, transform: `translateX(${(i - at) * 100}%)` })
  const dim = interpolate(g, [...AT.later], [0, 1, 1, 0], clamp)
  return (
    <AbsoluteFill style={{ opacity: 1 - leave, transform: `scale(${1 - leave * 0.05})`, filter: leave > 0 ? `blur(${leave * 14}px)` : undefined }}>
      <div style={{ position: 'absolute', inset: 0, opacity: enter, transform: `translateY(${(1 - enter) * 70}px) scale(${0.94 + 0.06 * enter})`, transformOrigin: `50% ${((box.y + box.h / 2) / height) * 100}%` }}>
        <Ticks box={box} />
        <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.radius, overflow: 'hidden', background: '#000', boxShadow: '0 0 0 1px rgba(255,255,255,0.11), 0 0 0 9px rgba(255,255,255,0.028), 0 60px 150px rgba(0,0,0,0.7)' }}>
          <div style={slot(0)}>
            <Chat scene={scene} g={g} u={u} side={tall ? '5%' : '13%'} />
          </div>
          <div style={slot(1)}>
            <App scene={scene} g={g} u={u} />
          </div>
          <div style={slot(2)}>
            <Dash scene={scene} g={g} u={u} tall={tall} />
          </div>
          <div style={{ position: 'absolute', inset: 0, background: `rgba(4,5,9,${0.78 * dim})`, backdropFilter: dim > 0 ? `blur(${dim * 7}px)` : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontFamily: SANS, fontSize: 104 * (tall ? 1.05 : 1), fontWeight: 640, letterSpacing: '-0.045em', color: '#eceef4', opacity: dim, transform: `scale(${0.94 + 0.06 * dim})` }}>{scene.later}</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  )
}
