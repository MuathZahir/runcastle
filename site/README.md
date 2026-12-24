# site

The runcastle landing page, plus the docs and comparison pages. Static files and
assets, no runtime dependencies.

```
index.html          the landing page                      GENERATED, see below
landing.css         its styles, fonts included            GENERATED
landing.js          its motion: one clock, eight scenes   GENERATED
film.css, film.js   the film on the landing page: its block and its pop-up player, written by hand
404.html            the page for unknown addresses; it makes Pages answer them with status 404
styles.css          tokens and chrome for docs/ and compare/
content.css         the reading surface for docs/ and compare/, on top of styles.css
docs.css            docs-only additions: the stage row and where the app pictures sit
install.sh          the one-line install for macOS and Linux; hands over to `runcastle setup`
install.ps1         the same for Windows
_headers            serves both install scripts as plain text
_redirects          old addresses: the retired docs pages and the old /compare/claude-code/ post
docs/, compare/     article pages; they load styles.css + content.css (docs also docs.css, docs.js)
  docs/             get started; features/ how a feature goes; orchestrator/; vps/ another
                    machine or your phone
assets/
  og.png            the social card: a capture of the top of the landing page
  favicon.svg       copy of apps/web/public/favicon.svg
  fonts/            Geist + Geist Mono variable subsets (latin), self-hosted
  logos/            Simple Icons brand marks (used by the compare pages)
  screens/          PNG captures of the app, for the root README
  posts/            the same captures as 1840px WebP, for the compare posts
  docs/app.css      the app's own CSS, for the docs pictures (generated, see below)
  video/            the launch film, its still and its captions; the landing page plays it
```

## The landing page is generated from its design canvas

The page is designed on a Claude Design canvas ("Runcastle Landing Refresh"),
whose one artboard, `project/Main.dc.html`, is the source of truth.
`scripts/port-landing.mjs` turns that artboard into the three generated files:

```sh
node scripts/port-landing.mjs path/to/Main.dc.html
```

- **`index.html`** is the artboard's markup, pre-rendered in its switched-off
  first frame, so it reads without JS. Every value the scenes change is a
  `data-b-<attr>` template (class lists, a few positions) or a `data-t` text
  slot; clicks are `data-on-click`. Two parts are hand-written and the port keeps
  them as they are: the `<head>`, between the two "page head" comments (edit titles
  and social tags there), and the film's section, between the two "film band"
  comments. The canvas does not know the film.
- **`landing.css`** is the artboard's stylesheet with the self-hosted fonts.
- **`landing.js`** is the artboard's own component code plus a 30-line binder:
  each tick it re-evaluates the component and patches the bound attributes.

Do not hand-edit the generated files: change the canvas and run the port again.
The port is deterministic (running it twice gives identical files), so a diff
after a port is exactly the design change.

### How the page moves

- **The hero and seven bands are isometric CSS scenes.** Cubes are three faces
  (`f-t`, `f-s`, `f-e`) on a fixed orthographic camera; height is the animatable
  `--h` property. Each scene is one method that maps its time `t` to class
  strings; CSS transitions do the motion.
- **One 100 ms clock, one clock per band.** A band is switched off (no grid, no
  spotlight, screens dark, nothing moving) until it is 40% in view. Then its light
  comes up over about 2.5 s and, 1.6 s later, its own loop starts at `t = 0`. An
  `IntersectionObserver` drives this; there are no scroll listeners.
- **Reduced motion** (`prefers-reduced-motion`) shows each scene's still frame
  with the light on.
- **The closing castle** is the logo in 3D. It builds once when the install
  section comes into view.

## Preview locally

Nothing to compile for a preview: any static server shows the page.

```sh
cd site && npx --yes serve -l 4599   # then open http://localhost:4599
```

Every page links its files from the root (`/styles.css`), so serve the `site`
directory itself rather than opening the files from disk. To check status codes and
redirects as Cloudflare Pages answers them, use `npx wrangler@4 pages dev site`
from the repository root.

## Unknown addresses return a 404

Keep `404.html`. Without it, Pages answers every unknown address with the landing
page and status 200. Links in every page must start from the root (`/docs/`, not
`docs/`): on a made-up address a relative link makes another made-up address, and
crawlers follow those without end. `scripts/site-links.test.ts` fails on either.

## CSS, JS and film links carry a version

Every page links its CSS, its JS and the files in `assets/video/` as
`file.css?v=<hash of its contents>`.
`runcastle.dev` tells browsers to keep those files for 4 hours, so without a new
address a returning visitor gets the new page with the old styles. A `_headers`
rule does not help: the domain's cache setting overrides a shorter one.

After editing any CSS or JS file here, replacing the film, or re-rendering the docs pictures, run:

```sh
node scripts/stamp-site.mjs
```

