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
