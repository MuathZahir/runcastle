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
