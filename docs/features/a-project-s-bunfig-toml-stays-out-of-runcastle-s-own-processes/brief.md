## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word, from the draft `a-project-s-bunfig-toml-stays-out-of-runcastle-s-processes`, which belongs to no epic. Its brief, unchanged:

Found while planning "Sessions never pick up a project's API key". Bun reads bunfig.toml from the folder a process starts in, like it reads .env. Runcastle starts the ACP adapter (Claude and Codex runtimes) and the hook client as Bun processes in the feature worktree, or the human's checkout for host workers, so a project's bunfig.toml applies to them: a `preload` script runs inside runcastle's adapter, and other settings could change how it behaves.

Not verified as a real problem yet; check what bunfig settings Bun honours at runtime and whether pointing those launches at an empty config (Bun's --config flag) is enough. Build on the shared Bun launch helper that feature adds.

## What done looks like

- First prove it: a temp project with a bunfig.toml whose preload script leaves a mark, and a runcastle launch in it. If the mark never appears, say so, add the test that pins it, and stop.
- If it is real, every Bun process runcastle starts for itself in a project folder ignores the project's bunfig.toml. The project's own app, dev server, checks and scenarios keep using it.
- For Bun's flags and config rules, use current docs (`npx ctx7@latest`), not memory.

## Must not swallow

Anything about .env (that feature owns it), or how the project's own app runs.

Involve me in: Result only

## Decisions

Check first: 1, 2

### 1. It is real, so it gets fixed
**Decision:** Proven on Bun 1.4.4 before any code: in a temp project whose `bunfig.toml` preloads a script that writes a mark file, both launch shapes runcastle uses ran the script (the adapter's `bun <entry>` and the hook's `bun run <file>`), even with `--no-env-file`. Pointing the launch at an empty config with `--config=<file>` stopped it. So every Bun process runcastle starts for itself now runs with runcastle's own empty Bun config instead of the project's.
**Why:** Bun loads `bunfig.toml` from the folder a process starts in, and `--config` replaces that file rather than adding to it (Bun's docs and its own test fixtures say so). For `bun run`, Bun does not read the global `~/.bunfig.toml`, so nothing else leaks in. Chosen over leaving it: a project's `preload` runs code inside runcastle's adapter and hook client.
**Decided without you.**

### 2. Scope: runcastle's launches only, and not the server itself
**Decision:** Covered: the Claude and Codex session adapters, the hook client every session runs, and Claude Code when runcastle (or the adapter) starts a JavaScript `claude` with Bun. Not covered: the `runcastle` server, which you start yourself from whatever folder you are in; it is parked as a backlog draft. The project's own app, dev server, checks and scenarios are untouched and keep reading its `bunfig.toml`.
**Why:** These are exactly the launches the shared Bun launch helper already owns, and a guard test fails on any Bun launch that bypasses it. The server is different: its preload would run before any runcastle code, so the only fix is restarting itself at boot, which is a bigger change with less payoff (it only bites if you start runcastle from inside a project that has a preload).
**Decided without you.**

## Build notes

The shared Bun launch helper (from "Sessions never pick up a project's API key") gains a second flag next to `--no-env-file`: `--config=<data dir>/bunfig.empty.toml`. The helper writes that file on first use and again if it goes missing, because Bun exits with an error when the named config does not exist. Bun only takes the value with an `=`; a space-separated value is silently ignored, so the tests pin the exact spelling. In the hook's shell line the whole flag is quoted, like the hook client's path.

Tests: real-Bun tests beside the `.env` ones, from a folder whose `bunfig.toml` preloads a mark script. A control run proves plain Bun runs it, then the adapter spawn, the hook's shell line and the SDK arguments each run without it. The existing literal hook-command expectations move to the new spelling. The launch guard's message names both flags.

Windows: Bun's current source resolves `--config` like Node's `path.resolve`, so `C:\…` paths work; this was not run on Windows here.

Built by the lead alone; one `gates` review (the change is launch plumbing, nothing a user sees on a screen).

## Review summary

- Shipped: 2026-11-29
- 5 commits · 10 files

### Review · gates review

- Outcome: dropped

- **Comments and one test title still say the launch carries only --no-env-file** (observation, low) — open
- **emptyBunfigPath() writes a file despite its lookup-style name; configFlag's path parameter is never passed** (observation, low) — open
- **The runcastle server itself still reads a project's bunfig.toml when started inside one (deferred on purpose)** (observation, low) — open
- **Hook lines name the empty config by absolute path; if the file is deleted mid-session, every hook fails until the next launch** (observation, low) — open
- **origin/main is 262 commits behind the branch's fork point, so the review used local main** (observation, low) — open
