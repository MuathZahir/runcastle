## Why

The human, 2026-12-04: "The dots showing that an epic or feature needs attention is kind of annoying. Explore making them go on open not on message. — Also: Agent sometimes starts working but dot still there (state doesnt update)".

Today each chat has one stored "needs you" mark (a wait: `sessions.waitWhy/waitSince/waitBy`, read through `threadNeed` in `packages/server/src/threads/read.ts` and `needOf` in `services/feature-need.ts`). It clears only when the human sends a message, answers an ask, presses Stop, or the agent withdraws it (`services/waits.ts`, header comment says so by design; `threads/lifecycle.ts` `humanPrompted`). Opening a chat clears nothing, and no "seen" notion exists anywhere. That rule came from the shipped feature `needs-you-is-the-agent-s-call`; this feature changes what the human sees, not who sets the mark — the agent still sets it by tool call.

The stale dot during work: every turn started by runcastle rather than the human (epic notifier on a feature merge, `orchestrator-notify.ts`; a lead's handback, `lead-handback.ts`; lead delivery; worker nudges; restart wakes) leaves the wait set, and the sidebar ranks needs-you above working (`apps/web/src/lib/feature-ui/sidebar.ts` `triageOf`, `SidebarParts.tsx` `thread.need ? 'waiting' : thread.state`). So a busy chat keeps its dot.

## Decided with the human

- **Opening the chat that needs you counts as seeing it.** In their words: "When I open the chat, the dot should disappear (the dot on the mini projects sidebar and the dot on the epic)." So the dot rolled up to the epic's row and to the project in the small projects sidebar goes once the human opens the chat that needs them.
- **The feature's own dot: test designs.** "Maybe we just keep the dot on the feature itself or maybe make it gray (or remove it too). Not sure, we can test different designs." Show them the three: it stays, it turns gray, it goes. They pick.
- **Epics use dots too.** "I want to also use dots for the epics. I feel like it's inconsistent. I wouldn't always notice the chat icon that appears." An epic that needs you shows the same dot a feature does, in place of the chat icon it shows today.
- **Working hides the dot; it comes back if still open.** The human agreed: while an agent's turn runs, its row shows "working", not the dot. When the turn ends, the dot comes back if the question is still open (the agent did not withdraw it). The question is never cleared silently just because a turn started.
- Who: the human, in the sidebar (epic rows, feature rows, the projects rail), on desktop and phone.

## Understood

- "Seen" is the human's, not the device's: opening a chat on the phone clears the dots on the desktop too, so it is stored by the server. (Orchestrator's call below the three; correct it if the grill finds better.)
- A permission prompt or a question box waiting on a click is a real blocker: the orchestrator recommended these keep their dot until clicked; the human did not object. Confirm in the grill.
- "Ready to test" losing its dot on open should still read "ready to test" on the row as plain status.
- A new wait raised after the human has seen the old one is new: it shows the dot again.
- Runcastle's own backstop stays: when nothing has run for ten minutes and nothing waits on the human, it raises one "needs you" on the orchestrator (`services/quiet-watch.ts`). Check that "seen" does not silence it wrongly.
- Phone pings when a wait is set are unchanged.

## Open

- Whether the epic chat's dot also goes stale in the browser: wait set/clear emit `session.waiting` / `session.wait_cleared`, but the explorer could not confirm the thread list behind an epic's `need` refetches on them (`apps/web/src/lib/live-scope.ts`, `live.ts` `invalidateThreadLists`). Verify, fix if so.
- What "open" means exactly (chat on screen with the tab visible; a chat already on screen when a wait arrives).
- How workers' waits roll up to their feature once seen.

## Must not swallow

- Who sets "needs you" stays the agent's tool call; no new need kinds.
- No unread/new-message dot for ordinary messages — only needs-you.
- Other sidebar redesign beyond the dots.

## Ordering

Nothing waits on it, and it waits on nothing.

Involve me in: Designs and result
