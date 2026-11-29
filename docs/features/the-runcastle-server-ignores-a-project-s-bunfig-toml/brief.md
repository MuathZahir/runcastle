A copy of the parked draft "The runcastle server ignores the bunfig.toml of the folder it is started in", recreated inside the Pre-Launch Polish epic so the epic can run it. It was parked from "A project's bunfig.toml stays out of runcastle's own processes" (shipped 2026-11-29), which covered every Bun process runcastle starts for itself (session adapters, the hook client, a JavaScript claude CLI) but not the server, because the human starts the server.

The `runcastle` command is a `#!/usr/bin/env bun` script, so it can't take `--config` through its shebang. Bun reads `bunfig.toml` from the folder a process starts in (checked on Bun 1.4.4: a `preload` there runs before any of our code). So if the human starts runcastle from inside a project that has a bunfig with a preload, that preload runs in the server. Starting runcastle from `~` avoids it.

The epic's view on "is it worth it": yes, if the fix is small. The README tells a new user to install globally and run `runcastle`, and nothing tells them which folder to run it from, so starting it inside their project is a likely first run. A top-level preload is rare, but when it is there the failure is confusing and looks like runcastle's fault.

The likely fix is a re-exec at boot when a bunfig.toml sits in the start folder (re-run itself with `--config=<data dir>/bunfig.empty.toml`, the empty config the shipped feature already writes), or the installed bin wrapper passing the flag. Pick the smaller one that works on Windows, macOS and Linux. If neither can be made small and safe, stop and say so; a line in the README telling the user where to start runcastle is then the fallback.

Prove it with a test or a driven run: a folder with a bunfig.toml whose preload writes a marker file, runcastle started there, no marker.

Must not swallow: the server's `.env` handling (the boot step that drops variables Bun loaded from a `.env`, from "Sessions never pick up a project's API key"), or anything about how the project's own app runs.

Involve me in: Result only
