## Purpose

Part of the "Launch Features" epic: features that must ship in the published npm package before the public launch. People moving a repo from Conductor (another tool that runs coding agents in parallel) already wrote down how their app installs and runs, in a `conductor.json` at the repo root. Runcastle's project setup should read it instead of asking from scratch.

## Must not swallow

- Importing anything else from Conductor (workspaces, history, settings).
- Readers for other tools' config files. The charter says runcastle's own code has no per-language parsers; this is one known JSON file, and it stays one.
- Saving any command without the human's confirmation. The file only pre-fills what the setup conversation proposes.
- Marketing copy about Conductor in the app. The note is factual: the file was found and what it holds.

## Decided with the human

Their words, from the brief they brought:

- **Who sees it:** "Developers migrating their repos off Conductor … into runcastle."
- **What:** "When opening a repo or running project preparation, inspect the repo root for `conductor.json` (Conductor's workspace config containing setup, run, and archive scripts)."
- **What they get:** "Surface a small factual note in the project preparation flow (and inject the detected `conductor.json` scripts into the preparation orchestrator's opening briefing) so the agent proposes Runcastle's install/setup/dev commands pre-filled from `conductor.json` with one confirmation instead of asking from scratch."
- **Safety:** "Never modifies or deletes the user's `conductor.json`; gracefully handles malformed JSON without crashing."
- **Where it lives:** "Pure `conductor.json` reader/parser in `packages/core` or `packages/server`, wired into project preparation briefing (`packages/server`), subtle hint in prep UI (`apps/web`), unit tests."
- **Level:** Result only.
- **Packaging:** everything "must work in the published npm package … on macOS, Windows, and Linux — not just in a monorepo dev checkout."

## Understood

What the epic found in the code on 2026-12-06. Check it on your branch; it settles nothing.

- Project setup is a conversation with the project's orchestrator, not a page. Its opening note is built by `orchestratorPrepNote` in `packages/server/src/routes/hooks.ts`, which already reads the repo's state before the first turn. That is the natural place for the detected scripts.
- The settings the conversation fills are `PREPARED_KEYS` in `packages/core/src/schemas.ts` (`setupCommand`, `devCommand`, `verifyCommands`, the drive commands). The agent's instructions for it are the skill page `references/preparation.md` in `packages/skills`; it may need one line saying what to do with detected scripts.
- There is no dedicated setup page in `apps/web`, so "subtle hint in prep UI" has no obvious home. The setup chat is wired in `ProjectWorkspace.tsx`. Pick the smallest honest place and list it under "Decided without you".
- A repo is opened by `openProject` in `packages/server/src/services/projects.ts`.
- Nothing in the code mentions `conductor.json` today. The file's exact shape in this brief is the human's description; read Conductor's own documentation for the real field names before writing the reader, and treat every field as optional.
- Remember `packages/core` does no file reading: the parser can live there, the reading in the server.

## Open

- Whether the archive script maps to anything in runcastle. If nothing fits, show it in the note and use it for nothing.

## Ordering

Starts now; nothing waits on it. Before the epic closes, `bun run typecheck`, `bun run test` and `bun run --filter @runcastle/server build:pkg` must pass.

Involve me in: Result only

## Decisions

Check first: 2, 3, 4

### 1. Who, what and where (from the brief)
**Decision:** Developers moving repos off Conductor. When project preparation runs, runcastle looks for `conductor.json` at the repo root; the preparation chat's opening note carries its scripts so the agent proposes runcastle's install and dev commands pre-filled, for one confirmation; a small factual note shows in the preparation UI. The file is never changed or deleted, and a broken file never crashes anything. Works in the published npm package on macOS, Windows and Linux.
**Why:** The human's own words in the brief.

### 2. What each script becomes
**Decision:** Conductor's `setup` script pre-fills runcastle's worker setup command (`setupCommand`, run in each worker's folder before it starts, like Conductor's setup runs in each workspace). Its `run` script pre-fills the dev command (`devCommand`, which starts the app in a test drive). Its `archive` script fills nothing: the agent mentions it once and uses it for nothing. Conductor's `runScriptMode` is ignored. A command the project already has is never replaced.
**Why:** These are the two settings that mean the same thing in both tools. The nearest runcastle setting to `archive` is the drive's stop command, but that cleans up after one test drive, not when a workspace is thrown away, so mapping it would run the wrong cleanup at the wrong time.
**Decided without you.** Alternative: propose `archive` as the drive's stop command.

### 3. Conductor's variables are translated, and said so
**Decision:** Conductor scripts often use Conductor's own variables (`$CONDUCTOR_ROOT_PATH` for the main checkout, `$CONDUCTOR_WORKSPACE_PATH`, `$CONDUCTOR_PORT`). Runcastle sets none of them, so the agent proposes the command with each one replaced by what it means on this machine (the repo's path, the worker's own folder, a port the app picks) and says in one line what it changed. The proposal is still the one confirmation; nothing is saved before the human says yes.
**Why:** Copying them verbatim would save commands that silently break (for example `cp $CONDUCTOR_ROOT_PATH/.env .env` becomes `cp /.env .env`).
**Decided without you.** Alternative: copy the scripts verbatim and let the dry run reveal the breakage.

### 4. Where the note shows in the app
**Decision:** One quiet line on the "Start the project" card, the page a new project opens on before its first chat: "Found conductor.json. Its setup and run scripts will be proposed for you to confirm." When the file is not valid JSON, the line says so instead and that setup starts from scratch. A project that already has chats never sees the card, so it gets the scripts only through the agent's note.
**Why:** There is no preparation page; that card is the one screen that exists exactly when preparation is about to start. Chosen over a strip above the chat's message box, which would stay on screen long after setup is done.
**Decided without you.** Alternative: a strip on the preparation chat's message box.

### 5. Read live, never stored
**Decision:** The file is read each time the preparation note or the card is built, never copied into runcastle's database. Fields of the wrong type are ignored one by one; invalid JSON is reported as unreadable and preparation goes on as usual.
**Why:** The repo stays the only copy, so editing or deleting the file takes effect at once, and runcastle never holds a stale version.
**Decided without you.** Alternative: import it once when the repo is opened.

## Build notes

Conductor's own docs now call `conductor.json` legacy and give no shape; the shape comes from real files in public repos: `{"scripts": {"setup", "run", "archive"}, "runScriptMode"}`, every field optional.

A pure parser in core takes the file's text and returns the three scripts (only non-empty strings), or "invalid" with a short reason. The server reads `<repo>/conductor.json` read-only next to the empty-repo check in the prep service, adds the result to the prep view the web already polls, and adds lines to the orchestrator's start note: the scripts found, which open setting each would pre-fill, the archive script as information only, and a reminder to translate Conductor variables. The project skill's preparation page gets one short paragraph on what to do with them (propose all at once, one yes, record with the human's confirmation as evidence and `userSupplied`). The "Start the project" card takes one optional line.

Tests: parser unit tests in core (valid, partial, wrong types, invalid JSON, not an object); server tests through the existing start-note and prep-view seams with a temp repo, including a malformed file and a check that the file is untouched; one render test for the card line. A new onboarding scenario seeds the tiny-notes sample repo with a `conductor.json`, so the drive lands on the card with the line showing.

Left out (brief's "must not swallow"): any other Conductor import, other tools' files, saving anything without confirmation.

Built by the lead alone; one drive review at the end.

## Review summary

- Shipped: 2026-12-07
- 3 commits · 15 files

### Review · drive review

- Outcome: dropped

- No findings
