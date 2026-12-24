## Purpose

The human saw in Cloudflare that Meta's AI crawler (Meta-ExternalAgent) made 238.47k successful requests to the site in about a week (3.1 GB, a flat ~1,430 an hour), with Applebot at 5.8k in bursts. Their words: "I'm pretty sure something is wrong here...". The site has 11 pages in its sitemap.

## What the orchestrator found (2026-12-24, checked live)

- `site/` has no `404.html`. Cloudflare Pages then treats the site as a single-page app and answers every unknown address with the landing page and status 200. `https://runcastle.dev/nope-xyz` and `/docs/docs/docs/` both do this.
- The landing page links five files with relative paths: `assets/favicon.svg`, two fonts under `assets/fonts/`, `landing.css?v=...` and `landing.js?v=...`. On a made-up address those resolve to new made-up addresses, which return the landing page again: `/docs/nope/assets/favicon.svg`, then `/docs/nope/assets/assets/favicon.svg`, and so on. All returned 200 HTML, four levels deep. The set of addresses never ends.
- The landing page is about 11-12 kB compressed; the crawler's average is about 13 kB a request. That fits it fetching the landing page over and over. The actual paths requested were not seen, and neither was the first bad address that let the crawler in.

## What to build

- A `site/404.html`, so Pages answers unknown addresses with status 404. Every link in it starts from the root (`/`). Keep it small and in the site's existing look, with links to the home page and the docs.
- The landing page's own file links start from the root too. `index.html` is generated: change `scripts/port-landing.mjs` and the head it keeps, not only the output, and keep `scripts/stamp-site.mjs` and its test working with the new form.
- A small test that fails if `site/404.html` goes missing or a page in `site/` gains a relative link.
- Update `site/README.md` where it describes these.

Check it with a local Pages server (`wrangler pages dev site`): unknown addresses return 404, all sitemap pages and both install scripts still return 200, and the old addresses in `_redirects` still redirect.

## Must not swallow

- Deploying the site. That is the human's step and a hard stop; the fix does nothing until it is deployed.
- Blocking or rate-limiting crawlers, in `robots.txt` or in Cloudflare. The human has not asked for that.
- The stale claims on the compare and docs pages (a separate draft), or any change to how the landing page looks.

## Open

- The wording of the 404 page. Pick something plain; the human can correct it.

## Decisions

### 1. The 404 page's look and wording
**Decision:** `site/404.html` uses the docs pages' header, footer and type. It says "Page not found", then "There is nothing at this address. Go to the home page or the docs."
**Why:** Plain and small; the human approved it in the Design tab.

## Build notes

Cloudflare Pages serves `404.html` with status 404 for unknown addresses once the file exists. The landing page's file links are root-based in both `site/index.html` and `scripts/port-landing.mjs`. `scripts/site-links.test.ts` guards both. The stylesheets keep relative font addresses: those resolve against the stylesheet, which now always loads from the root.

## Review summary

- Shipped: 2026-12-24
- 4 commits · 6 files

### Review · drive review

- Outcome: dropped

- **No scenario reaches the website's pages** (observation, low) — open
