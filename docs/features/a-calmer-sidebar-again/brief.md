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

## Must not swallow

- The message box and the subagent strip ("A better message box").
- The home screen's dot field ("The home dots move on their own").
- The epic's page top bar and its merge actions (shipped in "An epic has its own branch").

## Understood

- The sidebar was last shaped by `epics-hold-their-own-work`, `new-work-finds-its-own-home`, `close-and-delete-epics` and `an-epic-has-its-own-branch` (the "N not on main" mark); read their decisions before changing what they placed.
- Read `apps/web/STYLE.md` before styling.

Involve me in: Everything
