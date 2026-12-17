## Purpose

Old epics and features are hard to get back to. The human's words:

> "One annoying thing in runcastle is finding old features/epics and features in the backlog. [...] I want to organize all this mess so everything is simple to access"

Search is the quickest way to reach one thing you remember, without browsing.

## Decided with the human (2026-12-11 to 2026-12-14, in the epic's chat)

- Ctrl+K search lists epics too, each marked open or completed.
- A feature's row in the results shows which epic it belongs to.
- The phone's list gets a search icon that opens the same search.
- **Shape of the whole effort:** fix things in place, with no new page that merges All features and All epics.

**Who sees it:** every runcastle user. The first two apply wherever search opens, the third is phone only.

## Understood (from reading the code; check it)

- Search is `apps/web/src/components/CommandPalette.tsx`, with three groups: Features, Projects and Actions. Features match on slug or title over the whole list, with their state in words on the right. Epics are not in it.
- It opens from Ctrl/Cmd+K (`ProjectShell.tsx`) and from the search icon in the desktop sidebar's head.
- The phone shows `apps/web/src/components/phone/PhoneListHead.tsx` instead of that head. It has no search icon, and the palette is not available there.
- Completed epics are listed only on the All epics page (`project/ConversationsPage.tsx`), behind its Completed switch. The palette may not be given them today.

## Open

- What choosing an epic opens. Its chat is the obvious answer, completed or not.
- Whether archived epics are found, and how they are marked.
- Whether typing an epic's name also brings up its features, as the All features filter does.
- The order of the groups now that epics join them.
- How search looks on a phone, with the keyboard open and no arrow keys. The look is the human's to approve.

## Must not swallow

- The Backlog row, the grouped backlog and the link between a parked feature and its epic: that is "A backlog you can see".
- The features panel on an epic's page: that is "An epic's page lists its features".
- Searching inside chats, briefs or documents. Only names were discussed.
- Removing the progress circle from the search results: that is the parked "Drop the ticket progress ring".

## Ordering

Independent. It runs beside the two features named above. "A backlog you can see" adds a row to the same sidebar, on the phone too, so expect a small overlap there at merge. Reuse the existing epic glyph and state words.

Involve me in: Designs and result

## Decisions

Check first: 4, 6, 7

### 1. What the human settled in the epic's chat
**Decision:** Search lists epics, each marked open or completed; a feature's row shows its epic; the phone's list gets a search icon that opens the same search. Fixed in place, no new page.
**Why:** The human's own words, from `## Decided with the human`.

### 2. Choosing an epic opens its chat
**Decision:** Always its chat, whether the epic is open, completed or archived.
**Why:** The chat is the epic's page everywhere else. Chosen over opening the All epics page at that epic.
**Decided without you.**

### 3. Archived epics are found too
**Decision:** They come last among the epics and read "Archived".
**Why:** Search already finds archived features and marks them the same way. Chosen over leaving them out.
**Decided without you.**

### 4. Before you type, only open epics are listed
**Decision:** Completed and archived epics appear once something is typed.
**Why:** A project can have dozens of completed epics, which would push every feature far down. Chosen over listing them all from the start.
**Decided without you.**

### 5. An epic's name also finds its features
**Decision:** Typing an epic's name lists the epic and its features. Features whose own name matches come first.
**Why:** The All features filter already works this way. Chosen over matching a feature by its own name only.
**Decided without you.**

### 6. Epics come above features
**Decision:** The order is the open feature's actions, Epics, Features, Projects, Actions. Open epics come before completed ones, and those before archived ones.
**Why:** There are far fewer epics than features, so below them they would be out of sight. The cost is that when a word matches both, Enter opens the epic. Chosen over Features first.
**Decided without you.**

### 7. On the phone, search fills the screen
**Decision:** The field sits at the top with a way back beside it, and results scroll under it in taller rows of two lines: the name, then the epic and state. The phone's own Back closes it. Keyboard hints and the actions that only work on a computer (Settings, the sidebar, phone setup) are left out.
**Why:** With the keyboard open, half a screen is left, and a floating panel would waste it. Chosen over the desktop's floating panel made narrower.
**Decided without you.**

## Build notes

No server change: the project's chat list already returns completed and archived epics.

- **Designs:** the human approved both on 2026-12-14, the desktop panel and the phone's full screen. Their pages stay in `apps/web/preview/`.
- **Matching** is its own small module with unit tests; the palette only draws what it returns.
- **Loading:** a phone fetches search's code ahead of time and draws it at once, because iOS opens the keyboard only for a field focused during the tap. This still needs a try on a real iPhone.
- **Phone Back:** search takes one Back step. Opening a row gives that step up, so one Back returns to the list. The phone shell's tests walk it.
- **Scenario:** `epics/epics-in-all-states` now holds an archived epic too.
- **Left alone:** the "Epics" action opens the latest epic's chat, not the All epics page, as it did before.
- **Parked features:** search takes their epic from the backlog's own rule, so one that only came from an epic shows it and is found by its name. Started features go by membership. The epic page's Parked group follows the same rule (decision 10 of "An epic's page lists its features").

## Review summary

- Shipped: 2026-12-15
- 11 commits · 27 files

### Review · drive review

- Outcome: handed-back

- **On an epic's chat, search still marks the last opened feature "Current", and the epic is not marked** (observation, low) — open
- **Not verified: the on-screen keyboard opening with search on a real iPhone** (observation, low) — open
