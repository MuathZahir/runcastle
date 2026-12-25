After the speed work of this epic was released (1.9.6), the human wrote: "It seems like this made everything worse... For some reason a chat is stuck for more than an hour. Opening projects sometimes takes very long (longer than usual). What's going on??" This is the urgent fix. The stuck chat comes first; if the parts turn out unequal in size, do not let the second hold up the first.

## Must not swallow

- Early start in finished chats: that is "Finished chats start early too", up next after this one.
- Other speed work, test drives, the 30-minute idle stop.
- Clearing this server's disk.

## Decided with the human

On 2026-12-25 the human accepted my pick: "Yes, start it now at Result only". What I put to them:

- The fix delivers their message anyway, and no turn may show "Working" for hours with nothing happening.
- Loading a chat stops freezing everything else.
- Slow project opening is measured first, because I could not reproduce a very long one.

## Understood (2026-12-25)

**The stuck chat** (thread `sess_pYpP4Rx_dt8S`, still in the live data; read only, please)

- Its log: prompt 19:55:47, process starting, running 19:55:52.948, model, then `turn_started` with source `agent` at 19:55:53.033, then a `subagent` "completed" line for a helper from hours before. Nothing from the agent after that, and its own transcript never received the prompt.
- claude-agent-acp sends the current state of replayed subagents just after `session/load` answers (`publishCurrentSubagentStates`). `subagent_update` is in `TURN_OUTPUT`, so `onUpdate` in `threads/host.ts` opens a turn of the agent's own (`selfTurn`) when none is open. `pump` then finds a turn and leaves the queue alone. For Claude that turn ends only on a "session went idle" message, which had no reason to come.
- The gap lies between `t.state = 'running'` in `goLive` and `pump`. I reproduced the same log order by calling `onUpdate` a set number of microtasks after that line: it got stuck at 1 and 2 on today's code, and at 1 only on 3aef7d45, from before this epic. The split into `open` and `goLive` widened it. A first try, sending the note through the fake agent at 81 different delays, never hit it.
- In that reproduction, cancelling the turn delivered the queued prompt.
- Such notes landed within 3 s of a start 241 times in the logs I scanned, normally after the turn had begun. In logs touched in the last 35 days, this was the only self-started turn within 3 s of a start.
- The stall watch covers worker threads only (`stallBounds`), and `selfTurn` sets no watch, so nothing ends such a turn.

**Freezes**

- While one chat's page was read on the live server, `/health` waited as long as the read did: 448 ms for a 25.8 MB log, 669 ms for a 5.6 MB one, 93 ms for the 80.5 MB one. Second reads were mostly 10 to 55 ms, with one at 484 ms. The sizes do not explain the times, and I did not separate disk from parsing. The disk was 99% full, and other work was running for part of my session.
- Since `chats-open-in-an-instant`, resting on a row for 80 ms loads that chat's page (`prefetch-feature.ts`), so these reads now happen for chats nobody opens. 92 orchestrator and feature chats have logs over 3 MB.

**Slow project opening**

- Not reproduced and not explained. The lists I timed for all 16 projects mostly answered in under 0.4 s, worst 0.66 s. The human reaches runcastle through an SSH tunnel; I did not measure the browser.

## Open

- How to close the gap, and how to tell a turn the agent really started by itself (a background command finishing) from an old note. Real ones must keep working.
- What ends a self-started turn that goes silent, without cutting off one that is truly working.
- Whether hover loading should skip chats not in memory, or the read itself should stop blocking.
- If slow project opening stays unexplained after measuring, say so in the review package rather than guess.

## Ordering

Nothing must merge before it. `finished-chats-start-early-too` waits for it, since both change how an agent starts.

Involve me in: Result only
