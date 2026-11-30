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

## Decisions

Check first: 1, 2

### 1. The app's words for a held row stay as they are
**Decision:** No change to what the app shows. Once a held row's resume time has passed, it reads "Waiting for the usage limit" with no "resumes …" (the wake is due, there is no time left to give), and its hover line ends in how long ago the feature last did something. "20787d ago" never reaches a user: it came only from the test fixture, whose last-activity time is 0 (1 January 1970). The server always sends a real time, falling back to when the feature was created.
**Why:** The words already say the honest thing in the short gap before the wake fires; only the test was wrong. Chosen over hiding the "· … ago" tail on a held row, which would change what the human sees for no real case.
**Decided without you.** Alternative: also drop the "ago" tail when a feature has no activity time, as the worker rows already do.

### 2. The review-worker failure is the test's fault, not the code's
**Decision:** Fix the test helper that commits on a branch, not the product. The product never runs the git command that newer git refuses.
**Why:** On GitHub git is 2.56.1; here it is 2.43.0. Since git 2.44, `git checkout -B <branch>` refuses a branch another worktree has checked out; 2.43 let it through. In that test the feature's folder (a worktree) already holds `feature/work`, so the helper's checkout fails on GitHub only. Bun's version, test order and environment variables play no part.
**Decided without you.** Alternative: pin the runner's git to an older version, which hides the problem instead of fixing it.

## Build notes

**Usage-limit test.** The three failing tests render sidebar rows that read the real clock, while the file fixes the resume time at 29 Nov 2026 14:05. The file now freezes the clock at its own "now" (09:30 that day) for every test, faking only `Date`, so it passes on any day. Before the fix the three tests failed here exactly as on GitHub, since this machine's clock is already past the resume time. The fixture also gets a recent last-activity time, so the hover line checked is the one a user sees ("… · resumes 14:05 · 1m ago").

**Commit helper.** The shared fake-workers helper that commits a file on a branch now commits inside whichever folder already has the branch checked out, and only checks the branch out in the repo when none does. Reproduced with git 2.56.1 (the runner's version, taken from the git-core PPA into a temp folder and put first on the PATH): fails before the fix, passes after, on both git versions.

**Other date traps.** None left. Rather than trust a search for hard-coded dates, the whole suite ran with the test process's clock moved 400 days ahead (a throwaway setup file that shifts `Date`, never committed), and the web and core tests again at ten years ahead. Web and core pass both times. Three server tests failed under the shift, and each is the probe's own doing, not a trap: they compare the shifted clock with a real one outside the process (a file's modified time, a child process's clock, a git commit's time). The hard-coded dates elsewhere in the tests either pass `now` in or sit far from today.

**Checked here.** Full suite green at today's date (30 Nov 2026, already past the old resume time) with git 2.56.1 first on the PATH: 5705 passed, 19 skipped. Typecheck green.

**Not checked here.** GitHub itself: the human pushes, so the first green ci run is the real proof. The runner's Bun is 1.3.14 and this machine's is 1.4.4; Bun played no part in either failure, but the suite has not run on 1.3.14 here.

## Review summary

- Shipped: 2026-11-30
- 3 commits · 3 files

### Review · gates review

- Outcome: handed-back

- **The fix is not yet proven on GitHub: no ci run since, and the suite never ran on the runner's Bun 1.3.14** (observation, medium) — open
- **Commit helper's doc says it always leaves main checked out, which is no longer always true; its folder variable is named `at`** (observation, low) — open
- **Build notes never say the three usage-limit tests were seen failing before the fix** (observation, low) — open