The landing page port runs it itself, and the tests fail if a link is out of date.

## Deploy

Published as a **Cloudflare Pages** project (`runcastle-site`, direct upload) on
the apex, `https://runcastle.dev`. It needs no runtime, so the build command is
empty and the output directory is `site`.

```sh
npx wrangler@4 pages deploy site --project-name=runcastle-site --branch=main
```

The absolute URLs in `<head>` (`canonical`, `og:url`, `og:image`) point at
`https://runcastle.dev/`. Change them if the page is served elsewhere, or the
preview cards will point at the wrong host.

**Release before a site deploy.** `install.sh` and `install.ps1` call
`runcastle setup` on whatever npm serves as `latest`, so a release must reach
npm before a site deploy that changes what they call. See `docs/RELEASE.md`.

### The film and `Range` requests

`assets/video/` holds the launch film, its still and its captions. How to make it
again is in `docs/features/a-new-launch-film/brief.md`. The landing page plays it from the
block under the top, and loads nothing of the film before the click. Test
seeking on `runcastle.dev`, not `*.pages.dev`: Pages answers every
`Range` request with `200` and the whole file, so the film cannot seek there.
Only the proxied apex returns `206`.

## `assets/og.png`

The social card is the top 1200x630 of the landing page, captured at 2x. To
refresh it, serve the page and run headless Chrome over it:

```sh
chrome --headless=new --hide-scrollbars --force-device-scale-factor=2 \
  --window-size=1200,630 --virtual-time-budget=4000 \
  --screenshot=site/assets/og.png http://localhost:4599/
```

The hero is animated, so take the frame from a real-time browser rather than a
virtual-time screenshot: load the page at 1200x630 with a device scale factor of
2, wait about 7 s (three features mid-build), then capture. Keep
`og:image:width` / `og:image:height` in step with the file.

## `assets/screens/` and the root README

Markdown cannot run CSS, so the root README needs real images. The PNGs here are
captures of **the app itself**, not of the page's mockups: the whole app, mounted
by `apps/web/preview/readme-shots.html` on sample data (the `runcastle-demo`
project and its `shiplog` journal app, in `readme-shots-data.ts`), in the dark
theme, at 1440x900 CSS px and 2x. Every screen is the real UI; only the data is
made up. Nothing on the landing page uses them. `assets/posts/` holds the same
captures as 1840px WebP, for the compare posts.

`assets/readme-banner.png`, the README's header, is the exception: it is the hero of
this page (brand, headline, the stage blocks) rendered over `build.png` as
the castle wall, at 1280px and 2x.

Recapture them whenever the app's look moves; stale screenshots are what this
folder exists to avoid. With the app's dev server running:

```sh
node apps/web/preview/readme-shots-capture.mjs          # every screen, the banner and the posts
node apps/web/preview/readme-shots-capture.mjs review   # just one
```

## The docs pictures are the app's own components

Every picture on the docs pages is the app's real React components, rendered to
static HTML with sample data by `apps/web/preview/docs-pages.tsx`. The script
writes each one between `<!-- app:<name> -->` and `<!-- /app:<name> -->` in the
page, inside a declarative shadow root that loads `assets/docs/app.css`, the
app's compiled CSS. The app's styles and the site's never touch, the text stays
live and sharp, and the pages still load no JS.

Re-render them whenever the app's look moves:

```sh
bun run --filter @runcastle/web build    # compiles the app's CSS into apps/web/dist
bun apps/web/preview/docs-pages.tsx      # re-renders every picture and app.css
```

To add a picture, add an entry to `PICTURES` in `docs-pictures.tsx` and a marker pair
where it goes in a page. The sample data is one running example: tags on
shiplog, the README's demo app.

## House rules

- **Tokens come from the design system.** `landing.css`, `styles.css` and
  `apps/web/src/theme.css` hold the same values; keep them in step.
- **One accent.** Blue, spent on focus, selection, links and "live". Green and red
  are ticket states only (landed, failed). The primary button is never
  accent-filled.
- **Dark only.** The page is theme-locked and no section inverts. The sample app
  shown in the scenes (Ledgerline) is somebody else's product, but it is dark too.
- **One headline and one short line per band**, plus its scene. No eyebrows, no
  paragraphs.
- **Text is drawn on the blocks.** In the scenes, every label is printed flat on a
  face and read from the same side; nothing floats or turns toward the viewer.
- **Mono is for strings you could paste into a terminal**: commands and commits.
- **No scroll listeners.** Lighting is an `IntersectionObserver`, motion is CSS,
  and nothing moves under `prefers-reduced-motion`.
- **The landing page and the article pages share no CSS.** `index.html` loads
  `landing.css` and `film.css`; `docs/` and `compare/` load `styles.css` + `content.css`.
