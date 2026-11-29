## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word, from the draft `landing-page-replace-the-sandbox-section`, which belongs to no epic. Its brief, unchanged:

Parked from "Sandboxes are removed" (its decision 8). That feature removes the landing page's "Every ticket runs in its own sandbox" section and its animation, because runcastle no longer runs workers in containers, and leaves nothing in its place. Whether the gap gets a new section (for example, workers building straight in the feature's folder) and what it shows is landing-page taste work the human steers, so it waits for them.

## What the epic knows about the human's taste here

- The landing page is minimal and visual: one short sentence and a visual per section. Paragraphs have been rejected as text-heavy.
- Runcastle changed a lot since that section was cut. Things the page may not show yet, as candidates and nothing more: the "Involve me in" level, test drives with prepared scenarios, an epic with its own branch that the human merges to main. Read the page as it is, then ask the human what the gap should say before designing; show designs, not descriptions.
- Check the rest of the page for claims that are no longer true (tickets, sandboxes, Docker, autopilot, plans waiting for a yes) and list them for the human. Fix only what they agree to.

## Must not swallow

Other landing-page changes beyond that list, or deploying the site.

Involve me in: Everything

## Decisions

### 1. The new section shows the "Involve me in" level
**Decision:** The gap left by "Every ticket runs in its own sandbox", second on the page after "Talk to one orchestrator. It cuts the work.", gets a section about the "Involve me in" level: how many times a feature stops for you, from Everything down to Nothing, where it merges itself. The human asked that it "looks beautiful with matching animations that abstract the idea in a way that makes sense".
**Why:** It is the newest real change (it replaced autopilot and plans waiting for a yes), it answers how much a visitor has to babysit runcastle, and it sits right before the design, review and test-drive sections, the stops it controls. Chosen over the lead and its workers (close to the hero, and inside detail) and the epic's own branch (grouping, not capability).

### 2. The picture is three features at once, each at its own level
**Decision:** The first picture (one feature on one lane, with a level slider) was dropped. The section now shows three features being built side by side, each with its own level: "Billing page" on Everything, "Refund flow" on Result only, "Audit log" on Nothing. A feature that needs the human stops and sends a call to one "Needs you" tray in front, where it shows as a card: a question, a design to approve, a result to merge. The Nothing feature never calls and merges by itself, and the tray reads "Nothing needs you" when it is empty. Headline: "Get called only when you want to be."
**Why:** The human's words on the first picture: "I don't think this illustrates it nicely. I feel like what would describe the real value of this feature would be showing multiple features at the same time each with different levels. This way the user would see that he's only called when needed. Maybe it would show the designs, questions, etc.. too in the illustration somehow."

### 3. The three-feature design is approved
**Decision:** The human approved the design "Landing page: "Involve me in" section" in the Design tab on 2026-11-29, as shown, with no tweaks.

### 4. The two "round" lines are fixed
**Decision:** The review section's sentence now starts "Every feature comes back with a review package" (was "Every round…"), and the phone's status reads "Working" (was "Working · Round 1"). No other stale claims were found on the page.
**Why:** Rounds went away with the old build engine. The human's answer to fixing both with that wording: "Yes fix them".

## Build notes

- The section is hand-edited into the generated files `site/index.html`, `site/landing.css` and `site/landing.js` (section `lvl`). The Claude Design canvas "Runcastle Landing Refresh" does not have it, so the canvas now drifts from the site; standalone Claude Design closes on 2026-12-14.
- The scene runs on the page's shared 100 ms clock: the method `lvl(u)` in `landing.js` maps the seconds of a 13 s loop to class names, and the CSS does the motion. The still frame for reduced motion is at 5.6 s.
- `.runcastle/site-design-server.ts` serves `site/` for the Design tab; `?section=lvl` scrolls to the section.

## Review summary

- Shipped: 2026-11-29
- 9 commits · 6 files

### Review · drive review

- Outcome: dropped

- **Branch switches the whole project's Design-tab command to the landing-page server; merged, every later feature's Design view shows the site** (defect, high) — fixed: 50cfeaa6 puts .runcastle/design.json back to main's version (the app's dev server).
- **Phone section's screen-reader description still ends "Working, Round 1" after the visible status was fixed to "Working"** (defect, low) — fixed: 50cfeaa6: the phone scene's screen-reader description now ends "the feature starts working again."
- **Other site pages (compare, docs) still describe tickets, rounds and a single yes** (observation, low) — open
