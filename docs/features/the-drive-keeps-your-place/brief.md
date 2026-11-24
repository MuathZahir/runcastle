## Purpose

The human (2026-11-24): "This keeps on happening.. When I leave the drive page and come back, the page refreshes and I lose the state I was at". Their screenshot shows a drive of another project's feature ("Department plan", scenario "2 plan") whose frame reads "Drive login failed: drive login token is unknown, used or expired".

Two faults, found by reading the code:
- The drive's iframe lives inside the drive view (`apps/web/src/components/review/DrivePanel.tsx`, the `<iframe key={frameKey:generation} src={url}>`). Leaving the page unmounts it; coming back mounts a new one at the scenario's entry address, so the human's place is lost. The app is on another origin, so runcastle cannot read where the human had got to.
- That project's scenario prints an entry address with a one-time login link. The first load uses it up, so every later load of the entry (coming back, Reload, likely open-in-new-tab) shows the error above.

## Must not swallow

- Anything else about the drive page's look or toolbar (the parked "A simpler feature top bar" owns the feature's own bar, not this).
- Several drives at once (one drive slot per project, ADR-0014).
- The other project's scenario itself; runcastle only states the rule for scenarios.

## Decided with the human

They agreed ("Do it") to:

- Keep the drive's frame alive while the drive runs, hidden when the human is on another page. Coming back shows exactly where they left it, with no reload. For every project.
- Reload reloads the page the human is on, not the scenario's start. If that turns out impossible across origins, the button says "Restart scenario" and runs the scenario again for a fresh login link.
- One line in the scenario rules: a login link a scenario prints must keep working for the whole drive.

The human was told the cost: a hidden app keeps running in the background while they are elsewhere, one frame, only while a drive is up.

## Understood

- The frame is used by several views (`FeatureDriveView`, `ProjectDriveView` via `DriveStage`, `ScenarioDrive`, and `DesignView` for the design server). Keeping it alive means owning it above the route; the design view is out of scope unless the same change covers it for free.
- The scenario rules live in the feature lead's skill reference (`feature-file.md`, scenario setup) in `packages/skills`.
- Switching scenario, or Restart, must still load a fresh entry.
- This changes the drive itself, and a normal drive of runcastle runs the installed version; hand-start this branch's server to try it.

## Open

- Whether "open in a new tab" should open the current page or say it starts over.

## Ordering

Nothing waits on it and it waits on nothing.

Involve me in: Result only

## Decisions

Check first: 4, 5, 6

### 1. The drive's frame stays alive while the drive runs
**Decision:** The drive's app keeps running, hidden, while the human is on any other page: the feature's chat, another feature, the project home, another project. Coming back puts the same live page back, with no reload. Every project gets this.
**Why:** The human's words ("Do it"). The cost they accepted: one hidden app running in the background, only while a drive is up.

### 2. Reload never replays the scenario's start
**Decision:** Reload must not load the scenario's start address again; if reloading the page the human is on is impossible across origins, the button becomes "Restart scenario" and runs the scenario again for a fresh login link.
**Why:** The human's words, with this fallback agreed in advance.

### 3. The scenario rule about login links
**Decision:** One line in the scenario rules: a login link a scenario prints must keep working for the whole drive.
**Why:** The human's words.

### 4. On a scenario, Reload is "Restart scenario"
**Decision:** Reloading the page the human is on cannot be done: runcastle cannot read or reload a page on the app's own address from its page (the browser forbids it, and runcastle does not proxy the app). So, as decision 2 allows, when the drive shows a scenario the button is "Restart scenario": it runs that scenario again, and the frame loads its fresh start. With no scenario (Blank app, an agent driving, the design view) the button stays "Reload" and loads the app's plain address, as today; there is no login link to use up there.
**Why:** The only ways to reload the current page need the app's own cooperation (a script in every project's app) or a proxy in front of it; both are much bigger than this feature.
**Decided without you.** Alternative: ask every project's app to report its address to runcastle, so Reload could reload the current page.

### 5. Open in a new tab opens the scenario's start, and says so
**Decision:** On a scenario, the new-tab button reads "Open the scenario’s start in a new tab". It opens the scenario's start, signed in through its login link, which works there because of the rule in decision 3. The current page cannot be opened, for the same reason as in decision 4.
**Why:** It answers the brief's open question with the only honest option.
**Decided without you.** Alternative: run the scenario again and open its fresh start, which would also reset the frame.

### 6. Chromium browsers keep the frame; others reload as today
**Decision:** The frame is kept by moving the live page between the drive page and a hidden parking spot, which only Chromium browsers (Chrome, Edge) can do without reloading it. In a browser without that ability (Safari today), coming back reloads the start as it does now.
**Why:** Runcastle's drive already leans on Chromium (Select area is Chromium-only). This keeps the frame in its real place on the page, so nothing floats over the app.
**Decided without you.** Alternative: float one frame above the whole app and line it up over the drive page; it works in every browser but can sit over menus and other layers.

### 7. The drive page keeps its own choices too
**Decision:** Blank app, the App | API view, and a hidden scenario hint stay as the human left them when they come back, for as long as runcastle's page is open.
**Why:** Without this, coming back from Blank app would switch to the scenario's start and replay its login link.
**Decided without you.** Alternative: reset them on return, as today.

## Build notes

The frame becomes a page-wide store of live iframes, one per project drive, created by the code, not by React. The drive panel lends its stage a slot; on mount the iframe is moved into the slot with the browser's state-keeping move (`moveBefore`), and on unmount it is moved to a hidden parking spot at the end of the page. A frame is replaced only when what it shows changes: the drive's address or branch, the scenario landing, Blank app, or a Reload. A small watcher above every project drops a parked frame once its project's drive ends or moves. The design view keeps a frame of its own that dies with the panel, as today.

Restart scenario reruns the landed scenario through the same call as picking it in the scenario menu. Blank app, App | API and the hint's ✕ move to a store keyed by project.

The scenario rule lands in the feature lead's scenario setup page and in the Scenarios worker's prompt: the login token must keep working for the whole drive, not just once.

Tests: unit tests on the frame store (kept across unmount, replaced on a new landing, dropped when the drive ends) and on the panel's Restart scenario and new-tab label, in happy-dom. A browser check by hand-starting this branch's server: open a drive, click around, leave, come back.

Left out: the floating-frame fallback for Safari; any change to the other project's scenario.

## Review summary

- Shipped: 2026-11-24
- 4 commits · 12 files

### Review · drive review

- Outcome: handed-back

- **The used-up login link itself could not be reproduced by driving: no driven project has sign-in** (observation, low) — open
- **The App | API view and the hidden hint were not driven; only Blank app was checked in the browser** (observation, low) — open
