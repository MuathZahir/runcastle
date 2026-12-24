import { AbsoluteFill, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import film from '../launch/film.json'
import opening from '../launch/opening.json'
import { timeline } from '../launch/timeline.mjs'
import { AppWindow, Backdrop, Brand, CUT, Caption, EndCard, Keys, LAYOUT, TextCard, useFonts, type ClipProps, type Track } from './Clip'
import { Ticks } from './OldWay'
import { CLOCK, Clock, Opening } from './Opening'

/**
 * The launch film: the opening drawn in Opening.tsx, a card, the scenes filmed
 * from the real app (launch/film.mjs) and the end card. The app's window stays
 * where it is while its scenes dissolve into one another, and the opening's
 * clock runs on above it.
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
        <Footage {...props} name={scene.name} f={f} />
        {before && f < CUT ? (
          <div style={{ position: 'absolute', inset: 0, opacity: 1 - smooth(f / CUT) }}>
            <Footage {...props} name={before.name} f={Math.round(before.seconds * fps)} />
          </div>
        ) : null}
      </div>
      <div style={{ opacity: enter }}>
        <Caption captions={[...FILM.scenes.flatMap((s) => (s.title ? [{ f: start(s) + 4, text: s.title }] : [])), { f: end, text: null }]} format="wide" f={frame} />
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
