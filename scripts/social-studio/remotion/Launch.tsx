import type { CSSProperties } from 'react'
import { AbsoluteFill, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import film from '../launch/film.json'
import opening from '../launch/opening.json'
import { timeline } from '../launch/timeline.mjs'
import { AppWindow, Backdrop, Brand, CUT, EndCard, Keys, LAYOUT, TextCard, useFonts, Words, type ClipProps, type Track } from './Clip'
import { Chores, Struck, Wall } from './Drawn'
import { Ticks } from './OldWay'
import { CLOCK, Clock, Opening } from './Opening'

/**
 * The launch film: the opening drawn in Opening.tsx, a card, the scenes filmed
 * from the real app (launch/film.mjs) with two drawn ones between them
 * (Drawn.tsx), and the end card. The window stays where it is while the scenes
 * dissolve into one another, and the opening's clock runs on above it.
 */
const FILM = timeline(opening, film)
export const launchSeconds = FILM.seconds

export type LaunchProps = {
  /** Where the fonts and the filmed frames are served from (launch/render.mjs). */
  base: string
  /** What launch/film.mjs wrote down for each scene. */
  tracks: Record<string, Track>
}

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const smooth = (t: number) => t * t * (3 - 2 * t)
const L = LAYOUT.wide
const H = (L.w * 9) / 16

const minutes = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return h! * 60 + m!
}
/** The clock's stops: the old day's end winds back to the morning on the card, then each scene moves it on. */
const HANDS: Array<[number, number]> = [
  [FILM.card.at + 0.5, CLOCK.at(-1)![1]],
  [FILM.card.at + 1.7, minutes(FILM.scenes[0]!.clock)],
  ...FILM.scenes.slice(1).flatMap((s, i): Array<[number, number]> => [
    [s.at - 0.05, minutes(FILM.scenes[i]!.clock)],
    [s.at + 0.45, minutes(s.clock)],
  ]),
]

/** One scene's footage, held on its last frame once it has run out. */
function Footage({ name, base, tracks, f }: LaunchProps & { name: string; f: number }) {
  const track = tracks[name]
  if (!track) return null
  const props: ClipProps = { format: 'wide', width: 1920, height: 1080, base: `${base}/film/${name}`, track, intro: [], headline: '', outro: { line: '' } }
  return <AppWindow props={props} f={f} />
}

/** What a scene shows at its frame `f`: its footage, or its drawing. */
function Picture({ name, f, ...props }: LaunchProps & { name: string; f: number }) {
  const { fps } = useVideoConfig()
  if (name === 'chores') return <Chores t={f / fps} />
  if (name === 'wall') return <Wall t={f / fps} />
  return <Footage {...props} name={name} f={f} />
}

/** The titles, each until the next scene that has one; the wall of small things needs none. */
const TITLES = FILM.scenes.flatMap((s) => (s.title ? [{ from: s.at + 0.06, swap: s.at + s.swap, old: s.old!, text: s.title, to: FILM.scenes.find((n) => n.at > s.at && (n.title || n.name === 'wall'))!.at }] : []))
const TITLE: CSSProperties = { fontFamily: 'Geist, system-ui, sans-serif', fontSize: L.caption.size, fontWeight: 600, letterSpacing: '-0.035em', lineHeight: 1.1, whiteSpace: 'pre' }
const TITLE_GAP = 40
/** How wide a title is, to centre it alone first and beside its answer after. */
function widthOf(text: string) {
  const pen = document.createElement('canvas').getContext('2d')!
  pen.font = `600 ${L.caption.size}px Geist`
  pen.letterSpacing = `${-0.035 * L.caption.size}px`
  return pen.measureText(text).width
}
/** The line above the window: the old annoyance on its own, then struck out with what runcastle does beside it. */
function Title() {
  const frame = useCurrentFrame()
  const { fps, width } = useVideoConfig()
  const t = frame / fps
  const title = TITLES.find((x) => t >= x.from && t < x.to)
  if (!title) return null
  const swap = Math.round(title.swap * fps)
  const out = interpolate(t, [title.to - 0.2, title.to - 0.02], [0, 1], clamp)
  const enter = spring({ frame: frame - title.from * fps, fps, config: { damping: 200, stiffness: 170 } })
  const struck = spring({ frame: frame - swap, fps, config: { damping: 200, stiffness: 220 } })
  const make = spring({ frame: frame - swap - 7, fps, config: { damping: 200, stiffness: 150 } })
  const [old, text] = [widthOf(title.old), widthOf(title.text)]
  const left = (width - old - make * (TITLE_GAP + text)) / 2
  return (
    <div style={{ ...TITLE, position: 'absolute', left: 0, width, top: L.caption.y - L.caption.size * 0.55, color: '#eceef4', opacity: 1 - out, transform: `translateY(${-out * 14}px)`, filter: out > 0 ? `blur(${out * 6}px)` : undefined }}>
      <div style={{ position: 'absolute', left, opacity: enter * (1 - 0.2 * struck), transform: `translateY(${(1 - enter) * 16}px)`, filter: enter < 0.98 ? `blur(${(1 - enter) * 8}px)` : undefined }}>
        <Struck p={struck}>{title.old}</Struck>
      </div>
      {frame >= swap + 7 ? (
        <div style={{ position: 'absolute', left: left + old + TITLE_GAP }}>
          <Sequence from={swap + 7} layout="none">
            <Words text={title.text} step={2} />
          </Sequence>
        </div>
      ) : null}
    </div>
  )
}

