/**
 * The pictures on runcastle.dev/docs are the app's own components, rendered here
 * to static HTML with sample data and written into the docs pages between
 * `<!-- app:<name> -->` and `<!-- /app:<name> -->` markers, each figure's
 * caption with it. The pictures themselves live in docs-pictures.tsx, which
 * docs-pictures.html also mounts live. Each one sits in a declarative shadow
 * root with the app's compiled CSS, so the app's styles and the site's never
 * touch, and the pages stay free of JS.
 *
 * Rerun it whenever the app's look moves:
 *
 *   bun run --filter @runcastle/web build    # the app's CSS, into apps/web/dist
 *   bun apps/web/preview/docs-pages.tsx      # re-render every docs picture
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { TooltipProvider } from '../src/ui/tooltip'
import { effortLabel } from '../src/components/settings/ModelTable'
import { MODELS, OPUS, PICTURES, ROWS } from './docs-pictures'

const root = resolve(import.meta.dirname, '../../..')
const site = join(root, 'site')

// ---------------------------------------------------------------- writing

const BASE =
  'font-family:var(--font-sans);color:var(--color-text);font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased;text-align:left'

function shadowed(name: string): string {
  const pic = PICTURES[name]
  if (!pic) throw new Error(`no picture "${name}"`)
  let html = renderToStaticMarkup(<TooltipProvider>{pic.el}</TooltipProvider>)
  if (name === 'models') {
    // Radix's SelectValue writes the chosen item's text only once mounted in a
    // browser; a static render leaves it empty. Fill each row's in order, with
    // the words the app shows there.
    const label = (id: string) => MODELS.find((m) => m.id === id)?.label ?? id
    const shown = ROWS.flatMap((r) => {
      const model = r.own.model ?? r.follows?.model ?? OPUS
      const effort = r.own.effort ? effortLabel(r.own.effort) : r.follows ? `Default · ${effortLabel(r.follows.effort ?? '')}` : 'Model’s default'
      return [r.own.model ? label(model) : `Default · ${label(model)}`, effort]
    })
    let i = 0
    html = html.replace(/<span style="pointer-events:none"><\/span>/g, () => `<span style="pointer-events:none">${shown[i++] ?? ''}</span>`)
    if (i !== shown.length) throw new Error(`models: filled ${i} selects for ${shown.length} cells`)
  }
  return (
    `<div class="doc-app" style="--w: ${pic.width}px"><template shadowrootmode="open">` +
    `<link rel="stylesheet" href="/assets/docs/app.css" /><div style="${BASE}">${html}</div>` +
    `</template></div>`
  )
}

// The app's CSS, without its @font-face rules: the site loads Geist itself, and
// a shadow root ignores @font-face anyway.
const dist = join(root, 'apps/web/dist/assets')
const cssFile = readdirSync(dist).find((f) => f.startsWith('index-') && f.endsWith('.css'))
if (!cssFile) throw new Error('no built CSS in apps/web/dist/assets: run `bun run --filter @runcastle/web build` first')
const built = readFileSync(join(dist, cssFile), 'utf8').replace(/@font-face\{[^}]*\}/g, '')
// Tailwind declares its defaults (a solid border style among them) with
// @property, which a shadow root ignores; its own fallback block for browsers
// without @property says the same, so it applies here unconditionally. It goes
// back in Tailwind's first layer: unlayered, it would beat every utility that
// sets one of those values (the wizard's step numbers set --tw-content).
const fallback = built.match(/\*,:before,:after,::backdrop\{[^}]*\}/)?.[0]
if (!fallback) throw new Error('the built CSS has no Tailwind property fallback block')
const css = `${built}\n@layer properties{${fallback}}`
writeFileSync(join(site, 'assets/docs/app.css'), css)

// A picture, and the figure's caption right after it.
const MARK = /<!-- app:([a-z-]+) -->[\s\S]*?<!-- \/app:\1 -->(\s*)<figcaption>[^<]*<\/figcaption>/g
let count = 0
for (const page of ['docs/index.html', 'docs/features/index.html', 'docs/orchestrator/index.html', 'docs/vps/index.html']) {
  const path = join(site, page)
  const before = readFileSync(path, 'utf8')
  const after = before.replace(MARK, (_, name: string, gap: string) => {
    count++
    return `<!-- app:${name} -->${shadowed(name)}<!-- /app:${name} -->${gap}<figcaption>${PICTURES[name]!.caption}</figcaption>`
  })
  if (after !== before) writeFileSync(path, after)
}
console.log(`docs-pages: ${count} pictures rendered, app.css ${(css.length / 1024).toFixed(0)} KB`)
// Some app modules start timers on import (live clocks, polling helpers); the
// render is done, so leave rather than wait on them.
process.exit(0)
