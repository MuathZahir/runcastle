A copy of the parked draft "The runcastle server ignores the bunfig.toml of the folder it is started in", recreated inside the Pre-Launch Polish epic so the epic can run it. It was parked from "A project's bunfig.toml stays out of runcastle's own processes" (shipped 2026-11-29), which covered every Bun process runcastle starts for itself (session adapters, the hook client, a JavaScript claude CLI) but not the server, because the human starts the server.

The `runcastle` command is a `#!/usr/bin/env bun` script, so it can't take `--config` through its shebang. Bun reads `bunfig.toml` from the folder a process starts in (checked on Bun 1.4.4: a `preload` there runs before any of our code). So if the human starts runcastle from inside a project that has a bunfig with a preload, that preload runs in the server. Starting runcastle from `~` avoids it.

The epic's view on "is it worth it": yes, if the fix is small. The README tells a new user to install globally and run `runcastle`, and nothing tells them which folder to run it from, so starting it inside their project is a likely first run. A top-level preload is rare, but when it is there the failure is confusing and looks like runcastle's fault.

The likely fix is a re-exec at boot when a bunfig.toml sits in the start folder (re-run itself with `--config=<data dir>/bunfig.empty.toml`, the empty config the shipped feature already writes), or the installed bin wrapper passing the flag. Pick the smaller one that works on Windows, macOS and Linux. If neither can be made small and safe, stop and say so; a line in the README telling the user where to start runcastle is then the fallback.

Prove it with a test or a driven run: a folder with a bunfig.toml whose preload writes a marker file, runcastle started there, no marker.

Must not swallow: the server's `.env` handling (the boot step that drops variables Bun loaded from a `.env`, from "Sessions never pick up a project's API key"), or anything about how the project's own app runs.

Involve me in: Result only

## Decisions

Check first: 1, 2

### 1. Runcastle restarts itself without the folder's bunfig.toml
**Decision:** When `runcastle` starts in a folder that has a `bunfig.toml`, it starts itself again at once as a child Bun process pointed at runcastle's empty Bun config (`<data dir>/bunfig.empty.toml`), and the first process only waits for it and passes on its exit code. It prints one line saying so. No bunfig in the start folder, or a `--config` already given: nothing changes.
**Why:** It works the same on Windows, macOS and Linux. The other option, the installed bin passing `--config` itself, cannot work: a shebang cannot name a per-user path, and Bun's Windows shim is out of our hands. Checked on Bun 1.4.4: Bun reads `bunfig.toml` only from the exact start folder (not parent folders), and `--config=<file>` turns it off.
**Decided without you.** Alternative: only a README line telling users to start runcastle from their home folder.

### 2. The preload still runs once, in the short-lived first process
**Decision:** The project's preload no longer runs inside runcastle's server, but it still runs once in the first process, the one that only restarts runcastle. The proof is therefore "the preload never ran in the process that runs runcastle", not "no marker file at all".
**Why:** Bun runs a preload before any of runcastle's code, so no fix inside runcastle can stop that first run. Whatever the preload changes in memory (globals, patched modules, mocks) is gone with that process. Its outside effects (a file it writes) and any environment variable it sets do carry over once.
**Decided without you.** Alternative: none inside runcastle; only the README line avoids it fully.

### 3. Every runcastle command gets this, not just the server
**Decision:** The restart happens for every command (`runcastle`, `serve`, `doctor`, `setup`, `move`, and the rest), only when the start folder has a `bunfig.toml`.
**Why:** It is decided before the command is read, which keeps the boot step small, and `doctor` and `setup` load the same code as the server. The cost is a fraction of a second, only in that folder.
**Decided without you.** Alternative: only `serve` restarts.

## Build notes

A new boot step runs second in the bin, right after the step that drops what Bun loaded from a `.env`, so the restarted process inherits the cleaned environment and carries `--no-env-file`. It starts Bun through the shared launch helper (`bunSpawn`), so the guard test that keeps every Bun launch on the helper stays green. It forwards Bun's own flags (`--hot` for dev), the script and the arguments, inherits the terminal, and exits with the child's code. Ctrl+C already reaches the child from the terminal, so the first process swallows SIGINT rather than sending a second one (two make the server quit at once without cleanup); SIGTERM and SIGHUP are passed on. If the empty config cannot be written, it warns and goes on without the restart.

Tests: real Bun from a temp folder whose bunfig preload records the pid of every process it runs in. A probe entry that loads the boot step prints its own pid; that pid must not be in the record. Also: arguments and exit code pass through, a `.env` in the same folder still stays out, no restart without a bunfig, and the real bin's `--version` works from such a folder. A hand-run of `runcastle serve` from such a folder checks the listening server's pid is not in the record.

Under `bun --hot` a reload re-runs the bin in the first process; it waits on the child it already started instead of starting a second, and the first process always exits once the child has (the hot watcher would otherwise keep it alive). A SIGINT sent to the first process alone (`kill -INT <pid>`) is swallowed, by design: use SIGTERM to stop it from a script.

Left out: the server's `.env` handling and anything about how the project's own app runs (both named by the brief).

## Review summary

- Shipped: 2026-11-29
- 7 commits · 4 files

### Review · drive review

- Outcome: dropped

- **Under `bun --hot`, a reload in the first process starts a second server and leaves the real one orphaned** (defect, low) — fixed: ae054ece: the restart promise lives on globalThis, so a hot reload waits on the child it already started instead of starting a second server (test: "starts one child however often the bin runs again"). The first process now always exits once the child has; under --hot it previously stayed alive after a clean 0 exit. Hand-checked: --hot with and without a reload, and plain, all stop on SIGTERM with no orphan; a reload keeps one listener and one restart line.
- **SIGINT sent to the first process alone (kill -INT <pid>) is swallowed; the server keeps running** (observation, low) — open
