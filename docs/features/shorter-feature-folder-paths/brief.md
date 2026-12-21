## Purpose

A feature's folder is `~/.runcastle/worktrees/<projectId>/<slug>`, and a slug has no length limit: the longest in this repo are 96 to 97 characters. In an audit of a real epic on Windows (the qisuite project), one path inside a feature's folder reached 298 characters and the project's test runner could not run there. Each session then built its own short-path copy of the folder to work around it, and the review step could not run tests at all. This feature gives new features a short folder name.

## Must not swallow

- A feature's slug, its branch name (`feature/<slug>`) and its docs folder (`docs/features/<slug>/`) do not change. Only the folder on disk.
- Existing folders are left alone: no moving or renaming of a folder a feature already has.
- No per-language or per-test-runner handling. Runcastle only makes its own part of the path short.

## Decided with the human

- The human agreed the cut that says: "New features get a short folder name, so deep project paths stay under what test runners accept. Existing folders are left alone."

## Understood

- The path builder is in `packages/core/src/paths.ts` (about lines 307 to 309); an epic's folder is `__epic-<branch>` and has the same problem with a long epic name. An extra worker's folder is already short (`<dataDir>/workers/folders/<sessionId>`).
- Slugs come from `slugify` in `packages/server/src/services/features.ts`, which only lowercases and hyphenates.
- Whatever the short name is, a human looking in the worktrees folder should still be able to tell which feature a folder belongs to, and the name must be stable for the feature's life and unique within the project.
- Code that finds a feature's folder from its slug must keep working for features created before this change, whose folders keep the long name. Look for every caller that computes the path instead of reading a stored one.
- Windows paths go through `node:path` always (CLAUDE.md).

## Open

- The shape of the short name (for example a short prefix of the slug plus a few characters of the feature's id) and its length. Whether epic folders get the same treatment in this feature. Decide and list under "Decided without you".

## Ordering

Waits on nothing; nothing waits on it. It changes where the server places folders, so it only applies to features created after the next publish and reinstall.

Involve me in: Result only
