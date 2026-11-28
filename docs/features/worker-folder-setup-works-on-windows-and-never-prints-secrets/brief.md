## Purpose

A lead that starts a second worker while its first still runs gives that worker its own folder, and runcastle runs the project's setup command there. On Windows that failed, and the failure printed the whole command, API keys included.

## The human's note (2026-11-23, seen on Windows 11, project Helix, feature `department-scenarios`)

The error: `worker "<label>" could not set up its folder: the setup command \`mkdir -p /home/agent/cache/tmp && pnpm install --frozen-lockfile && … && { touch apps/helix-backend/.env; sed -i …; printf … >> apps/helix-backend/.env; }\` failed (exit 1): The syntax of the command is incorrect.` The first worker is unaffected: it builds in the lead's folder and runs no setup.

Cause as the note gives it: the function that runs the setup command (`runSetupCommand`) spawns it with `shell: true`, which on Windows is cmd.exe; the project's command is POSIX and was written for the retired Linux sandbox. The command also has `COMPOSIO_API_KEY` and `TYPESAFE_API_KEY` written into it, so the failure message put both in the worker-failed event, the lead's tool result and the UI.

## Decided with the human (2026-11-28)

Two problems, both runcastle's:

- **A failed setup never prints secrets, on any system.** Leave the command's text out of the error and keep the tail of its output, with anything that looks like `KEY=value` or a token masked. Check every place the message goes: the event, the lead's tool result, the UI, the logs.
- **On Windows, setup commands run through Git Bash**, and when a command cannot run, the error says so plainly and says what to change. Linux and macOS behave as before.

Not runcastle's: Helix's own setup command (paths like `/home/agent/cache/tmp`, keys written into it) is that project's setting, and the human rewrites it. If the setup settings page still describes the command as running in a sandbox, fix that wording, and say in the review package what a project with such a command should change.

## Must not swallow

- A separate host and sandbox setup command: sandboxes are removed (ADR-0023), so there is one.
- Reading a project's keys for it. Runcastle only stops printing them.

## Understood

- This machine is Linux; Windows cannot be driven here. Cover the Windows path with tests of the shell choice and the error text, and say in the review package exactly what the human should check on Windows: start two workers at once, both start, the second has its own folder and branch; then force a failure and see no key.
- Paths: always `node:path` (CLAUDE.md).
- Finding Git Bash: Claude Code on Windows needs it too; look at how runcastle already locates it, if it does, before adding a second way.

Involve me in: Result only

## Decisions

Check first: 4, 3

### 1. A failed setup never prints secrets, on any system
**Decision:** The error leaves the setup command's text out and keeps the tail of its output, with anything that looks like `KEY=value` or a token masked. It covers every place the message goes: the worker-failed event, the lead's tool result, the UI, the logs.
**Why:** The human's call (2026-11-28): Helix's failure put two API keys into all of those.

### 2. On Windows, setup commands run through Git Bash
**Decision:** On Windows the worker folder's setup command runs in Git Bash; when it cannot run, the error says so plainly and says what to change. Linux and macOS behave as before.
**Why:** The human's call (2026-11-28): setup commands are written for bash, and cmd.exe cannot run them.

### 3. Git Bash is found the way Claude Code finds it
**Decision:** First the `CLAUDE_CODE_GIT_BASH_PATH` variable Claude Code already honours, then the Git install that owns the `git` on PATH, then Git's usual install folders. Windows' own `bash.exe` (the WSL one in System32) is never used. Not found: the start fails with "install Git for Windows, or set `CLAUDE_CODE_GIT_BASH_PATH` to its bash.exe".
**Why:** Runcastle has no Git Bash lookup yet, and Claude Code on Windows needs Git Bash anyway, so one variable fixes both. Chosen over a new runcastle setting for the path.
**Decided without you.**

### 4. What counts as a secret in the output
**Decision:** Masked to `***`: the value in any `NAME=value` or `NAME: value` where the name is env-style (`COMPOSIO_API_KEY`) or contains key, token, secret, password or auth; `Bearer …`; passwords in URLs; any long token-like string (20+ letters and digits mixed); and any value the setup command itself assigns, wherever it shows up in the output.
**Why:** Masking a harmless `NODE_ENV=production` costs nothing; missing one key costs a rotation. Chosen over masking only names that contain KEY, TOKEN or SECRET, which misses keys printed without their name.
**Decided without you.**

### 5. What a failed setup says
**Decision:** One line: whether the command could not start, failed with an exit code, or was stopped after 20 minutes; then its last output (masked); then "change it under Settings → This project → Setup". On Windows, a failure also says it ran in Git Bash, so it needs bash syntax and paths that exist on this machine.
**Why:** The human asked that the error say what to change; the command itself is the project's to fix.
**Decided without you.**

### 6. The setup field and the orchestrator's preparation say it runs in bash
**Decision:** The Setup field's tooltip adds "Runs in bash (Git Bash on Windows). Never write keys into it." The orchestrator's preparation guidance says the same when it records a setup command. The field never mentioned a sandbox, so no sandbox wording needed changing.
**Why:** The brief asked to fix sandbox wording if any; there was none, and this is the closest place that tells a project what its command must be.
**Decided without you.**

## Build notes

A small helper module beside the worker service picks the shell (plain `shell: true` off Windows, Git Bash's `bash.exe -c` on Windows), masks output, and words the failure. The function that runs the setup command (`runSetupCommand`) uses it; since the worker row, the event and the lead's tool result all take that one message, fixing it at the source covers them. The lead builds it alone; it is small.

Tests sit on the helper with injected platform, env and file checks: the Windows lookup order, the WSL bash refused, the not-found message, masking of the Helix command's shape, and the command text never in any message. One test runs a real failing setup on Linux through the service to prove no key reaches the worker's failure or its event.

Left out: rows already written by Helix's failed start still hold the keys; the human should rotate those two keys. The drive's own setup command shows its text verbatim on failure: parked as a backlog feature.

## Review summary

- Shipped: 2026-11-28
- 4 commits · 7 files

### Review · gates review

- Outcome: dropped

- **A failed setup's message is not one line: the output tail keeps its newlines** (defect, low) — fixed: de1747a7: the output tail's line breaks become " | ", tested.
- **Text users see changed, but the review was set to reading only** (defect, low) — accepted, not fixed: The visible changes are one tooltip string and the failure message; the message is pinned by tests, and the human's own test (two workers, then a forced failure) is where it is seen. A drive cannot reach the Windows path from this machine.
- **The drive's own setup still prints its command text on failure, and the backlog feature for it does not exist yet** (observation, medium) — open
- **The Windows path was never run, and a timed-out setup may hang there** (observation, low) — open
- **The remote main is 213 commits behind local main, so the given base gave the wrong diff** (observation, low) — open
