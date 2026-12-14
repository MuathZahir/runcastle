## Purpose

Parked features are hard to find and lose their context. The human's words:

> "Right now, if I complete an epic that still has parked features, it's annoying to find them. I have to go to quick features and click backlog. [...] I want to organize all this mess so everything is simple to access and the backlog features aren't this hidden"

> "I feel like we need a better way to deal with backlog features. Because many backlog features would usually have been part of one epic, if they're now in the backlog separated, it wouldn't make much sense."

## Decided with the human (2026-12-11 to 2026-12-14, in the epic's chat)

- **Shape:** fix things in place. No new page that merges All features and All epics.
- **Sidebar:** one Backlog row with a count, always visible, on the phone too. One click opens the backlog. Chosen over listing the parked features in the sidebar itself.
- **Link:** a parked feature remembers the epic it came from, even when it was parked as a quick feature.
- **Grouping:** the backlog groups features under those epics, completed ones included. Each group shows the epic's name and opens its chat. Features with no known epic go in a "No epic" group at the bottom.
- **Starting** a parked feature works as it does today.
- **The epic's sidebar card** stays as it is.

The human was also told that the existing unlinked features would be reconnected to their epics, and did not object. It was in the split they agreed to start.

**Who sees it:** every runcastle user, on desktop and phone.

## Understood (from reading the code and this machine's data; check it)

- The backlog is the Backlog shelf of `apps/web/src/components/project/AllFeaturesPage.tsx`, grouped by when a feature last moved. `shelfOf` and `isParked` decide what is parked. The sidebar reaches the page through the "Quick features" heading, and through "N more in All features" on an epic's card.
- A feature belongs to an epic through `features.chatId`. Completing an epic does not clear it. Starting a draft of a completed epic reopens the epic (`reopenIfClosed` in `packages/server/src/services/epic-close.ts`).
- `toolCreateFeature` in `packages/server/src/mcp/server.ts` covers three cases:
  - A lead's draft joins the lead's epic, unless it is `quick`.
  - An epic's own quick feature records only `startedInThreadId`.
  - A lead's quick draft records no origin at all.
- On 2026-12-14, 29 of this project's 30 parked features had neither `chatId` nor `startedInThreadId`. All 29 were created by feature leads.
- Most of those 29 date from before December. Two are from 2026-12-10, after the code above was on main: `typecheck-the-ping-worker` and `the-thread-s-copy-and-branch-tests-pass-again`. The cause is not known. They may have been parked as quick, or the installed version may have been older. Find out before building, because the same gap may still be open.
- The origin can be recovered from the chat logs at `~/.runcastle/sessions/<session id>/thread.jsonl`. The `create_feature` call's result holds the new feature's id, and that session's feature gives the epic. This found the creating chat for all 29, and an epic for 28 of them. The exception is `no-tooltips-after-a-tap-on-the-phone`, whose source feature has no epic.

## Open

- Whether the remembered epic is full membership (`chatId`) or only an origin. Membership changes which branch a draft is cut from and reopens a completed epic on start. The human was told starting would work as it does today, so an origin-only link looks safer for quick and reconnected features.
- How reconnecting runs for every user: a one-off step at upgrade, or something else. It must be safe to run twice, never overwrite an existing link, and cope with missing logs.
- How the Backlog row, the "Quick features" heading and "N more in All features" fit together without three doors that look alike.
- The order of the groups, and of the features inside one. The look is the human's to approve.

## Must not swallow

- A list of features on an epic's own page: that is "An epic's page lists its features".
- Search, and the phone's search button: that is "Search finds epics, and works on the phone".
- Archiving or rewriting any parked feature. The human is archiving 21 finished or replaced ones by hand.
- What Complete or "Merge to main" does.

## Ordering

Independent. It runs beside the two features named above. All three show a feature with its epic, so reuse the existing row and epic glyph rather than restyling them. The search feature also touches the phone's list head.

Involve me in: Designs and result

## Decisions

Planned on 2026-12-14 with nobody present. The ones marked `**Decided without you.**` are the lead's own picks, open to change.

Check first: 1, 3, 2

### 1. A remembered epic is a note of where a feature came from, not membership
**Decision:** A feature parked as quick, or reconnected from the old chats, is grouped under its epic in the backlog. Everything else about it stays as it is today: it starts off main as a quick feature, starting it does not reopen a completed epic, and it does not join the epic's sidebar card. A feature that already belongs to an epic keeps belonging to it.
**Why:** The human was told starting a parked feature would work as it does today. Full membership would change the branch it starts from, reopen completed epics, and stop an epic from being completed while one of these is in motion.
**Decided without you.**

### 2. The Backlog row is pinned at the bottom of the sidebar
**Decision:** It sits below the scrolling list of epics and quick features, above the running drives and the settings line; on the phone, above the Notifications row. It never scrolls away. With nothing parked the row stays and shows no number.
**Why:** The human asked for a row that is always visible. At the end of the list it would scroll off, and at the top it would push down the work in motion, which is what the sidebar is for.
**Decided without you.**

