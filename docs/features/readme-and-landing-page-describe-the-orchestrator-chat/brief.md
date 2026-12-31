## Purpose

"One lasting orchestrator chat" changed how new work starts, and the public pages still tell the old story. ADR-0027 and `docs/features/one-lasting-orchestrator-chat/brief.md` say how it works now.

## Decided with the human

The orchestrator listed this as left over and offered it as one feature; the human said "Do them" (2026-12-31).

- **What:** correct the sentences that no longer match.
- **Where:** `README.md` (around lines 91 and 176-180) and the landing page, `site/index.html` (around line 581, the notes section). Check the rest of those two files for the same claim.
- **Who:** people reading the README or the site.

What is true now: each project has one lasting orchestrator chat, opened from the box at the top of the sidebar. It answers questions, makes a code change a quick feature, opens an epic for big work, sends work to an open epic, and sorts notes. There is no routing card.

## Understood

- The landing page's rule from the human: one short sentence plus a visual per section. Do not make it longer.
- Some of these lines may still be true as written; leave those alone.

## Must not swallow

- Deploying the site. That is the human's call; the result says it still has to be deployed.
- The README's wider rewrite and the compare and docs pages: two parked drafts cover them (`the-readme-describes-today-s-runcastle`, `site-stale-claims-on-the-compare-and-docs-pages`).
- Pictures, the film, and the notes demo clip.

## Ordering

Waits on nothing. "Two small orchestrator chat fixes" runs beside it and touches different files.

Involve me in: Result only

## Decisions

### 1. Correct the sentences that no longer match
**Decision:** The README and the landing page describe the one lasting orchestrator chat. Sentences that are still true stay as they are.
**Why:** The human's "Do them", in this brief.

### 2. The landing page's orchestrator section changes too
**Decision:** Its headline ends "It starts the work." instead of "It cuts the work.", and its sentence says the orchestrator answers, starts small changes, and gives big work its own chat to cut into features.
**Why:** The orchestrator no longer cuts work into features; an epic's own chat does. Chosen over correcting only the notes section the brief names. The sentence is no longer than before and avoids the word "epic", which the page never explains.
**Decided without you.**

## Build notes

- **Approach:** text only, by the lead alone: README first-run steps 3 and 4, and two sections of `site/index.html`. The README's notes line ("the orchestrator sorts your notes into features") is still true and stays.
- **The landing page is generated** from the Claude Design canvas by `scripts/port-landing.mjs`, and the canvas is not in the repo. These three text edits were made by hand in `site/index.html`; the canvas needs the same ones before the next port, or the port brings the old words back.
- **Left out:** the pictures. The orchestrator section's scene still shows each request being cut into features. The site is not deployed.

## Review summary

- Shipped: 2026-12-31
- 2 commits · 3 files

### Review · gates review

- Outcome: dropped

- **Landing page wording changed with no drive review, so nobody has looked at it rendered** (defect, low) — fixed: The lead looked at both changed sections of 46c2b0ac rendered at 1440 and 390 px wide: the text fits, nothing overflows, and it takes no more lines than before.
- **The animation under the new sentence still shows the orchestrator cutting every request into features** (observation, medium) — open
- **The next landing page port will bring the old words back unless the design canvas gets the same edits** (observation, low) — open
- **The app's "Start the project" card says "The first epic reads the repo", but the README now says the orchestrator does** (observation, low) — open
- **The README still says notes are sorted "into features" while the site now says "into work"** (observation, low) — open
