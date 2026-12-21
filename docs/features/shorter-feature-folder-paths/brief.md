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

## Decisions

Check first: 1, 3

### 1. The short name is the slug cut to 24 characters
**Decision:** A new feature's folder is its slug when the slug is 24 characters or less. A longer slug is cut at the last hyphen within 24 characters (`shorter-feature-folder-paths` becomes `shorter-feature-folder`). If that name is already taken in the project, it gets `-2`, `-3` and so on.
**Why:** You can still tell the feature from its folder at a glance, and the longest slugs here (96 to 97 characters) lose over 70 characters of path. Chosen over a slug prefix plus a few characters of the feature's id, which is shorter to guarantee unique but reads as noise.
**Decided without you.** Alternative: a 12-character slug prefix plus 4 characters of the feature's id.

### 2. Each feature remembers its folder name
**Decision:** The folder name is stored on the feature when it is created and never recomputed. Features created before this change have none stored and keep using their slug as the folder.
**Why:** It is the only way to keep a name stable for the feature's life and leave old folders exactly where they are. Chosen over working the name out from the slug each time, which cannot tell an old feature from a new one.
**Decided without you.** Alternative: compute the name from the slug and look on disk for an old long folder first.

### 3. Epic folders get the same cut
**Decision:** An epic's folder (`__epic-<name>`) keeps its name when the epic's name is 24 characters or less. A longer one is cut at a hyphen and gets 4 characters made from the full branch name, so two long epics never share a folder. An epic whose long folder already exists keeps it.
**Why:** Epic folders have the same problem with long epic names, and the fix is a few lines next to the feature one. Epics have no row of their own to store a name on, so the name is worked out from the branch instead.
**Decided without you.** Alternative: leave epic folders alone and make it a backlog feature.

## Build notes

A new nullable `folder` column on features holds the folder name, picked once in `createFeature`; null means the slug, so old rows need no backfill. Every place that built a folder from `feature.slug` now goes through one core helper (`featureWorktreeDir`), including the boot sweep, which matches folders by stored name so it never mistakes a short folder for an ownerless one, and the move scan, which reads `SELECT *` so an older database still scans.

Epics have no row, so their folder name is computed from the branch: kept if 24 characters or less, else cut plus a 4-character hash of the branch. The function that finds an epic's folder (`epicFolder`) uses the old long name when that folder already exists on disk.

Tests sit at the seams already used for folders: core path tests, and the real-git feature-worktrees tests (creation, `-2` past taken names and disk folders, legacy slug folders, the sweep, the epic fallback).

## Review summary

- Shipped: 2026-12-21
- 4 commits · 46 files

### Review · gates review

- Outcome: dropped

- No findings
