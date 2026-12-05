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

## Decisions

Check first: 6, 7

### 1. Drive reviews read only the code a requirement points to
**Decision:** The drive assignment steers the reviewer to read code only where a requirement or a defect needs it, not the whole diff up front. Coding-standards and brief-vs-code checks belong in code-only ("gates") reviews.
**Why:** About a third of a drive review's effort went on reading the diff the lead already read; the drive itself is the check.

### 2. Code-only reviews use one checker on small changes
**Decision:** On a small diff, the gates reviewer covers Standards and Spec itself in one pass, with no sub-agents and no re-verify step.
**Why:** Two sub-agents plus a re-check is repeat work on a diff one reader can hold.

### 3. The picture rule says one thing
**Decision:** `review-drive.md` gets one consistent picture rule.
**Why:** It told the reviewer both never to look at screenshots and to open every picture.

### 4. Scenarios share one setup helper
**Decision:** Every scenario uses the shared `_fixtures/drive-seed.ts` for database setup, so a setup change touches one place.
**Why:** 17 of 21 scenario files copied the same setup lines.

### 5. "Small" means under 300 changed lines
**Decision:** A gates review counts as small when `git diff --shortstat` against the base shows under 300 lines added plus removed, outside the feature's own docs folder. Larger diffs keep the two sub-agents.
**Why:** 300 lines is about what one careful reader checks for both standards and the brief in one go. The human left the threshold to the lead.
**Decided without you.** Alternative: a file count (say 8 files), or a lower line bar such as 150.

### 6. The reviewer checks by text and opens each picture once
**Decision:** The reviewer reads every result off the page's text, never its own screenshot. The pictures it captures are the human's evidence, and before handing back it opens each one once to confirm it shows what its caption says.
**Why:** The text check is cheaper and exact; a blank or wrong picture would mislead the human, so one look per picture stays.
**Decided without you.** Alternative: never open the pictures at all (cheaper, but a blank picture reaches the human unnoticed).

### 7. Code is read in a drive only for a cause or an unreachable requirement
**Decision:** A drive reviewer reads code only to name the cause of a defect it saw, or to check a requirement no screen or command reaches. It still falls back to reading the diff when the drive cannot start.
**Why:** Keeps the one useful kind of code reading (a defect the lead can act on) and drops the up-front read of the whole diff.
**Decided without you.** Alternative: forbid code reading in drive reviews entirely.

## Build notes

The review assignments are prompt text the server fills and sends (`packages/skills/review/`); the edits there are wording only and keep each file at or under its current size. The lead does these.

The scenario move is mechanical and spans 16 files, so one "on its own" worker on the mechanical-work model does it. The proof is behaviour, not reading: run every scenario in a fresh throwaway drive data dir before and after, and the printed `ENTRY_URL` (or the error a fresh dir gives) must match. Helpers several scenarios still copy (finding a registered project by name, for one) move into the shared file too.

Left out, as the brief says: when a review runs, drive-vs-gates choice, the second-review rule, screenshot and video handling. Three scenarios were never run by any review (`chat/long-chat`, `epics/epic-ahead-of-main`, `workers/feature-held-by-the-usage-limit`); they stay, and the ready message names them.

The review of this feature is a gates review: it changes prompt text and test seed scripts, nothing a user drives.

## Review summary

- Shipped: 2026-12-04
- 8 commits · 22 files

### Review · gates review

- Outcome: handed-back

- **Scenario move left copied repo-setup helpers in four files, though the shared file now says there are none** (defect, medium) — fixed: Fixed in "refactor(scenarios): the last copied repo setup moves to the shared helper; one turn helper": the shared file now exports TINY_NOTES, AUTHOR, oneCommitRepo, goesBy/findRegistered, and demoProject takes an extra-files hook. The four files use them; the grep finds no copies. The nine affected scenarios print the same results before and after, in fresh drive folders.
- **The "small diff" size check skips every feature's docs folder, not only this feature's** (defect, low) — fixed: Fixed in "fix(skills): review assignments back within their size…": the size command now leaves out only docs/features/<slug>.
- **Both edited review assignments grew, against the build note "at or under its current size"** (defect, low) — fixed: Same fix commit: review-drive.md 3766 → 3760 bytes, review-gates.md 3164 → 3163; the unopened-picture sentence is restored as well.
- **Unrequested wording cuts dropped "never call a requirement verified on a picture you have not opened"** (observation, low) — open
- **New thread helpers duplicate each other, and two scenarios still write the quietTurn events by hand** (observation, low) — open
- **Gates commands assume the base is on origin; this feature's epic base exists only locally** (observation, low) — open
