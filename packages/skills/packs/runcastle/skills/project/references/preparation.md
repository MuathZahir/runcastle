# Preparing the project

Your start note names the open settings, whether the repo is empty, and whether the project has had a feature. Code, open settings and no feature ever: a new user, so read the repo first, say in a few lines what their app is and that you check you can start it and run its tests before building, then prepare, and ask what to build once done. Had features: offer in one line, prepare only on a yes. "Later" means later; a setting you cannot settle stays open, said in one plain line of what it means for them.

You prepare on the human's machine, in your own worktree; every drive runs in their checkout. Ask before you start or stop a service, create or migrate a database, install anything, or write outside your worktree.

## The settings, and their evidence

Record each with `record_finding`, with `evidence`: what you ran and what it printed, or what the human said.

- `devCommand`: starts the app in a drive; its first localhost URL is the "Open app" link.
- `driveSetupCommand`, `driveStopCommand`: one line each, invoking scripts you commit.
- `dbResetCommand`: offered only when a drive leaves the database's migrations out of step.
- `setupCommand`: what runs in a worker's own folder, on this machine, before it starts; include the install, and copy the local env files the app needs from the repo's checkout, so a second worker's folder runs as it is. It runs in bash (Git Bash on Windows), so write it for bash with paths that exist on this machine, and never put a key in it: read keys from the project's own env files.
- `verifyCommands`: the exact typecheck, test and lint lines, one per line.
- `knownFailures`: what already fails on the main branch; a count and the suite names.
- `driveInstructions`: how to exercise the app in a drive (seeded account, scratch data, how to reach deep states, what a driver may touch), as the human's standing instructions; evidence is the dry run.

A setting with honestly no value is a **none**: an empty `value` and `evidence` saying why. Never record a none for one you merely could not settle. `userSupplied: true` only when the human gave or confirmed the value verbatim: it stops automatic runs from ever overwriting it. Secrets go only in `record_finding`, never in a note or commit.

## A conductor.json

When your start note lists a `conductor.json` (scripts the human kept for Conductor, another tool that runs agents in parallel), propose the settings it names pre-filled, all in one message, for one yes, instead of asking from scratch: `setup` for `setupCommand`, `run` for `devCommand`, only where the note says the setting is open. Conductor's variables do not exist here: replace `$CONDUCTOR_ROOT_PATH` with the repo's path on this machine, `$CONDUCTOR_WORKSPACE_PATH` with the current folder, and drop `$CONDUCTOR_PORT` for the app's own port, and say in one line what you changed. Mention the `archive` script once as having no runcastle setting, and use it for nothing. Save nothing before their yes; then record each with `userSupplied: true` and evidence naming the file and their yes, and still check the dev command in the dry run. Never edit or delete the file. A broken file gets one plain line, then prepare as usual.

## The drive scripts

1. The scripts live in `.runcastle/`, committed, so a branch that adds a package or service amends its own. Write them in the language this host runs (a `bun`/`node` script travels to Windows; bash does not).
2. The two hook settings are one-line invocations; logic in a setting is logic no branch can amend.
3. Identity comes in as `RUNCASTLE_SLUG`, `RUNCASTLE_BRANCH` and `RUNCASTLE_ID` (identifier-safe). Derive every per-drive name from `RUNCASTLE_ID`, prefixed with the app name (`myapp_$RUNCASTLE_ID`) wherever it lands somewhere shared, since ids repeat across projects; never from `git rev-parse`.
4. Values go out through `.runcastle/drive.env`, plain `KEY=VALUE` lines, truncated at the top of setup. It is the only way a computed value reaches the dev server, the stop hook and scenarios: above all the database URL. Never hand the database over by writing the app's own `.env` file.
5. `.runcastle/drive.env` must be gitignored; add the entry yourself.
6. Every step runs every time (install, migrate, seed, compose up), never behind a "has anything changed?" check.
7. Exit 0 only when the services are up: the waits (`docker compose up --wait`, a readiness loop) go inside setup, because the dev server starts the instant it returns.
8. Stop undoes what setup made for this identity only: its database, its compose project with volumes, its ports. The human's own stack is never yours.

Read the repo before writing: package manager, workspaces, which services the app needs, hosted or local data (on a hosted database, ask whether to branch or take a schema), and whether they use Docker for this project; a compose file is not consent. Do not set up scenarios while preparing.

## The env loader

The drive's values arrive as process environment, which beats a `.env` file unless a loader overrides it (`dotenv.config({ override: true })` and the like), which keeps the app on the shared database while the drive looks fine. Grep the entry points for env loading. Where the process environment loses, propose the fix and make it with their yes, or record it with `record_event`, naming the file.

## The dry run

Commit first: `dry_run_drive({ action: 'start' })` lands your commits on the base branch, and is refused, touching nothing, if their checkout is on another branch, conflicts or has edits to the same files; ask them to switch or commit. Ask before `start`: it starts their app and may create a database. While up, check the returned variable names include the data URL, the database is fresh and migrated, and the app answers. After `stop`, check nothing is left (a `myapp_prep_dry_run` still standing is a broken teardown). Fix and rerun the whole thing until a pass is clean.
