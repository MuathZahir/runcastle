import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { LogoMark } from '../src/icons'
import questions from '../../../site/assets/screens/questions.png'

/**
 * The README's banner (site/assets/readme-banner.png): the pitch, and under
 * it the questions screenshot, cropped to the lead's working line and the
 * question sheet it opened. Laid out at 1280×802; capture it at 2× (2560×1604) after retaking the
 * screenshots, so the picture inside follows the app's colours. Before this
 * page the banner had no source and was redrawn by hand each time.
 */

/** The sidebar head's halftone, larger: dots shrinking away from the top right. */
const HALFTONE =
  'radial-gradient(circle, color-mix(in oklab, var(--color-text) 14%, transparent) 1.1px, transparent 1.4px) 0 0 / 12px 12px'

function Banner() {
  return (
    <div className="relative overflow-hidden bg-canvas font-sans text-text" style={{ width: 1280, height: 802 }}>
      <div
        aria-hidden
        className="absolute top-0 right-0"
        style={{
          width: 640,
          height: 420,
          background: HALFTONE,
          maskImage: 'radial-gradient(ellipse at top right, black, transparent 70%)',
        }}
      />
      <div className="absolute flex items-center gap-4" style={{ left: 64, top: 44 }}>
        <LogoMark size={26} variant="solid" />
        <span style={{ fontSize: 25, letterSpacing: '-0.01em' }}>runcastle</span>
      </div>
      <h1
        className="absolute m-0 font-semibold"
        style={{ left: 60, top: 104, fontSize: 70, lineHeight: '72px', letterSpacing: '-0.045em' }}
      >
        Stop babysitting
        <br />
        your coding agents.
      </h1>
      <p
        className="absolute m-0 text-text-secondary"
        style={{ left: 64, top: 266, width: 760, fontSize: 21, lineHeight: '29px' }}
      >
        An opinionated, local-first workspace for Claude Code and Codex.
      </p>
      <div
        className="absolute overflow-hidden rounded-t-lg ring-1 ring-border"
        style={{ left: 64, top: 332, width: 1152, height: 470 }}
      >
        {/* Drawn 1152×720 and lifted 250px: from the lead's "Editing" line down to the sheet's Skip. */}
        <img src={questions} alt="" className="block" style={{ width: 1152, height: 720, marginTop: -250 }} />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Banner />
  </StrictMode>,
)
