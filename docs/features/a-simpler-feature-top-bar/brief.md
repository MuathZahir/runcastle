## Purpose

The feature chat's top bar can show ten things at once, and the human finds it confusing and annoying to work with. This feature cuts it to five: the title, the status, one main button, Merge, and a menu.

## Must not swallow

- The review package's own content and wording ("Ready hands you what to test" owns it).
- The sidebar and the New screen (siblings own them).
- A wording sweep of the whole app. Only this bar's text is in scope.
- What "Involve me in" levels mean or how they behave; only where the control lives.

## Decided with the human

The human's own words (2026-11-22): "the top bar in features is one of the most confusing things I've ever seen and it's also pretty annoying to work with. The "Involve me in" could probably be done in a better way. For example, when the "Involve me in" is set on an epic, it sets it for all the features but I feel like this isn't very obvious to the user. I really want to simplify things considerably and remove all the extra text that serves no purpose."

They agreed ("Alright all six") to:

1. The chat name after the title goes (the "Yes. When you're done, remove all…" text). It shows only inside a worker's chat or a second chat, where it tells the human something.
2. The status becomes the dot and two or three words ("Needs you", "Ready to test"). The long reason moves to a hover tip. Clicking the status takes the human to what it refers to: the question, or the review package.
3. "Involve me in" moves into the "⋯" menu and shows the current level there.
4. On the epic's bar, "Set all" also moves into its menu, named for what it does: "Set all 4 features to…". It is a bulk edit of the epic's features, not a setting of the epic.
5. Merge stays visible but quiet. The main button stays as it is: Start test drive, with the scenario list in its arrow.
6. A wording pass over this bar: any label or sentence that does not help the human act is cut.

## Understood

- The bar is `PageTopbar` rendered from `apps/web/src/components/Workspace.tsx`; the epic's bar is in `ProjectWorkspace.tsx`; the level controls are in `involvement/Involvement.tsx`.
- The phone uses a separate bar (`PhoneChatBar`); keep it consistent.
- Read `apps/web/STYLE.md` first, and show the human designs before building.

## Open

- Whether the level needs any hint outside the menu (the human was offered a small icon as a middle ground and chose the menu).
- Where the status click lands when the package was reposted at ready by "Ready hands you what to test"; read what exists when this starts.

## Ordering

Nothing technical blocks it. It is parked until the human says go, to keep the number of design conversations at once small.

Involve me in: Designs and result

## Added by the orchestrator, 2026-11-23

"Ready hands you what to test" merged on 2026-11-23 and settles this brief's open point about where the status click lands.

- Runcastle posts the review package again each time the feature waits on the human as ready, and the earlier copy shrinks to the line "Review package · shown again below". So the "Ready to test" status should take the human to the newest full copy in the chat. It is not reposted when no review ran; then the status has no package to open.
- The drive panel now shows the running scenario's one "what to check" line in a strip above the app, and Start test drive opens the first scenario the lead listed at ready. The main button's behaviour stays as that feature left it.
- Its review left one observation open that sits near this bar: the drive toolbar cuts the scenario name to "A …" when the Notes panel is open. It is the drive's toolbar, not the feature top bar; fix it here only if the same truncation rule is involved, and say so.

Other merges since this was parked: the sidebar now lists epics only with an "All features" page ("Epics hold their own work"), and "Involve me in" still lives where it did.

## Decisions

Check first: 7, 8, 10, 11

### 1. The chat name after the title goes
**Decision:** The bar shows no chat name after the feature's title on the main chat. It shows one only when a worker's chat or a second chat is in front, where it tells the human which chat they are reading.
**Why:** The human's words: the name "serves no purpose" on the main chat.

### 2. The status is a dot and two or three words
**Decision:** The status reads "Needs you", "Ready to test", "Working", "Idle", "Merged" or "Archived". The long reason moves to a hover tip. Clicking the status takes the human to what it refers to: the question, or the review package.
**Why:** Agreed with the human ("Alright all six").

### 3. "Involve me in" lives in the "⋯" menu
**Decision:** The level picker leaves the bar and becomes the first line of the "⋯" menu, which shows the current level. There is no hint of the level outside the menu.
**Why:** Agreed with the human, who was offered a small icon on the bar as a middle ground and chose the menu.

