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
