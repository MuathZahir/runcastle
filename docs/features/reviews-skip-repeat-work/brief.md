## Purpose

The Efficiency Audit epic (2026-12-04) measured reviews at ~7% of all spend (256 reviews in 30 days, ~0.87B tokens). Repeat reviews are already mostly fixed (reviews per feature fell from 2.2 to 1.2 after 2026-11-21). What's left is repeat work inside a review, plus scenario upkeep. This feature trims it.

## Decided with the human

The human agreed ("Alright, do it") to these four trims:

1. **Drive reviews read only the code a requirement points to.** About a third of a drive review's effort is reading the diff with `git diff` / `sed` / `grep`, although the drive itself is the check and the lead already read the diff. The drive assignment (`packages/skills/review/review-drive.md`, `review.md`) should steer it to read code only where a requirement or a defect needs it, not the whole diff up front. Coding-standards and brief-vs-code checks belong in code-only ("gates") reviews.
2. **Code-only reviews use one checker on small changes.** `review-gates.md` always runs two sub-agents (Standards and Spec) and then re-verifies their output. On a small diff, one pass by the reviewer itself covering both is enough. You pick a sensible "small" threshold.
3. **Fix the contradictory picture rule** in `review-drive.md`: it says "never take a screenshot to look at it" and also "open every picture before your verdict". Pictures are the human's evidence; make the rule say one thing.
4. **Scenarios share one setup helper.** 17 of the repo's 21 scenario files copy the same ~15 lines of database setup; only 4 use the shared `_fixtures/drive-seed.ts`. Move them onto the shared helper so a setup change touches one place.

## Must not swallow

- Don't change when a review runs, how the lead picks drive vs gates, or the "second review only after a large fix set" rule.
- Screenshots and walkthrough videos stay as they are (cleanup after 30 days already exists).
- Don't delete scenarios. Three were never run by any review (`chat/long-chat`, `epic-ahead-of-main`, `feature-held-by-the-usage-limit`); just mention them in the review summary.
- Skills have size budgets (see recent commit "keep both skills within their size budget"); keep the review assignments within theirs.

## Understood

- Measured split of a drive review's effort: driving ~53%, reading code and checks ~32%, reporting ~7%.
- 20 of 102 gates reviews found nothing; `reviewed_commit` is set on only 45 of 256 reviews, so diff size per review is not well recorded.

## Open

- Nothing for the human.

## Ordering

Nothing before it. Sibling "Leads may hand code reading to a helper" edits the lead's skill (`packages/skills/packs/runcastle/skills/feature/`), not the review assignments; no overlap expected.

Involve me in: Result only
