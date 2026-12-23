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