### 4. The epic's "Set all" moves into its menu
**Decision:** The epic's bar loses its "Set all" control. Its "⋯" menu gains "Set all 4 features to…", counting the epic's features that have not shipped.
**Why:** Agreed with the human: it is a bulk edit of the epic's features, not a setting of the epic.

### 5. Merge stays visible but quiet; the main button stays
**Decision:** Merge stays on the bar as a quiet button. The main button is unchanged: Start test drive, with the scenario list in its arrow, and the other main buttons (Stop, Back to the drive) as today.
**Why:** Agreed with the human.

### 6. A wording pass over this bar
**Decision:** Any label or sentence on this bar that does not help the human act is cut.
**Why:** Agreed with the human. What the pass cut is decision 11.

### 7. The epic name before the title stays, and the panel button stays
**Decision:** The bar keeps the epic's name before the feature title (one click back to the epic) and the side-panel button at the far right (Work, Details, Design and the drive, with its dot when something new is there). They are navigation, not text, so they stay beside the five.
**Why:** Dropping the epic name leaves no way up from a feature except the sidebar, and hiding the panel button behind "⋯" would bury the Design tab, which the human opens often.
**Decided without you.** Alternative: move the panel's views into the "⋯" menu too, for exactly five things.

### 8. The level opens as a side list from its menu line
**Decision:** The "⋯" menu's first line reads "Involve me in" with the current level on its right. Hovering or clicking it opens the four levels beside the menu, each with its one-line meaning, the current one ticked. A shipped or archived feature shows the line greyed out with its level.
**Why:** A side list keeps the menu short. Listing the four levels with their meanings straight in the menu would make it twice as tall for a setting changed rarely.
**Decided without you.** Alternative: the four levels listed inside the menu itself, under an "Involve me in" heading.

### 9. The epic's menu holds Set all, and nothing new besides
**Decision:** The epic's "⋯" appears only when the epic has a feature that has not shipped. Its one line, "Set all 4 features to…", opens the four levels beside it, the line showing the level they share or "Mixed". The epic's own Close and Delete stay where they are, on the All epics list.
**Why:** Adding Close and Delete here would be new behaviour on this bar, beyond what the human asked.
**Decided without you.** Alternative: the epic's "⋯" also carries Close epic and Delete epic.

### 10. Where the status click lands
**Decision:** "Needs you" opens the chat the question waits in and scrolls to the lead's newest message there, which briefly glows. "Ready to test" scrolls to the newest full review package in the chat; with no package (no review ran), it scrolls to the lead's newest message, as Needs you does. "Working", "Idle", "Merged" and "Archived" are not clickable.
**Why:** The orchestrator's note says the package is posted again at each ready, so the newest full copy is the one to show. With no package, the lead's ready message is the next best thing to land on.
**Decided without you.** Alternative: with no package, "Ready to test" is not clickable.

### 11. What the wording pass cut
**Decision:** "Merge & ship" reads "Merge". "Offline, retrying" reads "Offline", with "The server is unreachable; retrying" as its hover tip. The status's reason ("· Expired cards: keep or hide?", "· Ready to test · Feature ready with scenarios") leaves the bar for the hover tip. "Involve me in: Designs and result" leaves the bar (decision 3). The main button's own label stays as it is (decision 5).
**Why:** Each cut piece repeats something the human can read one hover or one click away.
**Decided without you.** Alternative: keep "Merge & ship", which says merging also ships.

### 12. The phone's bar says the same short words
**Decision:** The phone's chat bar shows the same short status ("Needs you", "Ready to test") under the title, with no reason after it, and tapping the status goes where the desktop click goes. Its "⋯" sheet already holds "Involve me in" and keeps it.
**Why:** The brief asks the phone to stay consistent, and the phone has no hover, so the reason is read in the chat it opens.
**Decided without you.** Alternative: the phone keeps the reason after the status, since it has no hover tip.

### 13. "Involve me in" gets new level marks, everywhere it shows
**Decision:** The four level marks lose their tinted tiles wherever "Involve me in" appears: the feature's "⋯", a feature card's picker in the chat, the epic's "Set all", and the phone's sheet. "Nothing" reads as the powerful end: a lightning bolt. The levels' names, meanings and behaviour stay as they are. The human approved the design "Involve me in, level marks" with charge bars (one to three bars lit, climbing toward Nothing) and a charged Nothing (the bolt glows and its name is gold).
**Why:** The human's words (2026-11-27): "fix how the "involve me in" selector looks throughout the app. It looks so basic. I dont like the icons with background. It looks like AI slop... I want something more powerful. Especially with the "Nothing" option. It should appear powerful like a lightning or something."

