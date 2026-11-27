## Purpose

The screen shown for a new epic is a tile, a heading and a composer. The human finds it too basic for runcastle. This feature gives it a living background and makes it useful: the place the human lands, with one click to whatever needs them.

## Must not swallow

- How the first reply routes new work (lone feature, epic, or an existing epic). "New work finds its own home" owns that. This feature keeps one composer with no choices on it.
- The sidebar (siblings own it).
- A dashboard. Empty groups vanish, and each group shows three or four items at most.

## Decided with the human

The human's own words (2026-11-22): "The "What are we building?" screen when creating a new epic is WAY too basic. It doesn't fit the feel of runcastle at all. I feel like there should be some cool dot animation that's affected by the cursor. Go crazy with it. Also, maybe we can add some actually useful things on it for quick access that would make the user's life easier."

They agreed ("yes to all five") to:

1. A field of dots fills the background of this screen and reacts to the cursor. Build two or three different behaviours as live designs; the human picks by moving their mouse over them. Fixed rules: it stops when the tab is hidden, stays still for people who turned motion off in their system settings, and never makes typing lag.
2. Quick access, four groups at most, each shown only when it has something: "Needs you" (features waiting on the human's answer); "Ready for you" (features ready to test drive or merge); "Pick up" (the last few epics the human wrote in); "Ready to start" (parked drafts, plus a count of open notes). Every item is one click to the thing itself.
3. The screen becomes the project's home: what the human sees when they open a project, not only after clicking New. Confirm what opens first today before changing it.
4. One composer, no choices. The model picker and the branch line stay.
5. On a phone the dots drift on their own and react to touch; the details are left to the designs.

## Understood

- The screen is `OrchestratorOpening` in `apps/web/src/components/project/ProjectChat.tsx`. The app has no animated canvas today; the sidebar's dot texture is a static CSS mask (`SidebarBackdrop`).
- `apps/web/STYLE.md` says a global reduced-motion switch stops CSS motion, so a canvas loop must honour that setting itself. Colours come from theme tokens, in both themes.
- "Go crazy" is about the motion. The quick access stays calm.

## Open

- The dot behaviours themselves; the human picks from live designs.
- Group names and order.

## Ordering

Nothing technical blocks it. It is parked until the human says go.

Involve me in: Designs and result
