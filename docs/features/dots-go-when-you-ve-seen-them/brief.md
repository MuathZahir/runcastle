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

## Decisions

Check first: 6, 7, 8, 11, 12

### 1. Opening the chat that needs you counts as seeing it
**Decision:** Once the human opens the chat that needs them, the dot rolled up to its epic's row and to the project in the projects sidebar goes.
**Why:** The human: "When I open the chat, the dot should disappear (the dot on the mini projects sidebar and the dot on the epic)."

### 2. The feature's own dot, once seen: three designs to compare
**Decision:** The design page shows the three side by side on a Tweaks switch: the dot stays, it turns gray, it goes. The human picks.
**Why:** The human: "Maybe we just keep the dot on the feature itself or maybe make it gray (or remove it too). Not sure, we can test different designs."

### 3. Epics use dots too
**Decision:** An epic whose own chat needs you shows the same small dot a feature row does, at the end of its name, in place of the chat icon.
**Why:** The human: "I want to also use dots for the epics. I feel like it's inconsistent. I wouldn't always notice the chat icon that appears."

### 4. Working hides the dot; it comes back if still open
**Decision:** While an agent's turn runs, its row shows working, not the dot. When the turn ends, the dot comes back if the question is still open. The question is never cleared just because a turn started.
**Why:** Agreed with the human in the orchestrator's chat.

### 5. "Seen" is stored by the server, per chat
**Decision:** The server remembers when the human last had each chat on screen. A wait counts as seen once its chat was opened after the wait began, so a newer wait shows its dot again, and opening a chat on the phone clears the desktop's dots too.
**Why:** It follows the human, not the device, and needs no new kind of mark.
**Decided without you.** Alternative: remember it in each browser, so each device clears its own dots.

### 6. What counts as "opening"
**Decision:** A chat is seen when it is on screen in a browser tab you are looking at. A chat already on screen when its wait arrives counts as seen at once, so the chat you are reading never grows a dot. A tab in the background sees nothing until you switch to it.
**Why:** That is when you have actually seen the question.
**Decided without you.** Alternative: only a click on the row counts, so a wait arriving in the open chat still dots it.

### 7. Question boxes go on open like any other wait
**Decision:** A question box waiting on a click loses its rolled-up dots on open, the same as a plain question in words. (Permission prompts no longer reach the human at all, so they need no rule.)
**Why:** Your words were general, and an agent waiting on a typed answer is just as blocked as one waiting on a click. One rule is easier to trust.
**Decided without you.** Alternative: the orchestrator's suggestion, keep the dot on a question box until it is answered.

### 8. The epic's own dot follows your pick for the feature's dot
**Decision:** Once you open an epic's chat, its own dot does what you pick for a feature's own dot in 2 (stays, gray, or goes). What the epic shows for its features (the count of features that need you) counts only ones you have not seen, and goes when none are left.
**Why:** An epic's chat is "the chat itself", like a feature's, so the two should behave the same.
**Decided without you.** Alternative: an epic's own dot always goes on open, whatever the feature's dot does.

### 9. Opening never reorders the sidebar
**Decision:** A seen row keeps its place (needs-you rows still sort first); only its marks change.
**Why:** Rows jumping away as you click them is disorienting.
**Decided without you.** Alternative: a seen row sorts with the idle ones.

### 10. A worker's question is seen by opening that worker's chat
**Decision:** Each worker's wait is seen when its own chat is opened (clicking a feature row whose need is a worker's already opens that worker). The feature's row shows the dot while any of its chats has a wait you have not seen.
**Why:** That chat is where the question is.
**Decided without you.** Alternative: opening the feature's lead chat also counts its workers' waits as seen.

### 11. The projects sidebar also lights for an epic's own question
**Decision:** A project's dot in the projects sidebar shows when any of its chats has a wait you have not seen, an epic's own chat included. Today it lights only for features. The browser tab's title count follows the same rule.
**Why:** Epics are getting the same dot as features (3), so they should roll up the same way.
**Decided without you.** Alternative: leave the projects sidebar counting features only.

### 12. "Working" means the chat that waits is working
**Decision:** A dot hides only while the chat holding the question has a turn running. A feature whose lead waits on you while one of its workers works still shows the dot. A worker's row follows the same rule: needs you, unless its own turn runs.
**Why:** The lead's question is still unanswered and nobody else will answer it.
**Decided without you.** Alternative: any agent working in the feature hides the dot.

### 13. "Ready to test", once seen
**Decision:** The row has no status words today, so a seen "ready to test" still says so in its hover line and in the feature's header. Nothing new is added to the row.
**Why:** Adding words to rows is sidebar redesign, which the brief keeps out.
**Decided without you.** Alternative: a small play mark on a seen ready-to-test row.

### 14. What stays as it is
**Decision:** Phone pings when a wait is set are unchanged. Runcastle's ten-minute "nothing is moving" alert still counts a seen wait as waiting on you, so seeing a question never sets off that alert.
**Why:** The brief keeps both.
**Decided without you.** Alternative: none worth weighing.

### 15. A seen dot turns gray
**Decision:** Once you open the chat, its own dot (on a feature row or an epic's head) turns a quiet gray and stays until the question closes. Its title goes back to normal weight.
**Why:** The human approved the design with "Seen dot = gray", over "stays" and "goes".

## Build notes

**Seen.** One new column on a chat's session row: when the human last had it on screen. The web tells the server through a new "seen" call whenever the chat on screen changes, the tab becomes visible, or a wait arrives in the chat already open. The server stamps the time and emits an event so every device refetches. A need carries two new flags the sidebar reads: `seen` (the chat was opened after the need began) and `busy` (its own chat has a turn running). `designs.seenAt` and its `design.seen` call are the pattern to copy.

**What does not change.** The stored wait, who sets or clears it, quiet-watch, need-watch pings and their keys all keep reading the need as today. The flags only change what the web draws. Quiet-watch therefore still counts a seen wait as one waiting on the human.

**Rollups.** A feature's need prefers its newest unseen wait. It is `seen` only when every wait in the feature is seen, and `busy` only when the chat holding it has a turn running. The epic's count, the projects rail and the tab title count only unseen, not-busy needs. The projects overview gains epic chats' own waits. A worker's shown status reads working before needs-you while its turn runs.

**Sidebar.** The approved design page `apps/web/preview/seen-dots` drives the real sidebar components. The feature-row and epic-head dot share one component, gray once seen (decision 15).

**Tests.** Server: the feature-need, thread-router and quiet-watch suites (a seen wait still counts there). Web: the sidebar-row, epics and project-rail suites. One scenario shows a project where an epic chat, a feature and a quick feature each wait on you, one of them already seen.

**Who builds.** I build it alone, in this folder, since it is a few small connected changes. One drive review follows.

**Left out.** A sibling plan, [Questions arrive while the agent works](feature:questions-arrive-while-the-agent-works), wants a chat to show it needs you while its agent keeps working. That clashes with decision 4 and is for that feature to settle.

## Review summary

- Shipped: 2026-12-04
- 8 commits · 40 files

### Review · drive review

- Outcome: dropped

- **A question runcastle raises on a chat already open and idle is not marked seen, so the chat you are reading grows a dot** (defect, low) — fixed: ebe94f73: a small live query (thread.need) gives the chat's need start; the open chat re-sends seen whenever it moves, so a quiet alert or failed wake on the chat being read is marked seen at once. Typecheck and full suite green.
- **"Working hides the dot" was not driven: it needs a live agent turn on a chat that waits** (observation, low) — open
