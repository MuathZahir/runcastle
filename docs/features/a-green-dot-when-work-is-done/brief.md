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

## Decisions

Check first: 2, 3, 4

### 1. What counts as done
**Decision:** A feature is done when its lead has declared it ready to test. An epic is done when its agent has offered to complete it (the Complete card). Green comes from these facts runcastle already records; agents say nothing new.
**Why:** The human's words and the route they accepted ("Yes just route as you proposed").

### 2. The done mark is a green dot with a check in it
**Decision:** Done shows as a slightly larger green disc with a small check cut into it, in the theme's success green. A question keeps today's small plain dot in the epic's colour. Working keeps its grey spinner.
**Why:** Some epics are green or teal, so their question dots are already green-ish; hue alone would not tell "done" from "asks you", nor help someone who does not see colour well. The check makes the difference a shape, which also reads on a phone. Chosen over a plain green dot the same size as the others.
**Decided without you.**

### 3. Green dims once seen, like every other dot
**Decision:** Once you open a done feature or epic, its mark turns the same quiet grey as a seen question, but keeps its check, so it still reads "done, seen" until it merges. The rail, the epic's count and the tab count drop it as they drop a seen question.
**Why:** Keeps the rule "a dot goes once you've seen it" whole instead of carving out an exception. Main alternative: green stays until the feature merges or the epic completes, so a finished-but-unmerged feature keeps shouting.
**Decided without you.**

### 4. An epic shows green only when everything waiting in it is done
**Decision:** The epic's own mark is green when its agent offered to complete it. Its count badge turns green when every unseen thing it counts is ready to test; if even one feature (or the epic's own chat) asks a question, the badge keeps the epic's colour, since a question is the more urgent ask.
**Why:** "Come and look" must never hide "I have a question". Alternative: two badges, one per kind, which crowds the head.
**Decided without you.**

### 5. The same rule everywhere the dot shows
**Decision:** The project rail, Portfolio Home and the phone use the same check mark: green when everything waiting on you in that project is done, amber (today's "needs you") when anything asks a question. The browser tab's count is unchanged.
**Why:** The brief names these places; one rule keeps them consistent.
**Decided without you.**

### 6. An epic's offer to complete lights only its own mark
**Decision:** The Complete offer shows the green check on the epic's head, but it does not light the project in the rail or count in the tab, because today it is not a "needs you" wait.
**Why:** The brief rules out changing what makes a chat need you. Alternative: make the offer a real wait, so it pings like a ready feature.
**Decided without you.**
