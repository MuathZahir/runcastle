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
