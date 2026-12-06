## Purpose

The human is about to market runcastle in public. People searching for an alternative to the tool they use, and anyone who clicks a link to `runcastle.dev`, land on the site's comparison posts or see its link preview. Those posts are signed "runcastle team", say nothing of the newer selling points, and there is no comparison against Cursor, which many people will search for.

Read `site/README.md` first: it holds the house rules for the site.

## Must not swallow

- **The generated landing page.** Per `site/README.md`, never hand-edit the body of `site/index.html`, `site/landing.css` or `site/landing.js`: they come from a design canvas through `scripts/port-landing.mjs`. Only the block of `site/index.html` between `<!-- page head -->` and `<!-- end page head -->` is hand-written, and that block is all you may change there.
- Pictures. "The README sells today's runcastle" is capturing pictures now and owns `site/assets/screens/` and `site/assets/posts/`. Use the pictures that exist; capture, replace or rename none. If the Cursor page needs a picture that does not exist, say so in your last message instead.
- `README.md`.
- Claims about competitors on the four existing posts. Change only runcastle's side.
- Discord: no link, no mention. None exists yet.
- A Paradev or Superset page. The human chose "Cursor only".
- Deploying the site. That needs a Cloudflare login and stays with the human.
- `.runcastle/design.json` must stay as on main.

## Decided with the human

- **Who sees it:** developers searching for alternatives to the tool they use, and anyone clicking a link to `runcastle.dev`.
- **Where it lives:** `site/compare/**`, the footers under `site/docs/**`, `site/sitemap.xml`, and the hand-written head block of `site/index.html`.
- **Author:** "My name and X link; no Discord for now". Replace the "runcastle team" byline on the four posts with Muath Zahir, linked to `https://x.com/ZaherMuath`, and add an X link (`@ZaherMuath`) to the footer of the compare and docs pages.
- **The four existing posts** (`conductor/`, `t3-code/`, `kiro/`, `claude-code-or-codex/`) and `site/compare/index.html` each mention today's selling points: answering questions while the agent keeps working, scenarios that put a test drive in a named state with one click, design mode, the "Involve me in" level, and "300+ features of runcastle were built with runcastle" (linking to `docs/features/` on GitHub; write "300+", not an exact count).
- **One new post:** `site/compare/cursor/index.html`, Cursor's background agents against runcastle, in the exact style and house rules of the existing posts. Add it to `site/compare/index.html` and `site/sitemap.xml`.
- **The landing page's head block:** a sharper `<title>`, `<meta name="description">` and OpenGraph and Twitter tags that lead with "Stop babysitting your coding agents" and name: answering questions while the agent works, designing in your own app, review with a video walkthrough, and one-click test-drive scenarios, for Claude Code and Codex.
- **One stop, although the level is Result only:** the human said the Cursor claims are researched on the web and shown to them before the page is written. Research what Cursor's background agents do today, from Cursor's own pages, then show the human the list of claims you would make about Cursor and wait for their yes. A comparison that gets a competitor wrong hurts more than no page.

## Understood

- The text of all these pages was made true of today's runcastle on 2026-11-29 by "The site's docs and compare pages describe today's runcastle". Read its brief in `docs/features/the-site-s-docs-and-compare-pages-describe-today-s-runcastle/`: it lists what each page says now, and which comparison rows argue less than they did. Keep its voice, length and layout; the posts are two-minute reads.
- Check each selling point against the app on your branch before writing it. An agent wrote the list from memory.
- The human rejects text-heavy pages. Add a selling point where it strengthens a comparison, in a sentence or a table row, not as a new section on every post.
- The brief the human brought claimed that Meta acquired Conductor and that its users are looking for a new home. Nobody has verified that. Do not write it, or anything like it, unless you confirm it from a primary source and the human agrees.

## Open

- Whether the byline shows a date change ("updated") when a post is refreshed.

## Ordering

Waits on nothing. Nothing waits on it.

Involve me in: Result only