## Build notes

The design page `apps/web/preview/simpler-top-bar.html` mounts the real bar pieces over sample data, one state per screen moment (needs-you, ready, menu, working, second-chat, merged, epic). Three shared pieces changed for it: the menu primitive gained a side-list row (`DropdownMenuSub`, `DropdownMenuSubTrigger`, `DropdownMenuSubContent`); "Involve me in" gained its two menu lines (`InvolvementMenuLine`, `SetAllMenuLine`); and the status line now shows only the dot and words, the reason as its tooltip. These stay uncommitted until the human approves the design.

The build, once approved, is the lead's alone: it is one screen's wiring, small and closely tied to the approved look. In the feature page it drops the chat name on the main chat, moves the level into "⋯" through the menu's `choices` slot, and renames Merge. The status gains a "Ready to test" label of its own (the need `declare_ready` sets), with the scenario name as its tip. Chat rows get an item id so the status click can scroll to the lead's newest message, or to the newest full review package, and make it glow briefly. On the epic's bar, "Set all" becomes the only line of a new "⋯", shown when the epic has an open feature. The phone's bar gets the same short words, and its tap goes to the same place. When the bar is narrow, the main button's scenario name truncates before the title does (the design check found the button squeezing the title to "Save…" at about 776px).

Tests: the existing top-bar tests in `apps/web/test/` (status line, header, involvement, phone chat, project workspace) are updated to the new words and places; new ones cover the status click target (question, newest full package, no package) and the epic's menu. The review drives the feature page with the "Feature ready with scenarios" and "Feature at review" scenarios, and the epic with "Epics in all states".

Left out: the drive toolbar cuts its scenario name with plain CSS ellipsis, and shares no truncation rule with this bar, so it is not fixed here. A worker's chat keeps its own bar as it is. Merge still shows on an archived feature; it is noted, not changed.

The level marks (decision 13) live in `LevelMark` and `LevelName` in `involvement/Involvement.tsx`, so every picker picks them up; the phone sheet's row label now takes a node so "Nothing" is gold there too. The old epic picker (`SetAllInvolvement`) stays only because an earlier feature's design page still mounts it.

The narrow-bar rule: the feature bar opts into `actionsGiveWay` on `PageTopbar`, so space comes first from the main button's scenario name (down to a few characters, the full name in its tip), then from the status (down to 64px), then the title. That bar drops the breadcrumb's old 60% cap, which had cut the title at 900px. Merge, Stop and Back to the drive never shrink. **Decided without you.** Alternative: the title shrinks before the status.

The drive review found the title shrinking to nothing at a 776px window with the sidebar open. Flex shrink weights could not hold the title's minimum, so the bar now steps down by its own width (a CSS container query): below 640px the epic shows only its icon, below 560px the main button drops the scenario name ("Test drive", the name still in its tip), below 480px Merge shows only its icon, and below 440px the status shows only its dot. The title always keeps about 60px of words, and a second chat's name about 40px. The names count as zero width at their smallest, so the bar's left side cannot be squeezed under those minimums, and nothing draws over anything at any width. Below about 440px of main column the bar runs past its right edge; the phone layout takes over below a 768px window, so with the default sidebar the desktop bar never gets that narrow. **Decided without you.** Alternative: hide the epic name entirely on a narrow bar.

## Review summary

- Shipped: 2026-11-27
- 10 commits · 36 files

### Review · drive review

- Outcome: handed-back

- **At a ~776px window with the sidebar open, the feature's title shrinks to nothing on the bar** (defect, medium) — fixed: f810293f: the bar steps down by its own width (epic to its icon below 640px, scenario name dropped below 560px, Merge to its icon below 480px, status to its dot below 440px), and the crumbs and status count as zero wide at their smallest, so the title keeps ~60px of words. Measured on the design page from 440 to 900px across ready, needs-you, working and second-chat: no overlap anywhere, and the reviewer's 776px-with-sidebar case (516px column) shows "Saved car…", "Ready …", Test drive, Merge.
- **"Needs you" can land the human in a worker's chat whose bar still shows the long reason inline** (observation, low) — open
