## Purpose

A finished feature's card says "5 defects, 3 observations" in the warning colour even when the lead has fixed all of them. The human reads it as work left over when there is none. Take those counts and lists off the review, and let the chat and the summary say what matters.

## Decided with the human

Their words (2026-12-24), with a screenshot of a Finished card reading "Review · 5 defects, 3 observations" under a chat message saying the five bugs were fixed:

> One annoying thing I found in runcastle is that reviews show defects and observations even after they were fixed. I'm thinking of just removing these completely. Everything can be mentioned in chat and in the summary review text

- **What:** the defects and observations are removed from what a review shows, not relabelled as fixed.
- **Where:** the review shown in a feature's chat and the page its Open button leads to.
- **Who:** every runcastle user.

## Understood (the orchestrator's reading of the code, not the human's yes)

- The cause: a package's findings carry no status. `PackageFinding` in `packages/core/src/review-package.ts` leaves it out, and `packages/server/src/services/review-package.ts` sends every finding of the pass, so a fixed one looks the same as an open one.
- They are drawn by `FindingsMark` in `apps/web/src/components/review/ReviewPackageCard.tsx` (the line in the screenshot, also used on the page), and by the "Findings" entry and its body in `ReviewPackagePage.tsx`, with helpers in `apps/web/src/lib/feature-ui/review-package.ts`.
- The review's own first line also carries the counts, because `packages/skills/review/review.md` tells the reviewer to end it with e.g. "2 defects, 1 observation". That line is shown as the verdict on a review with no summary above it, so removing the mark alone would leave the counts there.
- The stored findings do real work behind the screen. The reviewer reports each one to the lead with `report_finding`, the lead closes it with `resolve_finding`, and at the Nothing level `mergeOnReady` in `packages/server/src/services/features.ts` refuses a self-merge while a defect is open. The orchestrator's pick is to keep all of that and remove only what the human sees.

## Open, to settle with the human

- **A defect the lead did not fix.** With the list gone, nothing on the review would show it. The orchestrator's pick: the lead must name it in the summary's "left undone" part, in plain words, and in its chat message. This is a rule in the lead's skill, not new machinery.
- **A review shown mid-feature, before any fix.** The pick: the same removal, since the lead's message under it says what was found.
- **Other places that mention findings:** the review summary runcastle writes into `brief.md` at merge, which already says fixed or open for each, and the pull request text, which counts only open ones. The pick: leave both as they are.

## Must not swallow

- Removing the stored findings, the tools the agents use for them, or the open-defect check before a self-merge.
- The rest of the review: summary, decisions, left undone, pictures, walkthrough, scenarios and the full account stay.
- The read-only history of features built before workers (`HistoryView.tsx`).

## Ordering

Nothing must merge before it, and nothing waits on it.

## Decisions

### 1. Reviews show no defects or observations
**Decision:** The review card and its page show no defect or observation counts and no findings list, before or after fixes.
**Why:** A fixed finding looked like work left over. The human chose removing them completely over marking them fixed; the chat and the summary say what matters.

## Build notes

The review package the web app reads no longer carries findings, so nothing on screen can list them. The stored findings, `report_finding`, `resolve_finding` and the open-defect check before a self-merge are untouched.

Reviewers no longer put counts in their account's first line. Accounts already saved have theirs left out when the package is built, with the formats taken from real ones.

The lead's instructions and the ready call's own description say to name any real defect left unfixed in the reply and in "left undone". The merge-time review summary and the pull request text are unchanged.

## Review summary

- Shipped: 2026-12-24
- 3 commits · 22 files

### Review · drive review

- Outcome: dropped

- **A few older saved reviews still show a count in their first line** (defect, low) — accepted, not fixed: Only a few old saved reviews with no summary, where the count is part of a sentence; cutting it risks garbling the line, and new reviews no longer write counts. Named in the summary's left undone.
