The human wants runcastle to feel instant ("The chats open in an instant..."). A message to a stopped agent waits for the agent to start first. This feature hides that wait behind the human's own typing, in any chat they can type in.

## Must not swallow

- The 30-minute idle stop. The human chose it ("just keep it at 30 minutes") and it stays.
- Starting an agent because a chat was opened, hovered or looked at. The human was offered that and chose typing.
- How fast a chat's content loads: that is "Chats open in an instant".
- Making a feature's first launch faster: that is "Features start faster".

## Decided with the human

- 2026-12-23, asked when a stopped agent should start again, the human answered: "When I start typing". The choices were typing, opening the chat, or sending as now.
- The 30-minute idle stop stays, as I worded it in the cut they accepted at "Result only".

## Understood

- Measured by `agents-stay-ready-longer` (closed on 2026-12-02 with no code change): first output takes 6.3 s median from a stopped agent against 3.9 s from a running one, and 41% of messages hit a stopped agent. An idle agent holds about 450 to 500 MB.
- From the same work: the Claude CLI takes about 2.0 s to its first message with the human's own tool servers and about 1.2 s without; the adapter loads in 0.4 to 0.5 s.
- The live event log for the last 21 days shows resumed agents taking 3.2 s median and 11 s at the slow end to start, from only 10 samples.
- The server machine has 11 GB of memory, about 7 GB of it available when I looked.
- What I told the human it costs: some agents start for messages that are never sent, and they stop again after 30 minutes.
- My reading, not discussed with them: an early start should send the agent nothing and use no tokens, and the chat should not look as if the agent is working.

## Open

- Whether the start can be split from the first prompt without other changes. The charter says processes "start on a prompt and stop when idle", and I did not trace that code. If this makes the charter line wrong, say so in your review package; I will update the charter.
- What to do when the model or effort changes after the early start, when a draft message is already in the box, when a usage limit is on, and in chats whose agent cannot start.
- Which part of agent start takes the time. I did not measure the split between handshake, session and settings.

## Ordering

Nothing must merge before it. "Chats open in an instant" runs alongside and may touch the same chat column.

Involve me in: Result only

## Decisions

Check first: 3, 4, 6

### 1. A stopped agent starts when the human begins typing
**Decision:** "When I start typing". Opening, hovering or looking at a chat starts nothing.
**Why:** the human chose it over opening the chat and over sending as now (2026-12-23).

### 2. The 30-minute idle stop stays
**Decision:** an agent with nothing to do still stops after 30 minutes.
**Why:** "just keep it at 30 minutes".

### 3. An agent started by typing leaves no mark until a message is sent
**Decision:** it gets no message and uses no tokens. The chat, the sidebar and the timeline look exactly as they did while it was stopped. Sending shows the same "starting" moment as today, only shorter.
**Why:** nothing has happened yet that the human needs to know about.
**Worth knowing:** nothing on screen tells you an agent is already warm. A "ready" mark was turned down as one more thing to read; the cost is that you only notice it by the faster answer.
**Decided without you.**

### 4. An agent nobody writes to stops 30 minutes after the last key
**Decision:** each bit of typing starts the 30 minutes again. When they pass, the agent stops with no line in the chat and without tidying up its conversation first (a normal idle stop may do that, and it uses tokens).
**Why:** the human's 30 minutes, applied to an agent that never got a message.
**Worth knowing:** each chat you type in and leave holds about 450 to 500 MB until then, with no limit on how many at once. A cap was turned down because it would make some chats slow again for no reason you could see.
**Decided without you.**

### 5. A draft already in the box starts nothing until the human types
**Decision:** opening a chat with an old draft starts nothing; the next key does. Emptying the box starts nothing either.
**Why:** a draft that comes back is the chat being opened, which the human turned down.
**Decided without you.**

### 6. Answering an agent's question in your own words counts as typing
**Decision:** the own-words box of a question starts the asking agent too, in its chat and in the list of waiting questions. Picking a ready-made answer does not.
**Why:** the brief says "in any chat they can type in", and an agent that asked has often stopped by the time it is answered.
**Decided without you.**

### 7. A model or effort changed after typing still applies to that message
**Decision:** the change goes to the agent that is already up. When it is a model that agent cannot switch to, it is replaced by a new one, which takes as long as today.
**Why:** the message must always run on what the picker shows.
**Decided without you.**

### 8. Where an early start would not help, typing does nothing
**Decision:** no early start while the account is known to be over its usage limit, in a chat that never had an agent (its first start is "Features start faster"), in a merged or archived feature's chats, in a completed or archived epic's chat, in a landed or dropped worker's chat, or in read-only chats. Sending there works as today.
**Why:** the message would wait or fail anyway, and typing must not bring back a finished feature's or epic's folder that was cleaned up.
**Decided without you.**

### 9. An early start that fails says nothing
**Decision:** the failure goes to the server's log and typing does not try again. Sending starts the agent as today and shows the error if there still is one.
**Why:** an error for a message the human has not sent would only interrupt their typing.
**Decided without you.**

## Build notes

- The agent host keeps agents started early apart from running ones, so everything that asks "does this agent run?" (the sidebar, the working state, workers, the usage hold) keeps answering no with no change. A real start takes over the early one when there is one.
- Starting splits in two: opening (the process, the conversation, its settings) and going live (the row, the log, the lifecycle hooks, the first prompt). An early start does only the first half. What the agent reports meanwhile is held and logged when it goes live.
- The conversation, the folder, the kind of errand and the model are checked again as a message takes the agent over; when one changed in a way the open agent cannot follow, it is dropped and a new one starts.
- When an early start fails just as a message takes it over, the message gets one ordinary start of its own, with nothing said of the first. If that fails too, the error shows and the message is kept for the next one, as for any failed start.
- An early start emits no event on purpose: nothing the UI shows has changed.
- Everything that stops an agent or removes its folder (archive, delete, merge, epic close, shutdown, editing a message) also drops an early one.
- Tested at the host with the fake agent, at the session hooks, at the router, and in the composer and question sheet.
- Measured with a real agent (Haiku, a small repository, 5 runs each, median time from send to first output): 4.3 s stopped, 1.2 s after four seconds of typing, 3.2 s after a second and a half, 1.3 s already running. The start itself is 2.5 to 3.3 s. The saving is the time spent typing, up to the whole start.
- Left out: warming first starts, a cap on early agents, any change to the idle stop.

## Review summary

- Shipped: 2026-12-23
- 12 commits · 26 files

### Review · drive review

- Outcome: handed-back

- **The charter's "processes start on a prompt" line is now out of date** (observation, low) — open
- **No scenario reaches a stopped agent with a question waiting** (observation, low) — open
- **The 30-minute stop, usage limit and finished-work chats were not driven** (observation, low) — open
