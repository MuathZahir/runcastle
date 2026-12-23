import { useState, type ReactNode } from 'react'
import { logoTransform, readLogoLook, type LogoLook } from '../lib/logo-look'
import { useTheme } from '../lib/theme'
import { cx, Spinner } from '../ui'

/**
 * A project's own logo, filling the tile it is put in
 * (projects-show-their-own-logo). It goes in an `<img>`, never inlined, so an
 * SVG from a repo cannot run script. The tile passes its letters as `letters`:
 * they show when there is no logo, or when its file will not load.
 */

/** Looks already read, so a tile drawn again never blinks. */
const looks = new Map<string, LogoLook | null>()

export function ProjectLogo({ src, letters, lit = false }: { src?: string | null; letters: ReactNode; /** Carried in a drag: as if hovered. */ lit?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null)
  const [, setRead] = useState(0)
  const theme = useTheme().resolved
  if (!src || failed === src) return letters
  const look = looks.get(src)
  const lost = !!look && !look.fills && look.lostIn.includes(theme)
  return (
    <span
      data-see-through={look && !look.fills && !lost ? '' : undefined}
      className={cx(
        'absolute inset-0 rounded-[inherit] transition-[filter] duration-(--dur-2) ease-app group-hover/btn:brightness-110',
        lit && 'brightness-110',
        // Only a logo on a square is cut to the tile's corners; one on its own keeps its own.
        (!look || look.fills || lost) && 'overflow-hidden',
        lost && (theme === 'dark' ? 'bg-[#fff]' : 'bg-[#000]'),
      )}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        onLoad={(e) => {
          if (!looks.has(src)) looks.set(src, readLogoLook(e.currentTarget))
          // Even when another tile read it first: this one still has to show it.
          setRead((n) => n + 1)
        }}
        onError={() => setFailed(src)}
        style={look && !look.fills ? { transform: logoTransform(look, lost ? 0.78 : 1) } : undefined}
        className={cx('block size-full object-contain', look === undefined && 'opacity-0')}
      />
      {/* The one hairline, over a logo that fills: a dark one still has an edge on the dark ground. Firmer under the pointer. */}
      {look?.fills && (
        <span
          aria-hidden
          className={cx(
            'absolute inset-0 rounded-[inherit] transition-shadow duration-(--dur-2) ease-app group-hover/btn:shadow-[inset_0_0_0_1px_var(--color-border-strong)]',
            lit ? 'shadow-[inset_0_0_0_1px_var(--color-border-strong)]' : 'shadow-[inset_0_0_0_1px_var(--color-border)]',
          )}
        />
      )}
    </span>
  )
}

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
