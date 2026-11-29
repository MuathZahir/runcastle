## Purpose

After the epic "Pre-Launch Polish" reshaped the sidebar (epics only, a "Quick features" group for features with no epic, an "All features" link), the human finds it cluttered again and finds the "What are we building?" button's animation annoying.

A screenshot of the problem is at .runcastle-attachments/pnote_-73CyGsRMbuW.png in your workspace — Read it before starting.

## The human's words (notes, 2026-11-28)

- "The animation of the \"What are we building?\" button in the sidebar is kind of annoying. I'm thinking of just removing it and simplifying this. Even the hover animation where it starts typing a feature."
- "Also, I feel like we're going back to a pretty cluttered sidebar... I want to simplify it a little"

## Decided with the human (2026-11-28)

- The "What are we building?" button becomes plain: no idle animation and no typing effect on hover.
- The epic's proposals for the clutter, to settle with the human in design, not decided:
  - Fold "All epics" and "All features" into one line at the bottom instead of two "see all" links.
  - The "Quick features" group shows only features in progress or waiting on the human; finished ones are left to "All features".
  - The epic proposed making the epic cards plain rows (they have a border, a grid pattern, a coloured icon and bold text). The human does NOT agree: "I don't agree with making the epic cards plain rows but we can decide on that in the feature and iterate". Start from keeping the cards and ask what would make them calmer, if anything.
- The human was unsure earlier whether one-off feature rows belong in the sidebar at all; they have now seen them. Ask.
- Also in this feature: an agent held by a usage limit shows as "idle". The human asked "Why do the new features show as idle to me even though you started them. Is this a bug?" The session row has the hold and its wake time (`limitWakeAt`); the status should say it waits for the usage limit and when it resumes, wherever a feature's or worker's status is shown.

## Decisions

Settled with the human on the design page "The calmer sidebar" (`apps/web/preview/calmer-sidebar.html`), approved 2026-11-29 after five tries.

1. The "What are we building?" box is plain: no moving caret, no typing on hover, no "It finds its own home" line. It steps out of the sidebar while the New screen is open.
2. The group headings are the doors. "Epics" opens All epics and "Quick features" opens All features, each with a small arrow that always shows. The "All N epics" row and the "All features" row are gone. "Quick features" shows as a heading even with no quick feature, so All features is always reachable.
3. No icon sits on a squarish tile. The human: "I despise the icons with a squarish background. This is a big indicator of \"AI slop\". I don't want it throughout the app". In the sidebar the epic's icon is bare, in the epic's colour. The rest of the app is parked as its own feature.
4. The epic's head stays as it was (wash, grid, bold name). The human: "I think the epic head itself might be fine."
5. A feature row must not look like an epic head. It has no icon: a small dot before the title says its state (needs you, failed, working spinner, parked hollow, nothing when idle). Its text is smaller and it has no tint. The dot does not tell a question from a ready-to-test; the hover does.
6. An epic's foot is marks and bare counts, with no words and no line above it.
7. Quick features lists every feature in motion, as today; nothing is hidden.

8. A chat, feature or worker the usage limit holds says "Waiting for the usage limit · resumes HH:MM" wherever its status shows, never "idle". A need for the human, a failure, a stall and a turn that really runs outrank it. The hold's wake time is on the wire as `limitUntil`, and setting or clearing a hold emits an event. In the sidebar a held row wears a small still pause mark (`UsageLimitMark`); a queued worker keeps its clock. The held look waits for the human's yes (shown 2026-11-29).
9. The scenario "Feature held by the usage limit" (`.runcastle/scenarios/workers/feature-held-by-the-usage-limit.ts`) seeds a held lead and worker, so the state can be seen in a test drive.

## Must not swallow

- The message box and the subagent strip ("A better message box").
- The home screen's dot field ("The home dots move on their own").
- The epic's page top bar and its merge actions (shipped in "An epic has its own branch").

## Understood

- The sidebar was last shaped by `epics-hold-their-own-work`, `new-work-finds-its-own-home`, `close-and-delete-epics` and `an-epic-has-its-own-branch` (the "N not on main" mark); read their decisions before changing what they placed.
- Read `apps/web/STYLE.md` before styling.

Involve me in: Everything

## Review summary

- Shipped: 2026-11-29
- 7 commits · 48 files

### Review · drive review

- Outcome: dropped

- **No scenario reaches "held by the usage limit"** (observation, low) — open
- **Epic foot's bare count sits beside the highest mark only, so "⚠ 2" reads as two broken** (observation, low) — open
