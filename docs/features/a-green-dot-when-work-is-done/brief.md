## Purpose

From the human's notes. Today a finished feature and a feature with a question look the same in the sidebar: both "need you". They are different asks. One wants a decision; the other wants a test drive and a merge. A green dot says "done" at a glance.

## Must not swallow

- A new thing agents must say or remember. The human offered that as one of three ways to trigger it; the epic advised against it and they agreed to the plan that derives green from facts runcastle already records. If you find the facts are not enough, ask the human before adding an agent-facing option.
- A rework of the dot colours beyond adding this one state, or of what makes a chat "need you".
- The rule that a dot goes once the human has seen it (`dots-go-when-you-ve-seen-them`): decide how green fits that rule; do not replace it.

## Decided with the human

- **What, in their words:** "I think it would make sense to make the dots green when a feature/epic is done (maybe when there's a review package or the agent asks to complete the epic. Or maybe it's just an option in the original "wait for user" functionality where the agent can say that it's done)".
- **How, as the epic proposed and they accepted ("Yes just route as you proposed"):** "Green would come from facts runcastle already has, not a new thing agents must say." A feature is done when its lead has declared it ready; an epic when its agent has offered to complete it.
- **Where:** the status dots in the sidebar, in `apps/web`, and wherever the same dot shows (the project rail, Portfolio Home, the phone).
- **Who sees it:** everyone, all the time; it changes what the dots mean.
- **Level:** Designs and result: "so you see the dot states before it is built". Show every dot state side by side, in both themes, before building.

A screenshot of the problem is at .runcastle-attachments/pnote_tIgYWoxQHqIm.png in your workspace — Read it before starting.

## Understood

The epic's reading on 2026-12-07; check it on your branch.

- A feature's "ready" is a recorded fact: a `ready_declarations` row and a wait whose reason starts "Ready to test" (`isReadyToTestWhy` in `packages/core/src/feature-need.ts`). The epic's offer to complete is the Complete card raised by the `offer_close_epic` tool; find how that is recorded.
- Dots are drawn in `apps/web/src/components/SidebarParts.tsx` from each chat's "need". Read `apps/web/STYLE.md` and use a theme token for the green.
- In the screenshot, running features show a teal dot, which is close to green. The human must be able to tell "working" from "done" at a glance, including on a small phone screen and for someone who does not see colour well. That is the main design question.
- An epic's dot rolls up its features' dots. Decide what an epic shows when one feature is done and another has a question, and show that case in the design.

## Open

- Whether green stays until the work is merged, or goes once seen like other dots. Ask the human with the design.

## Ordering

Starts now, cut from main. Nothing waits on it. "One queue for every waiting question" is in progress on another branch and adds a line at the top of the sidebar; it does not change the dots.

Involve me in: Designs and result
