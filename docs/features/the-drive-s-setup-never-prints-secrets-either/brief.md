## Purpose

"Worker folder setup works on Windows and never prints secrets" (merged 2026-11-28, merge commit 6f6f5683) stopped a worker's failed setup from printing the setup command, which can hold API keys. Its review left one finding open, medium: the test drive's own setup still prints its command text on failure. That is the same leak by another road.

## Decided with the human (2026-11-28)

The human agreed, for the worker's setup: a failed setup never prints secrets, on any system. The command's text is left out of the error; the tail of its output is kept, with anything that looks like `KEY=value` or a token masked. This feature applies the same rule to the drive's setup.

- Reuse what that feature built (the masking and the message shape); do not write a second version.
- Check every place the drive's failure text goes: the event, the drive panel, an agent's tool result, the logs.
- While there, look for any other place that prints a project's configured command on failure (dev server start, scenario scripts, checks) and treat it the same. List what you found and changed in the review package.

## Must not swallow

- How the drive starts or what its setup does.
- The Windows shell choice, already shipped.

Involve me in: Result only

## Decisions

Check first: 4, 5

### 1. A failed drive setup never prints secrets
**Decision:** The drive's failure leaves the command's text out and keeps the tail of its output, with anything that looks like `KEY=value` or a token masked. It covers every place the failure goes: the event, the drive panel, an agent's tool result, the logs.
**Why:** The human's call (2026-11-28), the rule already shipped for a worker's setup.

### 2. One masking, one message shape
**Decision:** The drive uses the masking and the failure wording the worker's setup already has; no second version.
**Why:** The human's call (2026-11-28).

### 3. Both drive commands, on every kind of drive
**Decision:** The rule covers the "Before a test drive" and "After a test drive" commands, on a feature's drive, a project drive and the orchestrator's dry run of a drive.
**Why:** They run through the same step and report through the same failure; fixing only setup would leave the stop command leaking the same way.
**Decided without you.**

### 4. A command is named by its setting, never by its text, on success too
**Decision:** Failures say which setting failed ("the "Before a test drive" command exited 4") instead of quoting it, in the drive panel, the toast, the events and tool results. The drive's "running" and "finished" events, the dev server's "started" event and the design server's "started" event also stop carrying the command's text.
**Why:** Those success events land in the same activity feed and event log as the failure, so a key in the command would leak there on every drive. Chosen over leaving success events alone, which the brief's "on failure" would allow.
**Decided without you.**

### 5. Fix drive still sees the drive's commands, masked
**Decision:** The Fix drive agent's brief keeps listing the three drive commands, since repairing them is its job, but masked: any value the command assigns and anything secret-looking becomes `***`. The failure itself is described as everywhere else: setting name, how it ended, masked output.
**Why:** Leaving the commands out would make Fix drive guess what it is fixing. Chosen over leaving them out entirely.
**Decided without you.**

### 6. Other output tails are masked too
**Decision:** The output a failed scenario script leaves, and the output a failed design server leaves, are masked the same way; neither ever printed its command. The database "rebuild it with" hint keeps showing its command, masked, because it is a command you are told to run. The dev server's own terminal pane is untouched: it is the live terminal you watch.
**Why:** The brief asked to treat every other configured command's failure the same; these are the ones the survey found.
**Decided without you.**

### 7. What a failed drive command says
**Decision:** One line, as a worker's setup says it: which setting, whether it could not start, failed with an exit code, or timed out; its masked last output; then "Change it under Settings → This project → Before a test drive" (or "After a test drive"). The drive panel keeps the output on separate lines under "What the command printed", masked.
**Why:** Same shape as the worker's setup; the panel's disclosure reads better as lines than as one joined line.
**Decided without you.**

## Build notes

The masking and failure wording move out of the worker's setup helper into one shared helper that both the worker's setup and the drive use; the worker keeps its exact wording. The drive's hook step masks the output once, where it is produced, and the failure it hands on carries no command, only which hook it was. Every reader (events, drive state, the panel, the toast, `feature_drive`, `review_drive`, `retry_drive`, the dry run, Fix drive) then gets clean text by construction. The scenario runner and the design server mask their tails at the source the same way.

The drive's Windows shell (cmd.exe) stays as shipped; the Git Bash hint in the message is off for the drive.

Tests: the helper's own tests, the drive-hooks and git tests that pin the failure (a failing setup whose command and output both hold a fake key: no key in the event, the failure, the drive info), the Fix drive brief, the dry run report, and the web tests for the panel's wording.

Left out: events already written by past drives still hold command text. The lead builds it alone; it is small and spread across one path. One review at the end.

### Places checked, and what changed

- The drive's two commands ("Before a test drive", "After a test drive"), on a feature drive, a project drive and the dry run: their running, finished and failed events, the failure the drive keeps, the drive panel, the start toast, and the `feature_drive`, `review_drive`, `retry_drive` and dry-run tool results. All name the setting now; the output is masked where it is produced.
- Fix drive: its ask and its brief name the setting; the brief still lists the three drive commands, masked.
- Scenario runner: never printed its command; its output tail and its live output while running are masked now.
- Design server: never printed its command on failure; its output tail and start error are masked, and its "started" event no longer stores the command. The tool still answers the agent with the command the agent itself passed.
- Dev server: its "started" event names the setting instead of quoting the command; a start error is masked. Its terminal pane is unchanged.
- Database reset hint: still shown, masked.
- Verify commands: the server never runs them, so nothing prints there. Worker setup: done by the earlier feature, now on the shared helper with its wording unchanged.
- No log or console line on these paths prints a command.

## Review summary

- Shipped: 2026-11-28
- 5 commits · 25 files

### Review · drive review

- Outcome: dropped

- **Fix drive's brief still shows passwords passed by short flags (-p, -pPASS, curl -u user:pass) in the drive commands it lists** (defect, medium) — fixed: ddab5d7e: the shared masking now catches `mysql -pPASS`, `docker/podman/helm ... login -p PASS`, `sshpass -p PASS` and `-u`/`--user user:pass`, in a command shown to an agent and wherever the command echoes the value back. `mkdir -p` and `docker run -p 8080:80` are left alone. Tested in setup-command.test.ts.
- **Saving a command setting writes its full text, keys and all, into the same event log the drive events were cleaned out of** (observation, medium) — open
- **Events written by drives before this change still carry command text (deferred by the lead)** (observation, low) — open
