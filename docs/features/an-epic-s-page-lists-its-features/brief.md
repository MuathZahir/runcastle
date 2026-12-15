## Purpose

Finding one feature of an epic means reading through the epic's chat. The human's words:

> "If I want to find a specfific feature that was in an epic, I have to go to the epic, then look through the chat for the feature, etc.. I want to organize all this mess so everything is simple to access"

## Decided with the human (2026-12-11 to 2026-12-14, in the epic's chat)

- **What:** a features panel on the epic's page. It is a short list grouped as in progress, parked, then shipped, and each row is a link to that feature.
- **Where:** on every epic's own page, always there, completed epics included.
- **The epic's sidebar card** stays as it is.
- **Shape of the whole effort:** fix things in place, with no new page that merges All features and All epics.

The human was told the panel could start folded if it makes the page too busy. That was offered as a fallback, not decided.

**Who sees it:** every runcastle user.

## Understood (from reading the code; check it)

- An epic's page today is its chat plus a bar about merging to main (`EpicMainBar.tsx`, `project/EpicMerge.tsx`). No list of its features was found there. The cards in the chat (`chat/thread/FeatureCards.tsx`) show only what one turn did.
- The only per-epic list is the sidebar card (`SidebarEpicFeatures.tsx`). It nests features in motion, opens a drawer of up to 5 parked ones, and has an "N shipped" link to the All features page narrowed to that epic. Completed epics have no card.
- A feature belongs to an epic through `features.chatId`.
- `AllFeaturesPage.tsx` already has a one-line feature row with its state and "…" menu.

## Open

- Where the panel sits on the page, whether it starts open or folded, and how it looks on the phone. The look is the human's to approve.
- How a long shipped list is kept short. Some epics have 20 or more features.
- Where up-next, waiting and archived features go. The human named only in progress, parked and shipped.
- Whether follow-ups that only came from this epic, without belonging to it, appear under parked. "A backlog you can see" is deciding how that link is stored, so check what it settles on.

## Must not swallow

- The Backlog row, the grouped backlog and the link between a parked feature and its epic: that is "A backlog you can see".
- Search: that is "Search finds epics, and works on the phone".
- The epic's merge bar, the Complete card, and the sidebar.

## Ordering

Independent. It runs beside the two features named above. Reuse the existing feature row and state words rather than restyling them.

Involve me in: Designs and result

## Decisions

Check first: 5, 7, 10, 12. You approved the design on 2026-12-14, which settles how the panel looks.

The first design was turned down by the human (2026-12-14): "This looks SO bad.. It's so plain, so much text, where's the \"show more\", why are we showing everything, it's such a simple minded design". 8, 9 and 12 are the answer to that.

### 1. A features panel on the epic's page
**Decision:** The epic's page gets a short list of its features, grouped as in progress, parked, then shipped. Each row is a link to that feature.

### 2. On every epic's page
**Decision:** The panel is always there, on every epic's own page, completed epics included, for every runcastle user.

### 3. Everything else stays
**Decision:** The epic's sidebar card stays as it is, and no new page merges All features and All epics.

### 4. It sits in the side panel the page already has
**Decision:** Features is a tab in the epic page's right side panel, beside Notes, not a second column and not a list above the chat.
**Why:** The page keeps one side column, with the same tabs and resize as on a feature's page.
**Decided without you.**

### 5. It starts open
**Decision:** On a window wide enough to hold it beside the chat (about 1280 pixels and up, with the sidebar at its usual width), the panel is open when you arrive at any epic. In a narrower window it starts closed, because there it would cover the chat. Closing it is remembered in that browser for every epic, and the header's panel button brings it back. In a narrow window, one you opened closes again when you go to another epic.
**Why:** You asked for it to be always there, and a closed panel is easy to miss. The main alternative is starting closed.
**Decided without you.**

### 6. It starts at about a third of the page
**Decision:** The epic page's side panel keeps its own width, starting at about a third, instead of sharing the half-page width of a feature's panel. Notes opens at the same width there.
**Why:** A list of titles needs less room than a document, and the chat stays the main thing.
**Decided without you.**

### 7. Where the other states go
**Decision:** Features queued to start next, and ones paused by the usage limit, count as in progress. Drafts that are blocked or ready to start count as parked. Archived ones are not listed: a quiet "2 archived" link at the end opens them on the All features page, narrowed to this epic.
**Why:** It keeps your three groups while losing nothing. The main alternative is a fourth, archived group.
**Decided without you.**

