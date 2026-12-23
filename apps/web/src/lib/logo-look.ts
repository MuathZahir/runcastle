import type { ResolvedTheme } from './theme'

/**
 * How a project's logo sits on its tile, read from its own pixels
 * (projects-show-their-own-logo decision 11): one that fills its square fills
 * the tile, a see-through one stands on its own at full size, and only one that
 * would vanish against the app's ground gets a solid tile behind it.
 */
export interface LogoLook {
  /** Its corners are painted: it fills the tile, edge to edge. */
  fills: boolean
  /** The artwork's box within the square, 0–1, without its see-through margin. */
  box: { x: number; y: number; w: number; h: number }
  /** The themes it would vanish in: mostly the colour of that theme's ground. */
  lostIn: readonly ResolvedTheme[]
}

/** The two grounds' relative luminance (`--color-canvas`), dark and light. */
const GROUND: Record<ResolvedTheme, number> = { dark: 0.0019, light: 0.92 }
/** Below this contrast a pixel does not read against the ground. */
const READS = 1.6
/** This share of the artwork must read, or the logo counts as lost. */
const ENOUGH = 0.35

const channel = (v: number) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/** The look of a `size`×`size` RGBA picture; null for one with nothing painted. */
export function logoLook(data: ArrayLike<number>, size: number): LogoLook | null {
  let [left, top, right, bottom] = [size, size, -1, -1]
  let painted = 0
  const reads: Record<ResolvedTheme, number> = { dark: 0, light: 0 }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      if (data[i + 3]! < 48) continue
      painted++
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      const lum = 0.2126 * channel(data[i]!) + 0.7152 * channel(data[i + 1]!) + 0.0722 * channel(data[i + 2]!)
      if (contrast(lum, GROUND.dark) >= READS) reads.dark++
      if (contrast(lum, GROUND.light) >= READS) reads.light++
    }
  }
  if (painted === 0) return null
  const last = size - 1
  const solid = (x: number, y: number) => data[(y * size + x) * 4 + 3]! >= 250
  return {
    fills: solid(0, 0) && solid(last, 0) && solid(0, last) && solid(last, last),
    box: { x: left / size, y: top / size, w: (right - left + 1) / size, h: (bottom - top + 1) / size },
    lostIn: (['dark', 'light'] as const).filter((t) => reads[t] / painted < ENOUGH),
  }
}

const SAMPLE = 64

/** A loaded image's look, or null where the browser cannot say (it is then drawn as it is). */
export function readLogoLook(img: HTMLImageElement): LogoLook | null {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SAMPLE
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    const [w, h] = [img.naturalWidth || SAMPLE, img.naturalHeight || SAMPLE]
    const fit = SAMPLE / Math.max(w, h)
    ctx.drawImage(img, (SAMPLE - w * fit) / 2, (SAMPLE - h * fit) / 2, w * fit, h * fit)
    return logoLook(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data, SAMPLE)
  } catch {
    return null
  }
}

/** The zoom that brings the artwork's longer side to `target` of the tile, and the shift that centres it. */
export function logoTransform(look: LogoLook, target: number): string {
  const { x, y, w, h } = look.box
  const zoom = Math.min(target / Math.max(w, h), 2)
  return `scale(${zoom.toFixed(3)}) translate(${((0.5 - x - w / 2) * 100).toFixed(2)}%, ${((0.5 - y - h / 2) * 100).toFixed(2)}%)`
}
