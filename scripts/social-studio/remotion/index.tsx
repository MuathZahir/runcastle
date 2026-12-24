import { type CalculateMetadataFunction, Composition, registerRoot } from 'remotion'
import { Clip, appStart, clipFrames, type ClipProps } from './Clip'
import { Opening, openingSeconds } from './Opening'

const empty: ClipProps = {
  format: 'wide',
  width: 1920,
  height: 1080,
  base: '',
  track: { fps: 60, w: 1280, h: 720, touch: false, frames: 60, cursor: [], clicks: [], keys: [], zooms: [], captions: [] },
  intro: [],
  headline: '',
  outro: { line: '' },
}

const metadata: CalculateMetadataFunction<ClipProps> = ({ props }) => ({
  width: props.width,
  height: props.height,
  fps: props.track.fps,
  durationInFrames: clipFrames(props),
  props: { ...props, appStart: appStart(props) },
})

/** `Clip` draws every demo clip: its size and length come from what was filmed (record.mjs). `Opening` is the launch film's first part (launch/). */
function Root() {
  return (
    <>
      <Composition
        id="Clip"
        component={Clip}
        fps={60}
        width={1920}
        height={1080}
        durationInFrames={60}
        defaultProps={empty}
        calculateMetadata={metadata}
      />
      <Composition id="Opening" component={Opening} fps={60} width={1920} height={1080} durationInFrames={Math.round(openingSeconds * 60)} defaultProps={{ base: '' }} />
    </>
  )
}

registerRoot(Root)