function Scenes(props: LaunchProps) {
  const frame = useCurrentFrame()
  const { fps, height } = useVideoConfig()
  const start = (s: { at: number }) => Math.round(s.at * fps)
  const first = start(FILM.scenes[0]!)
  const end = start(FILM.end)
  const i = Math.max(0, FILM.scenes.findLastIndex((s) => start(s) <= frame))
  const scene = FILM.scenes[i]!
  const f = frame - start(scene)
  const before = FILM.scenes[i - 1]
  const enter = spring({ frame: frame - first, fps, config: { damping: 200, stiffness: 90 } })
  const leave = interpolate(frame, [end - 4, end + 18], [0, 1], { ...clamp, easing: (t) => t * t })
  const track = props.tracks[scene.name]
  return (
    <AbsoluteFill style={{ opacity: 1 - leave, transform: `scale(${1 - leave * 0.05})`, filter: leave > 0 ? `blur(${leave * 14}px)` : undefined }}>
      <div style={{ position: 'absolute', inset: 0, opacity: enter, transform: `translateY(${(1 - enter) * 70}px) scale(${0.94 + 0.06 * enter})`, transformOrigin: `50% ${((L.y + H / 2) / height) * 100}%` }}>
        <Ticks box={{ x: L.x, y: L.y, w: L.w, h: H }} />
        <Picture {...props} name={scene.name} f={f} />
        {before && f < CUT ? (
          <div style={{ position: 'absolute', inset: 0, opacity: 1 - smooth(f / CUT) }}>
            <Picture {...props} name={before.name} f={Math.round(before.seconds * fps)} />
          </div>
        ) : null}
      </div>
      <div style={{ opacity: enter }}>
        <Title />
        <Brand format="wide" />
        {track ? <Keys track={track} f={f} y={L.y + H - 34} /> : null}
      </div>
    </AbsoluteFill>
  )
}

export function Launch(props: LaunchProps) {
  useFonts(props.base)
  const { fps } = useVideoConfig()
  const frame = useCurrentFrame()
  const t = frame / fps
  const at = (s: number) => Math.round(s * fps)
  const { card, end } = FILM
  const cardFrames = at(card.seconds)
  return (
    <AbsoluteFill>
      <Backdrop />
      <Sequence durationInFrames={at(opening.seconds)}>
        <Opening />
      </Sequence>
      <Sequence from={at(card.at)} durationInFrames={cardFrames}>
        <TextCard card={card} size={128} frames={cardFrames} />
      </Sequence>
      {frame >= at(card.at + card.seconds) && frame < at(end.at) + 20 ? <Scenes {...props} /> : null}
      {t >= card.at && t < end.at + 0.4 ? (
        <Clock
          minutes={interpolate(t, HANDS.map((h) => h[0]), HANDS.map((h) => h[1]), { ...clamp, easing: smooth })}
          opacity={interpolate(t, [card.at + 0.1, card.at + 0.4, end.at - 0.05, end.at + 0.3], [0, 1, 1, 0], clamp)}
        />
      ) : null}
      <Sequence from={at(end.at) + 12}>
        <EndCard line={end.line} format="wide" />
      </Sequence>
    </AbsoluteFill>
  )
}
