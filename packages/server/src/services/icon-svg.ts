import { InvalidInputError } from '../errors'

/**
 * The check on a project icon's SVG (projects-show-their-own-logo). An agent
 * writes the text, and the browser shows it only as a mask over the letters'
 * colour, so what is drawn counts and its colours do not. Everything outside a
 * short list of plain shapes is refused, each time saying why: the agent fixes
 * its drawing from the message, and a broken icon never reaches a tile as an
 * empty square.
 */

/** Far above any one-shape icon, far below a traced photo. */
export const ICON_SVG_MAX = 4_096

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`
const ONE_NUMBER = new RegExp(`^${NUMBER}$`)
const NUMBERS = new RegExp(`^${NUMBER}(?:[\\s,]+${NUMBER})*$`)
const EACH_NUMBER = new RegExp(NUMBER, 'g')
const PATH_DATA = /^\s*[Mm][\d\s,.+\-eEMmLlHhVvCcSsQqTtAaZz]*$/
const TRANSFORM = new RegExp(
  `^(?:\\s*(?:translate|scale|rotate|skewX|skewY|matrix)\\(\\s*${NUMBER}(?:[\\s,]+${NUMBER})*\\s*\\)\\s*,?)+$`,
)

const number = (v: string): boolean => ONE_NUMBER.test(v)
const numbers = (v: string): boolean => NUMBERS.test(v.trim())
const oneOf =
  (...allowed: string[]) =>
  (v: string): boolean =>
    allowed.includes(v)
const paint = oneOf('none', 'currentColor')

type Check = (value: string) => boolean

/** How a shape is painted; also allowed on `svg` and `g`, whose children inherit it. */
const PAINT: Record<string, Check> = {
  fill: paint,
  stroke: paint,
  'stroke-width': number,
  'stroke-linecap': oneOf('butt', 'round', 'square'),
  'stroke-linejoin': oneOf('miter', 'round', 'bevel'),
  'stroke-miterlimit': number,
  'stroke-dasharray': (v) => v === 'none' || numbers(v),
  'stroke-dashoffset': number,
  'fill-rule': oneOf('nonzero', 'evenodd'),
  'clip-rule': oneOf('nonzero', 'evenodd'),
  transform: (v) => TRANSFORM.test(v),
}

const SHAPES: Record<string, Record<string, Check>> = {
  path: { d: (v) => PATH_DATA.test(v) },
  rect: { x: number, y: number, width: number, height: number, rx: number, ry: number },
  circle: { cx: number, cy: number, r: number },
  ellipse: { cx: number, cy: number, rx: number, ry: number },
  line: { x1: number, y1: number, x2: number, y2: number },
  polyline: { points: numbers },
  polygon: { points: numbers },
}

const ROOT: Record<string, Check> = {
  xmlns: oneOf('http://www.w3.org/2000/svg'),
  viewBox: (v) => v.trim().split(/[\s,]+/).join(' ') === '0 0 24 24',
  width: number,
  height: number,
}

/** What a shape cannot be seen without. */
const NEEDS: Record<string, readonly string[]> = {
  path: ['d'],
  rect: ['width', 'height'],
  circle: ['r'],
  ellipse: ['rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
}

const TAG = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y
const ATTRIBUTE = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g

interface Paint {
  fill: string
  stroke: string
  strokeWidth: number
}

function refuse(why: string): never {
  throw new InvalidInputError(`the icon was not saved: ${why}`)
}

function readAttributes(tag: string, text: string): Map<string, string> {
  const allowed = tag === 'svg' ? { ...ROOT, ...PAINT } : { ...PAINT, ...SHAPES[tag] }
  const found = new Map<string, string>()
  for (const match of text.matchAll(ATTRIBUTE)) {
    const name = match[1]!
    const value = match[2] ?? match[3] ?? ''
    if (found.has(name)) refuse(`<${tag}> has ${name} twice; a browser shows nothing for that.`)
    const check = Object.hasOwn(allowed, name) ? allowed[name] : undefined
    if (!check) refuse(`<${tag}> may not have ${name}.`)
    if (!check(value)) {
      if (name === 'fill' || name === 'stroke') {
        refuse(
          `${name}="${value.slice(0, 40)}" on <${tag}>: use only currentColor or none. ` +
            'The icon has one colour, so white does not cut a hole; put the hole in the same path with fill-rule="evenodd".',
        )
      }
      if (name === 'viewBox') refuse('draw it on viewBox="0 0 24 24".')
      refuse(`${name}="${value.slice(0, 40)}" on <${tag}> is not a value it can have.`)
    }
    found.set(name, value)
  }
  return found
}

const size = (attributes: Map<string, string>, name: string): number => Number(attributes.get(name) ?? 0)

/** Does the shape leave a mark: painted, and not of no size? */
function leavesMark(tag: string, attributes: Map<string, string>, look: Paint): boolean {
  const stroked = look.stroke !== 'none' && look.strokeWidth > 0
  const filled = look.fill !== 'none' && tag !== 'line'
  if (!stroked && !filled) return false
  if (tag === 'rect') return size(attributes, 'width') > 0 && size(attributes, 'height') > 0
  if (tag === 'circle') return size(attributes, 'r') > 0
  if (tag === 'ellipse') return size(attributes, 'rx') > 0 && size(attributes, 'ry') > 0
  // A path that only moves, "M0 0", draws nothing: any line or curve after it brings a third number.
  if (tag === 'path') return (attributes.get('d')!.match(EACH_NUMBER)?.length ?? 0) > 2
  return true
}

/**
 * Check an icon's SVG and return it trimmed, ready to store. Throws
 * `InvalidInputError` with the reason, written for the agent that drew it.
 */
export function checkIconSvg(input: string): string {
  const svg = input.trim()
  if (!svg) refuse('it is empty.')
  if (svg.length > ICON_SVG_MAX) {
    refuse(`it is ${svg.length} characters and the most is ${ICON_SVG_MAX}. Draw one simple shape, not a trace of the logo.`)
  }

  const open: { tag: string; look: Paint }[] = []
  let at = 0
  let closedRoot = false
  let marks = 0
  while (at < svg.length) {
    const space = /\s*/y
    space.lastIndex = at
    space.exec(svg)
    at = space.lastIndex
    if (at >= svg.length) break
    if (closedRoot) refuse('there is something after </svg>.')

    TAG.lastIndex = at
    const match = TAG.exec(svg)
    if (!match) refuse(`it cannot be read at "${svg.slice(at, at + 40)}". Use only plain tags: no text, comments or <?xml?> line.`)
    at = TAG.lastIndex
    const [, closing, name, attributeText, selfClosing] = match
    const tag = name!

    if (closing) {
      if (attributeText || selfClosing) refuse(`</${tag}> is not a closing tag.`)
      const last = open.pop()
      if (last?.tag !== tag) refuse(`</${tag}> closes ${last ? `<${last.tag}>` : 'nothing'}.`)
      if (open.length === 0) closedRoot = true
      continue
    }

    const parent = open.at(-1)
    if (!parent && tag !== 'svg') refuse('it must start with <svg>.')
    if (parent && tag !== 'g' && !Object.hasOwn(SHAPES, tag)) {
      refuse(`<${tag}> is not allowed. Use only g, ${Object.keys(SHAPES).join(', ')}.`)
    }
    if (parent && parent.tag !== 'svg' && parent.tag !== 'g') refuse(`<${tag}> cannot sit inside <${parent.tag}>.`)

    const attributes = readAttributes(tag, attributeText ?? '')
    if (tag === 'svg') {
      if (!attributes.has('xmlns')) refuse('<svg> needs xmlns="http://www.w3.org/2000/svg", or a browser shows nothing.')
      if (!attributes.has('viewBox')) refuse('draw it on viewBox="0 0 24 24".')
    }
    for (const needed of NEEDS[tag] ?? []) if (!attributes.has(needed)) refuse(`<${tag}> needs ${needed}.`)

    const above = parent?.look ?? { fill: 'currentColor', stroke: 'none', strokeWidth: 1 }
    const look: Paint = {
      fill: attributes.get('fill') ?? above.fill,
      stroke: attributes.get('stroke') ?? above.stroke,
      strokeWidth: attributes.has('stroke-width') ? size(attributes, 'stroke-width') : above.strokeWidth,
    }
    if (Object.hasOwn(SHAPES, tag) && leavesMark(tag, attributes, look)) {
      marks += 1
      if (tag === 'rect' && look.fill !== 'none' && size(attributes, 'width') >= 24 && size(attributes, 'height') >= 24) {
        refuse('a filled square covers the whole icon, so nothing else can be seen. The tile is already there; draw only the mark.')
      }
    }
    if (selfClosing) {
      if (!parent) refuse('it draws nothing.')
    } else open.push({ tag, look })
  }
  if (!closedRoot) refuse(open.length ? `<${open.at(-1)!.tag}> is never closed.` : 'it must start with <svg>.')
  if (marks === 0) refuse('it draws nothing: every shape is unpainted or has no size.')
  return svg
}
