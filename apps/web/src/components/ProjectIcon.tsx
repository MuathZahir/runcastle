import type { ReactNode } from 'react'
import { cx, Spinner } from '../ui'

/**
 * A project's simple one-colour icon, drawn from its logo by an agent. Only its
 * shape is used, as a mask over the letters' own colour, so it changes with the
 * tile exactly as the letters do, and an SVG in it cannot run script.
 */
export function ProjectIcon({ src }: { src: string }) {
  const mask = `url("${src.replaceAll('"', '%22')}") center / contain no-repeat`
  return <span aria-hidden className="size-[56%] bg-current" style={{ mask, WebkitMask: mask }} />
}

/** The spinner's box, the dot's own size and place (`sm`: a 20px tile), and the bite it takes out of the tile. */
const CORNER = {
  sm: { ring: '-top-0.5 -right-0.5 size-2', bite: '[mask-image:radial-gradient(circle_at_calc(100%-2px)_2px,transparent_5.25px,#000_5.75px)]' },
  md: { ring: '-top-0.5 -right-0.5 size-2.5', bite: '[mask-image:radial-gradient(circle_at_calc(100%-3px)_3px,transparent_6.75px,#000_7.25px)]' },
} as const

/**
 * A tile's face with the corner spinner while something works in the project.
 * The spinner takes the dot's place at the dot's size, and the tile is really
 * cut away around it, so it sits clean on any ground: the strip, a card, a
 * hovered line.
 */
export function WorkingFace({ working, size = 'md', children }: { working: boolean; size?: keyof typeof CORNER; children: ReactNode }) {
  return (
    <>
      <span className={cx('absolute inset-0 rounded-[inherit]', working && CORNER[size].bite)}>{children}</span>
      {working && (
        <span
          role="img"
          aria-label="Working"
          className={cx(
            'absolute inline-flex animate-fade-in rounded-full',
            // The strip's focus outline runs through this corner: it breaks around the spinner, as around the dot.
            'group-focus-visible/btn:bg-canvas group-focus-visible/btn:ring-2 group-focus-visible/btn:ring-canvas',
            CORNER[size].ring,
          )}
        >
          <Spinner className="size-full!" />
        </span>
      )}
    </>
  )
}
