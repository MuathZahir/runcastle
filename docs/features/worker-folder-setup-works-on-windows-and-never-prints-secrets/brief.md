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
