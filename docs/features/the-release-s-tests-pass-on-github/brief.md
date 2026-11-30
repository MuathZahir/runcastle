## Why

On 2026-11-30 the human pushed main and the tag v1.7.6 to publish. All three GitHub Actions runs failed (ci on main 46357243252, ci on the tag 46357253789, release 46357254005). The release workflow stops at its Test step, so nothing was published. The same 4 tests in 2 files fail in each run; 470 files pass. Read the logs with `gh run view <id> --log-failed`.

## The failures

**1. `apps/web/test/usage-limit-status.test.ts`, three tests** ("a held feature … wears the still mark in the sidebar row", "a held worker … wears the still mark under its feature", "a held chat … draws its sidebar row"). The file fixes the resume time at `new Date(2026, 10, 29, 14, 5)`. The tests that pass `now` in are fine; these three render components that read the real clock, so from 2026-11-29 14:05 on the time is in the past and the row no longer says "resumes …". CI got `title="Demo — Waiting for the usage limit · 20787d ago"` and, for the chat row, the short words with no "resumes". The test passed only on the day it was written.

Two things to settle:
- Make the tests independent of the day they run (a fake clock, or a resume time derived from the real one).
- "20787d ago" is not something the app should ever show. Find out what a held row really shows once its resume time has passed (the short moment before the wake fires, or a wake that failed) and whether "20787d ago" can reach a real user or only comes from the test's fixture. If it can reach a user, fix the words; say in the build notes which it was.

Then look for the same trap elsewhere: other tests that hard-code a date near today and render something that reads the real clock. Fix those you find; a search for `new Date(2026` in the test folders is a start.

**2. `packages/server/test/review-worker.test.ts`, one test** ("a gates review › runs on the host in the feature's folder, reports findings through the main MCP server, and hands back its package"). At line 333 the helper `commitOn` (`packages/server/test/support/fake-workers.ts:186`) runs `git checkout -q -B feature/work feature/work` in the test's repo and git refuses: `'feature/work' is already used by worktree at '/tmp/runcastle-test-…/.runcastle/worktrees/proj_…/work'`. It failed the same way in both ci runs, so it is not chance. Find out why it passes locally and fails on GitHub (git version, Bun 1.3.14 there, test order, an environment variable set on the human's machine) before fixing, and say which in the build notes. Decide whether the test or the code is wrong; "Fix the tests failing on main" (shipped 2026-11-29) found that two of three such failures were the code's fault.

## Done means

- The full suite passes locally with the system clock's date not mattering, and you have a reason, not a hope, that it passes on GitHub: reproduce each failure locally first (for the first, run with a later date; for the second, match what differs on the runner), then show it gone.
- You cannot push; the human pushes. Say plainly in the review package what you could not check from here.

## Understood

- The tag v1.7.6 is lower than the existing v1.8.0. That is the human's to settle with the orchestrator, not this feature's.
- In a runcastle session, unset the inherited RUNCASTLE_* asset variables (RUNCASTLE_MIGRATIONS_DIR, RUNCASTLE_WEB_DIST, RUNCASTLE_SKILLS_DIR, RUNCASTLE_HOOK_CLIENT) before running tests, or hundreds fail for no real reason.

## Must not swallow

- The release workflow itself, the version or the tag.
- Timing tests that fail only when the machine is loaded, unless one of them is among these four.

Involve me in: Nothing
