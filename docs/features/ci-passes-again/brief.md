## Purpose

The human said: "Github CI failed. Fix it".

GitHub CI on main and the v1.9.5 release build both failed on 2026-12-24 on the same single test (515 test files passed, 1 failed). The release build stopped at its Test step, so npm still has 1.9.4.

Runs: 51639761891 (ci, main), 51639777974 (ci, v1.9.5), 51639777867 (release, v1.9.5).

## The cause

`packages/server/test/mcp-tools.test.ts`, "start_review refuses a call with no mode: the lead picks drive or gates (read the diff)", fails at line 425. It expects the older, longer description of the `start_review` tool. Commit 434b709e (2026-12-21, "keep start_review's description short") shortened that description in `packages/server/src/mcp/server.ts` on purpose, for the size ceiling in `read-tool-ceiling.test.ts`, and did not update this test.

Lines 425 and 426 are both stale: line 426 expects "For a project with no screen, driving is running the command or calling the API as its user would", which is gone too. CI only reports the first.

## The fix

Change the test to match the shorter description; leave the description as it is. Keep what the test protects: the description says that a command, an API and a library count as something a user meets, and that they are used as their user would. `epic/parallel-test-drives` has nothing that main lacks, so it will not bring the old wording back.

Run the whole test suite and the typecheck before calling it ready, since a green CI is the result asked for.

## Must not swallow

- Any change to how reviews work or to the tool's description.
- The timing-dependent test in `agent-host.test.ts` ("counts the quiet from the last thing the lead did"). It passed in these CI runs and is parked in the draft `two-tests-fail-on-every-branch`.
- Pushing, or moving or creating a release tag. That is the human's step after the merge.

## Open

Nothing.

## Ordering

Waits on nothing. The drafts `fix-the-failing-review-tool-wording-test` and `fix-the-stale-start-review-test` describe this same failure and are covered once this merges.

## Review summary

- Shipped: 2026-12-24
- 2 commits · 2 files

### Review · gates review

- Outcome: handed-back

- No findings
