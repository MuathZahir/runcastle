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

## Decisions

### 1. A finished epic counts in all four places
**Decision:** An epic that is ready to complete counts as waiting for you on the project rail, in the number in the browser tab, on the project's card on Home, and in desktop notifications. It shows the green check, or amber when something else in that project has a question. The mark leaves the rail once you open the epic, and the project you are in shows none.
**Why:** An epic finished and nothing outside its own project said so.

### 2. The offer stops counting when it no longer holds
**Decision:** "Not now", completing or archiving the epic removes it everywhere. So does a feature of the epic being in progress again, until that feature is done. An epic that also has a question you have not opened counts once, as the question.
**Why:** The Complete card is hidden while a feature is in progress, so a mark then would lead to nothing. Alternative: count every offer until it is dismissed.
**Decided without you.**

### 3. Home keeps the line until you act
**Decision:** On Home the epic is a line like a waiting feature's: its name, the green check and "Ready to complete". It opens the epic. It stays after you have opened the epic, until you complete it or say "Not now".
**Why:** Features on Home already work this way. Alternative: drop it once opened, as the rail does.
**Decided without you.**

### 4. One notification each time the mark lights up
**Decision:** An offer notifies once. The agent offering again before you have opened the epic does not notify again; offering again after you opened it, or after "Not now", does.
**Why:** The notification then matches the mark: a new one comes exactly when the mark comes back.
**Decided without you.**

### 5. Your phone is notified too
**Decision:** The same notification goes to a subscribed phone, as it does for a feature that is ready to test.
**Why:** Desktop and phone share one rule so they never disagree. Alternative: desktop only, which needs a second kind of notification.
**Decided without you.**
**Worth knowing:** A finished epic also pings your phone, not only the desktop; you had agreed to desktop, and keeping the phone out would have split a rule the two share.

## Build notes

The project overview (`feature.overview`) gains the project's standing offers, each with its chat, name and whether it is unseen; seen and busy are read by the rule every need uses. The offer stays out of the chat's own need, so the sidebar, the epic's count and what agents read do not change. The rail, tab and Home derive from the overview in the existing pure functions. The ping is a `feature.needs_you` event from the offer itself.

Left alone: the quiet alert, since an offer must not silence it when another feature has stopped; and the catch-up panel, which lists merges.

Tested at the overview and offer services, and at the web's pure functions and the Home card. A scenario holds projects where only an epic waits. The lead builds it alone; one drive review.

## Review summary

- Shipped: 2026-12-26
- 8 commits · 33 files

### Review · drive review

- Outcome: dropped

- **The desktop notification for a finished epic says "An epic’s chat", not which epic or project** (defect, medium) — fixed: Fixed in 0bb0bfea: the desktop notification's body is now the epic's name, the same name the phone uses. Covered by tests on the events router and the notification mapping.
- **No scenario reaches an epic with both a question and an offer, or an offer returning after its feature is done** (observation, low) — open
