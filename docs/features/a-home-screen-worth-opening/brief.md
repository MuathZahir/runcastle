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

### 2. Quick access: two groups
**Decision:** Two groups, each shown only when it has something: "Waiting on you" (what waits on the human's answer, then features ready to test drive or merge) and "Open notes" (decision 16). Every item is one click to the thing itself. The first design had five groups ("Needs you", "Ready for you", "Recent epics", "Ready to start", "Open notes"); "Recent epics" and "Ready to start" were cut, since the sidebar already lists epics and drafts.
**Why:** The human on the second design (2026-11-27): "There's a lot of clutter at the bottom. I want it to be cleaner than this", "Not sure what we should remove or move".
**Decided without you** (which groups went). Alternative: keep "Recent epics" as a third group.

### 3. The screen becomes the project's home
**Decision:** It is what the human sees when they open a project, not only after clicking New.
**Why:** Agreed with the brief ("yes to all five").

### 4. One composer, no choices
**Decision:** One composer with no routing choices on it. The model picker and the branch line stay.
**Why:** Routing belongs to "New work finds its own home".

### 5. On a phone the dots drift and react to touch
**Decision:** With no cursor, the dots drift on their own and answer a touch.
**Why:** Agreed with the brief; the details are the design's.

### 6. Opening a project on a computer lands on its home
**Decision:** Before, opening a project on a computer brought back the last feature or chat that was open there, or, the first time, jumped to the most urgent feature. Now, opening a project with no address of its own (from the projects page, the project switcher, or starting runcastle) lands on the home. An address that names a place (a reload, a link, the back button) still opens that place. The home's own address is the chat page with no chat named, so a reload of the home, or Back to it, shows the home again. "New" in the sidebar and the Ask box keep opening this same screen. A project nobody has started yet still opens on "Start the project". A phone still lands on its feature list: that list is the phone's only navigation, and its Ask box opens the home.
**Why:** The brief asks for the project's home; restoring the last place would mean the home is rarely seen. The phone was first planned to land on the home too; it was taken back during the build, since the home would hide the list behind a Back.
**Decided without you.** Alternative: keep restoring the last place on a computer; or land the phone on the home as well.

### 7. The composer sits in the middle of the home, quick access under it
**Decision:** On the home the composer moves up under the heading, in the middle of the screen, with the quick access groups below it. The dots fill the whole content panel behind them (not the sidebar). When the first message is sent, the dots fade out and the screen becomes the chat, with the composer back at the bottom.
**Why:** The home is a place to start and to jump from, like a search page; a composer pinned to the foot of an empty screen reads as a chat nobody started. Chosen over keeping today's layout (heading high, composer at the foot) with the groups in between.
**Decided without you.** Alternative: keep the composer at the bottom and put the groups between it and the heading.

### 8. The dots ripple, quietly
**Decision:** Dots around the cursor swell and light up, and a click sends a ring outward ("Ripple"). The human picked it over "Part" and "Current" by approving the design (2026-11-27). The dots are small and faint, fainter still on a phone, and never show over the composer or the quick access: those are solid.
**Why:** The human on the first design (2026-11-27): "The dots should be much more subtle and smaller. They also shouldn't be on top of the items. Especially on the phone, the dots should be a lot more subtle".

### 9. The groups' names and order
**Decision:** "Waiting on you", then "Open notes". Inside "Waiting on you", what waits on an answer comes before what is ready to try; each row's mark and the reason at its end say which it is.
**Why:** What blocks work comes first. The earlier name "Pick up" was dropped after the human asked what it meant.
**Decided without you.** Alternative: keep "Needs you" and "Ready for you" as two groups.

### 10. "Needs you" includes epic chats that wait on you
**Decision:** "Needs you" lists every place whose agent waits on the human's answer: features, epic chats, and a New chat whose routing card waits. Features that are only ready to test go to "Ready for you" instead.
**Why:** An epic chat waiting on an answer blocks work just as a feature does, and the home is where the human looks for it. Chosen over features only, the brief's literal wording.
**Decided without you.** Alternative: features only.

### 11. One panel, a few rows a group
**Decision:** The two groups sit in one solid, bordered panel with a thin line between them: side by side on a computer, stacked on a phone. "Waiting on you" shows four rows at most, "Open notes" three. A group's head has its name, and "View all" when "Waiting on you" holds more than it shows (it opens the All features page). A row is one line: its mark, its title, and at the right end, quieter, what it waits on ("Design to approve") or how long ago. A row opens the exact chat that waits (a worker's, when it is a worker).
**Why:** The human on the first design (2026-11-27): the sections "Need more structure, they feel floating and cluttered", and on the second: "I want it to be cleaner than this".

### 12. (Withdrawn) What "Recent epics" and "Ready to start" hold
**Decision:** Both groups were cut in decision 2.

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
**Decision:** The home shows the three newest open notes (a note is a thought the human jotted down for later), each with its age, under "Open notes". The group's head has a "Triage" button, which starts the chat that sorts the open notes into work. A note's row opens the Notes inbox, where all of them are; the group has no "View all" of its own, to keep the head clean.
**Why:** The human (2026-11-27): "I would like to have a section showing some of the notes along with a triage button."

## Build notes

- **Design approved** (2026-11-27, Ripple): `apps/web/preview/home.html`, committed as "design: Project home".
- **Where it lives:** the dot field (`components/project/DotField.tsx`), the groups (`components/project/HomeQuickAccess.tsx`, `lib/home-groups.ts`), the home layout and the fading backdrop in the chat thread (`ChatThread` `home` prop, passed through `ThreadColumn` and `ProjectChat`), the wiring in `ProjectWorkspace`.
- **Landing (decision 6):** `ProjectShell`'s arrival effect asks for the home (`homeRequest`) when the address names no place on a computer; `ProjectWorkspace` opens the New screen for it unless the project has no chats.
- **Tests:** `test/home-groups.test.ts`, `test/home-quick-access.test.tsx`, `test/home-landing.test.tsx`; `test/ask-new.test.tsx` reads the new heading.
- **Left out:** the sidebar, routing, and any per-group settings.
- **Who built:** the lead alone, then one review round.

## Review summary

- Shipped: 2026-11-27
- 7 commits · 17 files

### Review · drive review

- Outcome: dropped

- **The dot field never reacts to the cursor or a click in the app: its listeners sit on a pointer-events-none element** (defect, high) — fixed: 29917505: the field listens on the window. Checked with real mouse moves and a click in a browser: dots light near the cursor, settle, and a click sends a ring.
- **The home has no address of its own: reload or Back from a quick-access row shows the Epics list, not the home** (defect, medium) — fixed: 29917505: the chat page with no chat named is the home's address; a reload or Back opens the home. Covered in test/home-landing.test.tsx.
- **"Open notes" never shows "View all", even with more notes than the three it lists** (defect, low) — accepted, not fixed: On purpose: the human asked for a cleaner panel, and a note's row already opens the inbox. Decision 16's text now says so.
- **Once, opening a project by its bare address stuck on "Loading projects…" and the reload landed on an epic chat, not the home; not reproduced** (observation, low) — open
- **At rest the dot field is close to invisible on a standard (1x) screen** (observation, low) — open
- **An old empty "New chat" opened from the epics list shows the new heading without the dots or quick access** (observation, low) — open
