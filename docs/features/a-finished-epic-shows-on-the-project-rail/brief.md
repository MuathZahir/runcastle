The human, on 2026-12-26: "It seems like epics' states don't show up on the project rail. For example, this epic was completed (it shows the checkmark) but the checkmark didn't show on the project rail. So I didn't know it finished..."

The epic they mean had offered to complete; it was not completed yet. The check beside it in the sidebar is that offer.

## Must not swallow

- The look of the dots and marks, and what makes a feature need the human.
- The rule that a mark goes once the human has opened the thing it points at, and that the project in front shows no mark on the rail.
- When an epic's agent may offer to complete.

## Decided with the human

On 2026-12-26 I asked whether to fix it, and they chose "Yes, in all four places". What I put to them:

- An epic that is ready to complete counts as waiting for them on the project rail, in the number in the browser tab, on the project's card on Home, and in desktop notifications.
- It shows the green check, or the amber dot if something else in that project has a question.
- As with features, the mark goes from the rail once they open the epic, and the project they are in shows no mark on the rail.
- A quick feature of its own at "Result only", so it does not hold up completing the epic "Instant Runcastle".

This replaces decision 6 of `a-green-dot-when-work-is-done` ("An epic's offer to complete lights only its own mark"), which was marked "Decided without you".

## Understood (2026-12-26)

Read in the code of `epic/instant-runcastle`, not run:

- The offer is `closeOfferedAt` on the chat's row; `closeOfferStands` in `packages/server/src/threads/read.ts` says whether it still holds, and `closeOfferSeen` whether the human opened the epic since. Only `SidebarEpics.tsx` draws from them.
- The rail and the tab number come from `projectNeedsYou`, `projectAllDone` and `tabTitle` in `apps/web/src/lib/projects.ts`. For epics they know only `chatsNeedYou`, counted in `packages/server/src/services/features.ts`, and `projectAllDone` treats every one of those as a question. So an offer has to arrive as something separate, or it would show amber.
- The Home card's number (`projectStats`) counts features only, not even an epic chat's question.
- Desktop notifications poll `feature.needs_you` events (`needsYouAfter` in `services/events.ts`). `offerCloseEpic` in `services/epic-close.ts` emits only `thread.close_offered`.

## Open

- An epic's offer can be made again, or dismissed with "Not now". One offer should not notify twice, and a dismissed one should not count.
- Whether other readers of `feature.needs_you` or of "needs you" (the quiet alert in `quiet-watch.ts`, the catch-up after time away, the phone) should treat the offer as waiting too. Yours to judge; keep it to what the human agreed.

## Ordering

Waits on nothing, cut from main. `epic/instant-runcastle` is not in main yet and also changed `services/features.ts` and how the web asks for the other projects' marks, so expect a small conflict with whichever merges second.

Involve me in: Result only
