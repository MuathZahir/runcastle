## Purpose

Two low items the reviews of this epic's two features left open. The human asked for both to be fixed: asked "Should I park one small cleanup feature for the two low items the reviews left open?", they answered "Start it now."

## Decided with the human

- **A replaced decision stays out of the finished summary.** Today a decision that a later decision replaced is still counted, so the human could be shown a choice that no longer holds. The review's words: "A replaced decision is still counted in the summary (this feature's own decision 11 would show)". Where: the finished-feature summary wherever it shows (the chat card, the review page, the catch-up, the epic's merge news). Who: the human reading a finished feature.
- **Workers lose the overlapping writing line.** The review of "Agents write shorter" noted: "Workers still carry the 'conclusion' bullet the build notes say was removed". Who: workers' briefings only.

## Understood

- In `docs/features/a-finished-feature-tells-you-what-matters-in-one-summary/brief.md` the replaced decision is headed `### 11. A catch-up line shows what you got (replaced by 13)` and the newer one `### 13. … (replaces 11)`. That heading text is the only mark of replacement today.
- The function that reads decisions out of a brief file is in `packages/core/src/involvement.ts`.
- The worker line is "Give the conclusion, not the search." in the section only workers get (`talkingToTheHumanSection()` in `packages/server/src/launcher/artifacts.ts`). The shared rules (`writingSection()` in the same file) already say "Start with the answer or the result".

## Open

- How a lead marks a decision as replaced so the reader can tell reliably. Prefer one short rule in the lead's guidance plus reading the mark; no new machinery.
- Whether the worker line goes entirely or keeps its second half ("the one fact it rests on"), if the shared rules do not cover that.

## Must not swallow

- Any change to the shared writing rules' wording; the human approved that text.
- Any change to the summary's shape or look.

## Ordering

Nothing must merge before it; both features it follows are merged into this epic's branch.

Involve me in: Result only