### 8. Parked and Shipped start folded
**Decision:** What is in progress is always in full. Parked and Shipped are one line each, with their count, until you open them; with nothing in progress, the first one that has features starts open. Shipped opens on its newest five. "Show 10 more" brings ten at a time, and "Show less" goes back. Each epic's groups stay as you left them until the app is reloaded.
**Why:** You asked why everything is shown. The panel now opens on what is moving, and the rest is one click away.
**Decided without you.**

### 9. Marks instead of words
**Decision:** The panel opens with how far the epic is: "22 of 30 shipped", and one small mark per feature, on the epic's own colour. A row is a mark and a title. Only a feature that needs you, or one that cannot start, has a second line saying why; every other state is its mark, with the words on hover. Shipped rows hang on a line under "This week", "Last week" or the month, so no row repeats a date. Rows have no "…" menu.
**Why:** You found the first version plain and full of text.
**Decided without you.**

### 10. Follow-ups that only came from this epic show under Parked
**Decision:** Parked also lists the parked features that came from this epic without belonging to it, and its number counts them. They stay out of "22 of 30 shipped" and its marks. In progress, Shipped and archived hold only features that belong to the epic.
**Why:** "A backlog you can see" now stores where a parked feature came from, and the backlog files it the same way. The main alternative is leaving them out for good.
**Decided without you.**

### 11. On the phone
**Decision:** The "…" menu at the top of an epic's chat gets a Features line, with a hint such as "4 in progress · 3 parked". It opens the same list full screen, with Back to the chat. Back from a feature opened there returns to the list.
**Why:** It is how the phone already opens every other side view.
**Decided without you.**

### 12. A find field
**Decision:** From eight features up, the panel has a "Find a feature" field that looks through the titles of this epic's three groups, folded ones included.
**Why:** With Shipped folded, finding an old feature must not mean opening and reading the list. It is not the app's search, which belongs to "Search finds epics". The main alternative is leaving it out.
**Decided without you.**

### 13. The panel has no shrink button
**Decision:** The arrow that shrank the side panel to a strip is gone. The sidebar button at the top right is the one way to open and close it.
**Why:** The human (2026-12-14): "there's no reason to have a collapse (arrow to the right) and a close (the sidebar button)... Remove the collapse (shrink)".

### 14. The panel's top bar
**Decision:** The bar shows only its tabs, small and by name, with no icons and no line under them. The number of open notes is on the Notes tab, and on the sidebar button only while the panel is closed. The ✕ is gone too, since it did the same as the sidebar button. A page with one view shows its name instead of a tab. A feature's page uses the same panel, so its bar changes the same way.
**Why:** The human (2026-12-14): "The top bar of this right sidebar is pretty bad. Fix it too".
**Decided without you:** how the bar looks, and dropping the ✕.

## Build notes

- The approved design is the real screen. Its sample page is `apps/web/preview/epic-features.html`.
- No server change: the project's feature list already has every feature with its epic and status. Shipped rows are dated by last activity, as elsewhere in the app.
- What the panel lists comes from one function, so the link "A backlog you can see" stores can be added in one place.
- The epic page's panel sits beside the chat from 960px of content, where a feature's panel needs 1100px, since it starts narrower. Only a close made while there is room beside the chat is remembered.
- The Notes tab loses its doubled side padding, which was cramped at a third of the page.
- To see every state at once, run the scenario "Epic with a long list" (`.runcastle/scenarios/epics/epic-with-a-long-list.ts`).
- Already failing on the base: two tests in `thread-every-word.test.tsx`, about the chat's Copy button. Not this feature's.

## Review summary

- Shipped: 2026-12-14
- 9 commits · 31 files

### Review · drive review

- Outcome: handed-back

- **In a narrow window, a panel opened by hand stays open over the next epic's chat and hides Send** (defect, medium) — fixed: 1b76d912: in a narrow window the panel closes on going to another epic, and narrowing a wide window closes it. Confirmed on a drive at 1100px.
- **Opened shelves fold shut again after a find or after visiting a feature** (defect, low) — fixed: 1b76d912: each epic's shelves and the number of shipped rows stay as left until a reload. Confirmed on a drive after a find and after a feature visit.
- **The "cannot start" line names the blocker by its slug and is cut off before the remedy** (observation, low) — open
- **On the phone, the Back gesture from an epic's Features list leaves the epic instead of returning to its chat** (defect, medium) — fixed: 1b76d912: the phone's list has its own history entry. Back goes feature, list, chat. Confirmed on a drive at 390px, also after a reload.
