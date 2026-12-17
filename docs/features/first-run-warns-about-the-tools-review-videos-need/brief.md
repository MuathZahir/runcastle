## Purpose

Part of the "Launch Features" epic: features that must ship in the published npm package before the public launch. A review that drives the app and records a video needs two tools on the machine: ffmpeg, and `agent-browser` (the browser tool the review agent drives, which runcastle does not bundle). A new user is told about neither until their first real review, which then skips the drive. They should hear at first run.

## Must not swallow

- Blocking anyone. The human chose a warning: a visitor without these tools still gets in and can open a project.
- Installing the tools for the user, or bundling them.
- Changing what a review does when they are missing. That check stays where it is.
- A redesign of the first-run wizard. This adds a row or a line to what is there.

## Decided with the human

- The question put to them: "Should the first-run check also look for the two tools review videos need, as a warning that does not block?" Their answer: "Warn, do not block."
- **What:** the option they picked reads "Shown at first run and in doctor, with how to install."
- **Where:** the first-run check in the web app and the `runcastle doctor` command.
- **Who sees it:** every new user at first run, and anyone running `runcastle doctor`.
- **Packaging:** everything in this epic "must work in the published npm package … on macOS, Windows, and Linux — not just in a monorepo dev checkout." The install hint differs on each of the three.

## Understood

What the epic found in the code on 2026-12-07. Check it on your branch; it settles nothing.

- The doctor's probes are in `packages/server/src/doctor/doctor.ts` (`runDoctor`): bun, git, each agent's binary, sign-in and adapter version, API-key billing as information only, and git identity. Probes carry a severity; the information-only one is the pattern for a row that never fails the report.
- The web reads them through the `setup.doctor` query. The wizard's steps and what counts as set up are in `apps/web/src/lib/first-run.ts` (`setupComplete`). The new rows must not enter `setupComplete`.
- Both tools are already checked, only at drive time: `packages/server/src/services/drive-host.ts` and `drive-prerequisites.ts` (`findOnPath('ffmpeg')`, `agent-browser --version`). Reuse that check so the two places cannot disagree.
- The epic could not tell from the code why the browser tool needs ffmpeg. Find out before writing the hint, so it says something true.

## Open

- The right install command for `agent-browser`: read its own documentation.
- Whether a user who already finished first run sees the warning anywhere besides `runcastle doctor`. Decide and list it under "Decided without you".

## Ordering

Parked until the human says start. Nothing waits on it. "Setup reads a repo's conductor.json" is in progress and touches project setup, not the doctor, so the two should not meet.

Involve me in: Result only

## Decisions

Check first: 2, 3

### 1. Warn, do not block
**Decision:** The first-run screen and `runcastle doctor` look for agent-browser and ffmpeg and warn when one is missing, with how to install it. Nobody is blocked, and `runcastle doctor` still exits 0 when only these are missing.
**Why:** The human's answer: "Warn, do not block." and "Shown at first run and in doctor, with how to install."

### 2. Where the warning shows in the web app
**Decision:** On the "Open your first project" screen, under the folder field: a short list titled "For review videos (optional)", with one row per missing tool and a copyable install command. Nothing shows when both are installed.
**Why:** That screen is the one every new user meets, whether or not they go through the setup wizard. A host that already has a git identity and a signed-in agent skips the wizard and lands straight there, so a row on the wizard's "Coding agents" step would miss them.
**Decided without you.** Alternative: a row on the wizard's "Coding agents" step, which only users who still need setup would see.

### 3. Users past first run hear it only from doctor and the review page
**Decision:** No new banner elsewhere. A user who already opened a project sees the gap in `runcastle doctor`, and in the notice the review page already shows ("ffmpeg not installed — install it and restart runcastle").
**Why:** A standing banner would nag on every page about an optional tool, and the review page already warns at the moment it matters.
**Decided without you.** Alternative: an app-wide notice row while either tool is missing.

### 4. The install lines
**Decision:** agent-browser: `brew install agent-browser && agent-browser install` on macOS, `npm install -g agent-browser && agent-browser install` on Linux, the same with `;` on Windows. The second command downloads the Chrome it drives. ffmpeg: `brew install ffmpeg`, `winget install Gyan.FFmpeg`, or `sudo apt install ffmpeg` (or the distro's package manager).
**Why:** These are agent-browser's own README commands. agent-browser needs ffmpeg only to record video ("Recording pipes frames into ffmpeg"), and runcastle withholds the whole drive without it, so both rows say a review then only reads the code.
**Decided without you.** Alternative: `bun add -g agent-browser`, which fits runcastle's Bun-only setup but runs agent-browser's Node install script, so it fails on a machine without Node.

## Build notes

The doctor gains a third severity, `warning`: the row never fails the report or the exit code, and unlike `info` it prints its fix line. Two rows, `agent-browser` and `ffmpeg` (tier 2), are built from the same host probe and missing-piece list the review uses before a drive (`probeDriveHost`, `missingDrivePieces`), so the two places cannot disagree. The probe is injectable in the doctor's environment for tests. `runcastle setup`'s install plan picks rows by id and never sees these, so it still installs nothing new.

The web reads the same `setup.doctor` query. A small component picks the two rows by id and renders them with the wizard's checklist parts; `setupComplete` does not read them.

Tests: the doctor's probe tests and report formatting, the first-run helper, and the component test for the notice.

Left out: a README row naming the two tools; worth a backlog note.

## Review summary

- Shipped: 2026-12-07
- 5 commits · 12 files

### Review · drive review

- Outcome: dropped

- **Doctor now runs agent-browser's health check synchronously on every app load, freezing the server up to ~6s when it hangs** (defect, medium) — fixed: The doctor now uses an async copy of the review's drive probe (probeDriveHostAsync): the same PATH lookups, the same --version check retried once, and the same failure text, but it no longer blocks the event loop. The review's own path is unchanged. Same fix commit.
- **No scenario reaches the first-project screen with a review tool missing** (observation, low) — open
- **Windows install line for agent-browser works in PowerShell only, not in cmd.exe** (observation, low) — open
- **Review-tool rows are unreadable: status cut to "Not in…", explanation wraps in a 60px column, install command truncated** (defect, medium) — fixed: The install command now sits on its own line under the row's text, through the row's full-width slot, so the label, status and explanation get the full width back. Commit 9f… "fix(doctor): non-blocking agent-browser check; install command on its own line".
