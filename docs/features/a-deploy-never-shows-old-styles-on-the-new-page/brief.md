## Purpose

The site in `site/` is published to Cloudflare Pages (project `runcastle-site`, live at runcastle.dev). After the deploy on 2026-12-10 the human opened the landing page and the "Get called only when you want to be." section was broken: every block sat at one point with no size. A fresh load renders it correctly. Their browser had paired the new `index.html` with the old `landing.css`.

The cause, measured on the live site: the page itself is served with `cache-control: public, max-age=0, must-revalidate`, but `landing.css` (and the other CSS and JS files) with `public, max-age=14400, must-revalidate`. So anyone who visited in the 4 hours before a deploy sees new markup with old styles and script until their copy expires.

This feature makes that mismatch impossible: after a deploy, a returning visitor's browser uses the new CSS and JS with the new page.

## Must not swallow

- Only the `site/` folder (and a deploy note in `site/README.md` if the deploy steps change). No changes to `apps/web` or the packages.
- No redesign or content change of any page. `index.html`, `landing.css` and `landing.js` are generated from a design canvas; keep any edit to them minimal, and note it in the brief so the next port from the canvas keeps it.
- Do not deploy. The epic deploys after the merge.

## Decided with the human

- Asked "Do you want a quick feature that makes every deploy show up correctly at once for returning visitors?", the human answered: "Can't you do it yourself and push the changes?" They want it fixed and live without being involved, so this runs at the Nothing level and the epic publishes it once it merges.

## Understood (the epic's reading, not settled)

- The simplest fix is probably a rule in `site/_headers` that serves the site's CSS and JS with `Cache-Control: public, max-age=0, must-revalidate`, like the pages already are. The browser then revalidates with the ETag, which costs one cheap request and needs no build step and no edit to generated files. Check with Cloudflare Pages' current docs (`npx ctx7@latest`) that a `_headers` rule replaces the default `Cache-Control` for static assets rather than adding a second one.
- The other way is a version stamp on the links (`landing.css?v=<hash>`) set by a script before each deploy. It adds a step someone must remember, so prefer the headers rule unless it does not work.
- Cover every page's own CSS and JS (`landing.*`, `styles.css`, `content.css`, `docs.css`, `docs.js`), not only the landing page. Images and fonts under `assets/` can keep their cache.

## Open

- Whether the headers rule can be proven before the real deploy. A `wrangler pages dev site` run locally and a `curl -I` on a CSS file may be enough; the epic checks the live header after it deploys.

## Ordering

Nothing waits on it and it waits on nothing.

Involve me in: Nothing

## Decisions

- **Decided without you.** Each CSS and JS link carries a version taken from the file's contents (`landing.css?v=<hash>`). The other way, a no-cache rule in `site/_headers`, does not work: Pages already sends `max-age=0`, and the runcastle.dev zone raises it to 4 hours.

Check first: none.

## Build notes

- `scripts/stamp-site.mjs` writes the versions; `scripts/stamp-site.test.ts` fails when one is stale. Both sit outside `site/` so they are not published.
- The next canvas port keeps the stamps: `scripts/port-landing.mjs` runs the stamp script itself. The only edit to the generated `index.html` is the two `?v=` values.

## Review summary

- Shipped: 2026-12-10
- 3 commits · 17 files

### Review · gates review

- Outcome: handed-back

- **Compare pages still tell editors to bump the ?v= stamps by hand** (defect, low) — fixed: b9fdb495: the comment on all six compare pages now says scripts/stamp-site.mjs writes the versions.
