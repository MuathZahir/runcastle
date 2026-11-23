## Purpose

A project note from the human: "The design server didn't start. The design server exited. Its output ended: error when starting dev server: Error: Port 32076 is already in use". It came from another project's feature (a Vite frontend, on Windows). The design server is the project's own frontend dev server that runcastle starts so an agent can render a screen with fake data. Every runcastle user can hit this, so it needs fixing before publishing.

## Must not swallow

- How the test drive's dev server gets its port.
- Anything else about design mode.

## Decided with the human

The human agreed to fix this as a small feature at the "Result only" level (2026-11-23, "Go for it" to the cut).

## Understood

- Not verified at the code level. Start by finding how the design server's port is chosen and why a taken port was handed out: a port still held by an earlier design server that was not stopped, two features given the same port, or a race between picking and binding. Fix the cause you find, and make a taken port never be fatal.

## Open

- Whether leftover design servers from stopped features are the real cause; if so, stopping them belongs here.

## Ordering

Nothing waits on it and it waits on nothing.

Involve me in: Result only

## Decisions

Check first: 2, 3

### 1. The cause
**Decision:** The design server's port comes from the feature's id, so a feature gets the same port every time. Before handing it out, runcastle checks the port is free by briefly opening it on 127.0.0.1 only. A dev server can hold the port on another address: Vite on Windows listens on `localhost`, which there is usually the IPv6 address `::1`, and Windows also lets a 127.0.0.1 check succeed over a server listening on every address. So a leftover dev server on the feature's own port (for example from a runcastle server that crashed or was closed without its shutdown) passes the check, and the new one dies with "Port … is already in use". The fix checks the port on every address a dev server may listen on (127.0.0.1, `::1`, and both "all addresses").
**Why:** Read in the code, not reproduced on Windows. Chosen over a random port each start, which would lose the stable design address across restarts.
**Decided without you.**

### 2. A taken port is never fatal
**Decision:** If the dev server still dies before it prints its address and its output says the port is in use, runcastle starts it again on the next free port, up to three tries in all, with no message to the agent or the human. The design address then differs from that feature's usual one; the timeline line for the start says which port was taken.
**Why:** Covers anything the check cannot see and the race between checking and the dev server binding. Chosen over failing with a clearer message, which still leaves the agent stuck.
**Decided without you.**

### 3. Leftover servers are skipped, not killed
**Decision:** Runcastle does not hunt down or stop an old process that holds a design port. It moves past it.
**Why:** Runcastle already stops its design servers, with their whole process tree, on every normal stop and on shutdown; a leftover only exists after a crash, and runcastle can't tell its own orphan from someone else's program on that port. Killing a process by port could kill the wrong thing. The alternative was finding and stopping orphans at startup.
**Decided without you.**

## Build notes

All in the design server service. The free-port check opens a throwaway listener on each address and counts the port free only when every one succeeds (an address the machine lacks, such as `::1` with IPv6 off, is skipped rather than counted as taken). The start remembers which ports it has tried; when the dev server exits before printing its URL and its last output mentions "already in use" / `EADDRINUSE` / "address in use", the start quietly cleans up that pane and spawns again on a port past those tried, and the caller's wait carries over to the new attempt. A stop that lands between attempts wins: the retry does not start.

Tested in the existing design server tests: a test that holds the feature's port on `::1`/all addresses and checks the server lands elsewhere, and one with a fake dev server that prints "Port N is already in use" and exits on its first port, checking the start succeeds on another port. The test drive's own dev-server port is untouched (brief: must not swallow).

I build it myself; one review in `gates` mode (no screen changes, the user-visible part is the design server starting, which the tests drive).

## Review summary

- Shipped: 2026-11-23
- 4 commits · 3 files

### Review · gates review

- Outcome: dropped

- **A second start that lands between retry attempts cancels the first caller's start and posts a "stopped" event** (defect, low) — fixed: 5860ad6c: the server is marked retrying between attempts, and a start with the same command returns its carried-over ready promise instead of restarting. The added test passes, but the gap is a few milliseconds and the test does not reliably land in it, so it doesn't prove this case.
- **No test covers "a stop between attempts wins", the retry's cancellation guard** (defect, low) — fixed: 5860ad6c adds "a stop between attempts wins": the start rejects and no design pane is left running, whichever side of the gap the stop lands on.
- **"Port in use" output from any other server in the command also triggers the design-port retries** (observation, low) — open
- **The ::1 test passes without checking anything on a machine with no IPv6** (observation, low) — open
- **The retry's failure handling repeats the existing fail helper inside an already long spawn function** (observation, low) — open
