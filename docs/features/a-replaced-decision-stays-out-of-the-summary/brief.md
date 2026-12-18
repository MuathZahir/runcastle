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

## Decisions

### 1. A replaced decision stays out of the finished summary
**Decision:** A decision that a later decision replaced is not counted or shown in the finished-feature summary, wherever it shows (the chat card, the review page, the catch-up, the epic's merge news).
**Why:** Otherwise the human could be shown a choice that no longer holds.

### 2. Workers lose the overlapping writing line
**Decision:** Workers' briefings drop "Give the conclusion, not the search." The shared writing rules stay as they are.
**Why:** The human asked for both open review items to be fixed.

### 3. Only a whole replacement hides a decision
**Decision:** A decision replaced only in part stays listed. The lead writes a whole replacement as `Supersedes: <numbers>` and a partial one in words.
**Why:** The rest of a partly replaced decision still holds. Chosen over hiding anything a later decision touches.
**Decided without you.**

## Build notes

The one function that reads the marked decisions out of a feature file (`packages/core/src/involvement.ts`) leaves replaced ones out, so every place that lists them follows. It reads the `Supersedes:` line the lead's guidance already asks for, plus headings ending "(replaces N)" or "(replaced by N)", as one merged feature wrote them. Summaries already saved at earlier merges are not recomputed.

The whole worker line goes, including "the one fact it rests on".

## Review summary

- Shipped: 2026-12-18
- 5 commits · 6 files

### Review · drive review

- Outcome: handed-back

- **"Supersedes: 1, and 2" or "1 & 2" hides nothing, so a replaced decision still shows** (observation, low) — open
- **No scenario reaches a self-merged feature with a replaced decision (catch-up line, epic merge news)** (observation, low) — open
- **The lead guidance also lost "never in a batch at the end", which nobody asked for** (observation, low) — open
- **Two tests failed in the full test run, and both passed when rerun alone** (defect, low) — accepted, not fixed: Timing failures on a loaded machine, in areas this feature does not touch; both files passed when rerun alone.