### 3. The "Quick features" heading opens the shipped features, since the backlog now has its own row
**Decision:** The heading still opens the All features page, now on its Shipped tab. The Backlog row lights only on the Backlog tab, the heading on the other two. "N more in All features" on an epic's card stays, and opens the backlog narrowed to that epic as it does today.
**Why:** Otherwise two things in the same sidebar would open exactly the same screen, and both would light up.
**Decided without you.**

### 4. Epics with the most recently touched parked work come first
**Decision:** Groups are ordered by their newest parked feature, and features inside a group newest first. "No epic" is always last. A completed epic keeps its place in that order, with a greyed icon and the word "Completed". The filter matches a feature's title or an epic's name.
**Why:** It is the order the page has today, so what someone just parked is at the top. Sorting completed epics to the bottom would hide the features the human said are annoying to find.
**Decided without you.**

### 5. Old parked features are reconnected once, by themselves, after the upgrade
**Decision:** The first time runcastle starts after the upgrade it reads its old chats in the background and writes down the epic of every feature that has none recorded. It never changes one that is already recorded, and running it twice changes nothing. A feature whose chat is gone, or came from a feature with no epic, stays under "No epic".
**Why:** Every runcastle user has this gap, and nobody should have to run anything by hand. Reading the chats takes seconds on a big install, so it must not hold up the start.
**Decided without you.**

### 6. The backlog is the Backlog tab of All features, for every user on desktop and phone
**Decision:** No new page. The sidebar has one Backlog row with a count, always visible, on the phone too. The backlog groups parked features under the epic they came from, completed ones included; the group shows the epic's name and opens its chat; "No epic" is at the bottom. The epic's sidebar card does not change.
**Why:** Decided with the human in the epic's chat, 2026-12-11 to 2026-12-14.

### 7. The epic you are in stays in the sidebar, completed or not
**Decision:** An epic with nothing in motion, a completed one included, stays in the sidebar while you are in its chat, on any of its features, or on All features narrowed to it. It leaves once you go elsewhere. A parked feature counts for the epic the backlog files it under. An archived epic stays hidden, as today.
**Why:** The human, 2026-12-14: "I would click on the epic in the completed menu, and it shows on the sidebar, as soon as I click on any of its features, the epic disappears from the sidebar and I have to go looking for it again." This replaces the rule from "Close and delete epics" that a completed epic is never in the sidebar, even in front.

## Build notes

- **Why origins were lost (checked 2026-12-14):** a draft parked as quick by a feature's lead, a worker or a side chat records nothing. The two from 2026-12-10 went that way, and the gap is still open here. The older ones predate the code that links a lead's draft to its epic.
- **Link:** reuse `startedInThreadId`, which already means "the chat this started in"; no new column. `toolCreateFeature` passes the source feature's epic, or the epic the source itself remembers. Never set when the source has no epic. `chatId` is not touched, so branches, reopening, completing and permissions stay as they are. The refusal an epic's agent gets for such a feature says "a quick feature you made"; reword it for ones a lead made.
- **Reconnecting:** one background step after boot, in the manner of `services/command-text-upgrade.ts`, with its marker written only once the work is done. It finds the `feature_acted` lines (parked or created) in each session's `thread.jsonl`, then goes session, feature, epic. Search the raw bytes before parsing (this machine has 930 logs, 1.2 GB) and yield between files. Update only features where both links are empty, and emit an event so open screens refresh. Skip copied databases. A read-only trial found 28 of this project's 29.
- **Reconnecting, as built (`services/epic-origins.ts`):** it tells each project once, not each feature: a feature's newest event is its age on the page, so a per-feature event would have made every old one look just touched. Run on a copy of this machine's data it took 9 seconds without holding up the server, and reconnected 98 of the 108 unlinked parked features across all projects. Where a side chat holds a copy of a log, the oldest chat counts as the one that made the feature.
- **Web:** the grouping rule is `backlogEpics`; the row, the two doors and the epic's name are wired in `Sidebar`, `ProjectShell` and `AllFeaturesView`.
- **Refusal:** an epic's agent asked to run one of these now hears that it came from the epic but belongs to none, and to take it first if the human asked. Before, it was told the human had to start it.
- **Cannot be seen in a drive:** the reconnecting skips copied databases, so it runs only on a real install.
- **Test seams:** the create tool per kind of source chat; the reconnect step over a temp data folder (run twice, existing link kept, missing log, source without an epic); the page's grouping in static markup; the sidebar's two doors.
- **Who builds:** the lead alone, then one review that drives the app. A scenario ships: a backlog with open epics, a completed one, and features of no epic.
- **Left out:** the phone's page title repeating under its bar, and "Blocked by …" hidden on the phone. Both are there today.

## Review summary

- Shipped: 2026-12-14
- 7 commits · 31 files

### Review · drive review

- Outcome: handed-back

- **Remembering an epic when an agent parks work, and reconnecting old features, were not seen running** (observation, medium) — open
- **Two review pictures have the wrong caption, and the walkthrough video is cut short** (observation, low) — open
- **No scenario reaches an epic card showing "N more in All features"** (observation, low) — open
