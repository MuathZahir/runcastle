## Why

The human wants runcastle right before publishing it. The review of "Landing page: a section in place of the sandbox one" (shipped 2026-11-29) left one finding open: other pages of the website still describe tickets, rounds and a single yes. On main at that merge, the word "round" appears 83 times across 7 files under `site/docs`, `site/compare` and `site/index.html`, and "ticket" 12 times in 3. Some of those may be fine (a "review round" still exists); many describe a product that is gone. A new user who reads the docs and then opens the app must find what the docs described.

## What it is

Go through every page under `site/docs/` (index, features, orchestrator, vps) and `site/compare/` (index, claude-code-or-codex, conductor, kiro, t3-code) and make each statement about runcastle true of today's product. The source of truth is CONTEXT.md (the locked decisions, mainly 6, 9, 16, 18) and ADR-0023, ADR-0024 and ADR-0025: no tickets, no rounds or laps, no gates, no plan approval, no sandboxes or Docker; a feature has a lead and workers; an "Involve me in" level (Everything, Designs and result, Result only, Nothing) decides how much the human is asked; one review sized to the change; an epic has its own branch that only the human merges to main.

Rules:
- Fix facts, keep the voice, length and layout of each page. Where a paragraph only makes sense for the old product, cut it or replace it with the shortest true one.
- A claim about a competitor (the compare pages) is not yours to change unless it is about runcastle's side of the comparison. If a comparison row no longer holds because runcastle changed, list it for the human in the review package instead of rewording the pitch yourself.
- Any picture on these pages that shows a screen that no longer exists: list it for the human; do not recapture unasked. "One consistent look across the app" (shipped 2026-11-29) also changed the app's look, so say which pictures show the old look.
- Do not touch `.runcastle/design.json`: the landing page feature's review caught that file being switched to the site's server, which would break every other feature's Design view.

Prove it: in the review package, a list per page of what was untrue and what it says now, and a final grep for the retired words with each remaining hit explained.

## Must not swallow

- `site/index.html`, beyond a retired word the landing page feature missed. Its sections are settled with the human.
- The README (a separate question the human has not answered yet).
- New pages, new sections, or a redesign.

Involve me in: Result only
