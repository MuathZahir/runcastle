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

## Decisions

Check first: 4, 5, 6

### 1. The fix delivers the message anyway
**Decision:** The human's message is delivered whatever the agent was doing, and no turn may show "Working" for hours with nothing happening.
**Why:** The human accepted this on 2026-12-25.

### 2. Loading a chat stops freezing everything else
**Decision:** While one chat's page is read, the rest of runcastle keeps answering.
**Why:** The human accepted this on 2026-12-25.

### 3. Slow opening is measured first
**Decision:** Opening and switching projects is timed in a browser before and after the change. What the timings do not explain is said, not guessed.
**Why:** The human accepted measuring first, and later added: "The project switching takes more than 2-3 seconds sometimes for some reason..."

### 4. A silent chat is stopped after 30 or 60 minutes
**Decision:** When nothing at all is heard from a chat's agent for 30 minutes, runcastle stops that turn and says so in the chat. While a command or a helper runs, it waits 60 minutes. If the agent ignores the stop, runcastle starts it again, and messages it never read are sent to the new one.
**Why:** Until now only workers had such a limit, so a chat could show "Working" for ever. Any output starts the count again, so long work that says something now and then is never cut.
**Decided without you.** Alternative: only show that the chat is quiet, and leave stopping it to you.
**Worth knowing:** a command in a chat that prints nothing for a whole hour is stopped.

### 5. Your message ends a turn the agent started by itself
**Decision:** An agent sometimes starts working by itself, for example when a background command finishes. A message you send then goes to it at once, instead of waiting for it to finish. Such a turn also ends by itself after 10 silent minutes, or 60 while one of its commands runs. Ending it does not stop the agent.
**Why:** This is where the stuck message waited. The agent takes both, one after the other.
**Decided without you.** Alternative: keep the message waiting until the agent says it is idle, with a time limit.

### 6. A project's lists come before its git details
**Decision:** Switching to a project asks for its chats and features first. The branch names, the drive scenarios and the setup check are asked for once those are in. The other projects' marks no longer hold them up either.
**Why:** The git reads take the longest and slowed the lists down, though the first screen can be drawn without them. Right after a restart, the project you opened also waited until every other project's chats were read.
**Decided without you.** Alternative: ask for everything at once, as before.

### 7. Resting on a chat still loads it
**Decision:** Pointing at a chat for a moment keeps loading it ahead of the click, also when its log is large.
**Why:** The read itself no longer holds up anything else, so there is no reason to lose the faster opening.
**Decided without you.** Alternative: skip the early load for chats not in memory.

## Build notes

**Stuck messages.** A note about a helper that already finished no longer opens a turn, and the queue is sent in the same step in which the agent goes live. A turn the agent started by itself gives way to a message. Every chat turn has a silence limit, and what the stopped process never read goes to the next one. A command that still runs when the agent's own turn gives way stays on its row as running, and the next turn's limit counts it.

**Freezes.** Logs load off the main thread in short slices before anything reads them. The chats of the project on screen load first, the other projects' one at a time behind them.

**Project switch.** Git reads wait for the lists, and the marks on the other projects travel in a request of their own. The features list no longer reads a project's whole timeline to find what only its drafts need, and what an epic has that main lacks is worked out without holding the server.

**Measured** in a browser on 2026-12-25, on a copy of the live data with 40 ms added to each request, 11 projects, before and after this feature, on a busy machine:

| | before | after |
|---|---|---|
| Switch, chats in memory: features list, median | 390-440 ms | 220-270 ms |
| Same, slowest | 820-1,035 ms | 370-480 ms |
| First open after a restart: both lists | 8.4 s and 15.0 s | 5.1 s and 5.6 s |
| Same, longest time nothing else was answered | 5.1 s and 9.6 s | 0.8 s and 1.3 s |

**Not explained.** No switch with chats in memory took the 2-3 seconds the human sees. One in the seconds after a restart does. The human's own SSH tunnel and phone were not measured.

**Tested at** the agent host with a fake agent, the log loader, and the web's request links and project page.

**Left out.** The first open after a restart still reads every chat of the project; keeping a summary of each chat on disk would end that, and is a feature of its own.

## Review summary

- Shipped: 2026-12-26
- 10 commits · 30 files

### Review · drive review

- Outcome: handed-back

- **Sending into a self-started turn makes the still-running command show as finished** (defect, low) — fixed: Fixed in d4ea493a: the row stays "Running sleep 40" with a spinner until the command ends, and the next turn's silence limit counts it. Repeated the repro in a browser with a real agent.
- **Opening an 82 MB chat still pauses other requests for up to about 1.3 s on a busy machine** (observation, low) — open
- **No scenario reaches a silent turn, so the 30/60 and 10 minute stops were not driven** (observation, low) — open
