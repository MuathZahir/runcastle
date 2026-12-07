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
