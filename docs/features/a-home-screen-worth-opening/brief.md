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

## Decisions

Check first: 6, 10, 7, 15

### 1. A dot field that answers the cursor
**Decision:** A field of dots fills the background of this screen and reacts to the cursor. Two or three different behaviours are built as live designs; the human picks by moving their mouse over them. It stops when the tab is hidden, stays still for people who turned motion off in their system settings, and never makes typing lag.
**Why:** The human's request: "some cool dot animation that's affected by the cursor. Go crazy with it."

### 2. Quick access, five groups at most
**Decision:** Each group shows only when it has something: "Needs you" (what waits on the human's answer); "Ready for you" (features ready to test drive or merge); "Recent epics" (the last few epics the human wrote in); "Ready to start" (parked drafts); "Open notes" (decision 16). Every item is one click to the thing itself.
**Why:** The human: "add some actually useful things on it for quick access". Not a dashboard: empty groups vanish. The notes became their own group on the human's word (2026-11-27).

### 3. The screen becomes the project's home
**Decision:** It is what the human sees when they open a project, not only after clicking New.
**Why:** Agreed with the brief ("yes to all five").

### 4. One composer, no choices
**Decision:** One composer with no routing choices on it. The model picker and the branch line stay.
**Why:** Routing belongs to "New work finds its own home".

### 5. On a phone the dots drift and react to touch
**Decision:** With no cursor, the dots drift on their own and answer a touch.
**Why:** Agreed with the brief; the details are the design's.

### 6. Opening a project lands on its home, phone included
**Decision:** Today, opening a project on a computer brings back the last feature or chat that was open there, or, the first time, jumps to the most urgent feature; a phone lands on the feature list. Now, opening a project with no address of its own (from the projects page, the project switcher, or starting runcastle) lands on the home, on a computer and a phone alike. An address that names a place (a reload, a link, the back button) still opens that place. "New" in the sidebar and the Ask box keep opening this same screen. A project nobody has started yet still opens on "Start the project", as today.
**Why:** The brief asks for the project's home; restoring the last place would mean the home is rarely seen. Chosen over keeping the restore and adding the home only for a first visit.
**Decided without you.** Alternative: keep restoring the last place, and keep the phone on its feature list.

### 7. The composer sits in the middle of the home, quick access under it
**Decision:** On the home the composer moves up under the heading, in the middle of the screen, with the quick access groups below it. The dots fill the whole content panel behind them (not the sidebar). When the first message is sent, the dots fade out and the screen becomes the chat, with the composer back at the bottom.
**Why:** The home is a place to start and to jump from, like a search page; a composer pinned to the foot of an empty screen reads as a chat nobody started. Chosen over keeping today's layout (heading high, composer at the foot) with the groups in between.
**Decided without you.** Alternative: keep the composer at the bottom and put the groups between it and the heading.

### 8. Three dot behaviours to pick from, all of them quiet
**Decision:** One design carries three behaviours, switched from its Tweaks menu: "Ripple" (dots around the cursor swell and light up, and a click sends a ring outward), "Part" (dots slide away from the cursor and spring back once it passes), and "Current" (the dots drift in a slow flowing pattern that the cursor stirs). Only the one the human picks ships. The dots are small and faint, fainter still on a phone, and never show over the composer or the quick access: those are solid.
**Why:** The brief asks for two or three behaviours. The human on the first design (2026-11-27): "The dots should be much more subtle and smaller. They also shouldn't be on top of the items. Especially on the phone, the dots should be a lot more subtle".

### 9. The groups' names and order
**Decision:** "Needs you", "Ready for you", "Recent epics", "Ready to start", "Open notes", in that order: what blocks work first, what can be tried next, then where to carry on, then what could start, then what is still unsorted. "Recent epics" was "Pick up"; the human asked what that meant (2026-11-27), so it was renamed.
**Why:** The order follows urgency; a name the human has to ask about is the wrong name.
**Decided without you** (the new name and the order). Alternative: "Ready for you" first, since testing is often the quickest win.

### 10. "Needs you" includes epic chats that wait on you
**Decision:** "Needs you" lists every place whose agent waits on the human's answer: features, epic chats, and a New chat whose routing card waits. Features that are only ready to test go to "Ready for you" instead.
**Why:** An epic chat waiting on an answer blocks work just as a feature does, and the home is where the human looks for it. Chosen over features only, the brief's literal wording.
**Decided without you.** Alternative: features only.

### 11. One ruled panel, three rows a group
**Decision:** The groups sit in one solid, bordered panel, divided by thin lines into a cell per group: two columns on a computer, one on a phone, the open notes across the full width at the bottom. A cell's head has the group's name, how many it holds, and "View all" when there are more than the three rows shown (it opens the All features page, All epics, or the Notes inbox). A row is one line: its mark, its title, and at the right end, quieter, what it waits on ("Design to approve") or how long ago. A row under "Needs you" opens the exact chat that waits (a worker's, when it is a worker).
**Why:** The human on the first design (2026-11-27): the sections "Need more structure, they feel floating and cluttered." The brief caps groups at three or four rows.

### 12. What "Recent epics" and "Ready to start" hold
**Decision:** "Recent epics" is the three epics the human wrote in most recently, leaving out any already under "Needs you", archived epics, and New chats. "Ready to start" is drafts that could start now: those marked up next first, then the most recently touched parked drafts. Drafts still blocked on another feature are left out. A row there opens the draft's page, where Start is.
**Why:** An item shows once, in its most urgent group. The sidebar already says "Ready to start" for a draft whose dependencies have shipped; leaving blocked drafts out keeps the two meanings the same.
**Decided without you.** Alternative: "Recent epics" by the agent's latest activity rather than the human's.

### 13. A project with nothing in it
**Decision:** With every group empty, the home is the dots, the heading and the composer, nothing else: no empty-group messages.
**Why:** The brief: empty groups vanish.
**Decided without you.** Alternative: a one-line hint where the groups would be.

### 14. The heading stands alone
**Decision:** The home's heading is "What are we building?" in larger type, with no icon tile above it and no line under it.
**Why:** The human on the first design (2026-11-27): "This squarish background with an icon is an AI slop indicator. Make it look more professional. Remove the "Say what you.." subtitle".

### 15. The phone home
**Decision:** On a phone the heading sits near the top, the quick access groups follow, and the composer stays at the foot of the screen where the thumb is. The dots drift slowly on their own and a touch sends a ripple through them, whichever behaviour is picked for the computer.
**Why:** On a phone the keyboard rises from the foot; a composer in the middle would jump when it opens.
**Decided without you.** Alternative: the computer's layout, composer in the middle.

### 16. Open notes, with Triage
**Decision:** The home shows the three newest open notes (a note is a thought the human jotted down for later), each with its age, under "Open notes". The group's head has a "Triage" button, which starts the chat that sorts the open notes into work, and "View all", which opens the Notes inbox. A note's row opens the inbox too.
**Why:** The human (2026-11-27): "I would like to have a section showing some of the notes along with a triage button."

## Build notes

- **Design waiting:** `apps/web/preview/home.html` (states: everything waiting, two groups, nothing waiting, phone; Tweaks: Dots Ripple / Part / Current). Its files stay uncommitted until the human approves: the dot field (`components/project/DotField.tsx`), the groups (`components/project/HomeQuickAccess.tsx`, `lib/home-groups.ts`), the home layout in the chat thread (`ChatThread` `home` prop, passed through `ThreadColumn` and `ProjectChat`), and the wiring in `ProjectWorkspace` / `ProjectShell`.
- **After approval:** hardcode the picked behaviour and drop the design seam (`DotBehaviourContext`) and the unpicked branches in the canvas loop. Fade the dots out on the first message (today they drop at once).
- **The landing change (decision 6)** is not in the design: `ProjectShell`'s arrival logic and `orchestratorLanding` in `lib/sidebar-threads.tsx` must open the home when the address names no place, phone included, and keep "Start the project" for an unstarted project.
- **Tests:** tier 1 for `homeGroups` (each group's rules, one place per item, the 3-row cap and "N more", empty groups gone); tier 2 for the landing (no address → home on computer and phone; an address → that place; unstarted → Start the project) and a row opening the right place. `test/ask-new.test.tsx` reads the old heading line and needs the new one.
- **Left out:** the sidebar, routing, and any per-group settings.
- **Who builds:** me alone; it is one screen and its wiring. Then one review round.
