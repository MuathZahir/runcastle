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
