The human wants runcastle to feel instant. Their words: "The chats open in an instant, runcastle operations (feature creation, starting, etc..) are 10x faster, test drives and design mode load at least 10x faster". This feature is the chats part, for everyone who opens a chat (orchestrator, feature lead or worker), and matters most to someone reaching runcastle over a tunnel.

## Must not swallow

- When agents start or stop: that is "The agent is ready when you send".
- Creating and starting features, design mode, test drives.
- What a chat shows once open. Every row stays, and expanding a tool row still shows its full output.

## Decided with the human

On 2026-12-23 the human accepted this cut at "Result only", as I worded it:

- Opening a chat no longer downloads tool output; a row fetches its output when you expand it.
- Hovering over a chat's row loads it early.
- A chat you reopen shows at once and catches up. Asked again the same day, the human replaced this: "Only show it at once if nothing changed" (decision 6).

## Understood (measured or read in code, 2026-12-23)

- I read the opening download (`thread.page`) of 60 chats from the last 21 days on the live server. Zipped, median / slowest tenth / largest: feature chats 239 / 929 / 1,442 KB, workers 104 / 181 / 323 KB. Replacing every tool-call field over 600 bytes with nothing, and emptying the slash-command lists, gave 18 / 38 / 62 KB for feature chats. That is a simulation, not a build.
- Tool output was 25.8 MB of the raw text in those reads, and tool titles 2.7 MB. A slash-command list is about 79 KB raw and can repeat within one page. Server time was 119 ms median for feature chats, 400 ms at most.
- The web shows a call's output only in an expanded row (`CallRow` in `Work.tsx`). The row also uses `!!call.output` to decide whether it can expand, so it still needs to know that output exists. I did not check every other reader of `output`.
- `chats-open-fast` did the same for file diffs: `withoutDiffLines` on the server, and `thread.fileDiff` to fetch one file's lines. It knowingly left tool output in. `sent()` in `threads/read.ts` serves both the page read and the later `thread.events` read.
- A page is cut at a message and a long turn is never cut, so a page can hold 2,000 events although it aims for 400.
- Browser timing: headless Chrome, a scratch copy of the data, four of one project's largest chats, simulated tunnel of 60 ms and 10 Mbit/s. Time until chat items were on screen: first open about 0.4 to 2.1 s, reopen 0.14 to 0.37 s; reopen without the tunnel 0.12 to 0.23 s. One run each, moved to by address rather than a click, so no hover loading was included.
- On a first open the requests form a chain: `feature.get` and the thread list answer, and only then does `thread.page` start. Resting on a row for 80 ms loads only the feature (`prefetch-feature.ts`).

## Open

- **Reopening: settled, decision 6.** My first question wrongly said the present behaviour was chosen without asking the human. In fact the brief of `threads-open-fast-and-show-the-truth` records their own complaint: chats showed an old state and then jumped, and they wanted never to be shown an old state before the current one. Its decision 8 follows from that. The question they then answered: "When a chat has moved on since you last had it open, should it still show its old state first?"
- How the output is fetched, and what happens to output arriving live in a chat already on screen, are yours to decide.

## Ordering

Nothing must merge before it. "Designs open ready" waits for it. "The agent is ready when you send" runs alongside and may touch the same chat column.

Involve me in: Result only

## Decisions

Check first: 4, 5

### 1. Opening a chat no longer downloads tool output
**Decision:** A chat opens without the text its tool calls printed. Every row is still there and still says it can be opened; opening one fetches its full output.
**Why:** The human's own yes to the cut, copied from above.

### 2. Hovering a chat's row loads it early
**Decision:** Resting the pointer on a row that opens a chat, wherever it is listed, loads that chat before the click.
**Why:** The human's own yes to the cut, copied from above.

### 3. Output that arrives while you watch is fetched by open rows only
**Decision:** New output in a chat on screen is not sent either. A row you have open keeps up with it by itself, showing what it had until the newer text lands. A row says "Loading…" while its first text comes, and says so when it could not be loaded.
**Why:** One rule for old and new output, so a busy agent's chat stays as light as it opened. The wording is the one a changes card already uses.
**Decided without you.** Alternative: keep sending live output and only leave it out when a chat opens.
**Worth knowing:** Opening a row now needs the server: over a slow connection its text takes a moment, and with the server down it cannot be shown.

### 4. The `/` list is fetched when you type `/`
**Decision:** The list of commands and skills behind `/` in the message box is no longer sent with a chat. It is fetched the first time you type `/`, then kept.
**Why:** Runcastle sends the whole list again every time an agent starts, and with output gone it is most of what is left: a usual chat goes from about 81 KB to about 21 KB without it.
**Decided without you.** Alternative: send only the newest list with the chat.
**Worth knowing:** The first `/` in a chat shows its list a moment later than before.

### 5. A click starts everything at once, and an unchanged chat shows without waiting
**Decision:** Where there was no hover (a phone, the keyboard, a fast click), the click itself starts loading the chat, without waiting for its page to be drawn. A feature's row first asks which chat is its lead's, together with the feature itself; every other row starts its chat at once. A chat loaded by hovering follows decision 6: it shows at once only if nothing has happened in it since.
**Why:** It makes the hover pay off without ever showing an old state first, which is the human's own earlier rule.
**Decided without you.** Alternative: always wait for the server again after the click.

### 6. A reopened chat shows at once only if nothing changed
**Decision:** In the human's words: "Only show it at once if nothing changed". If nothing happened in a chat since you left it, it shows at once. If something did, it waits for the new state and never shows the old one. When runcastle cannot tell, because its live connection dropped or went quiet, the chat counts as changed.
**Why:** The human's own answer. It keeps their earlier rule, never an old state before the current one.
**Worth knowing:** If the connection dies without the browser noticing and you reopen a chat in the next 8 seconds or so, it can show its old state until the server answers.

## Build notes

**What a chat weighs** (the 80 newest logs over 200 KB, zipped opening page, 2026-12-23): median 142 KB, slowest tenth 498, largest 1,442. As built 21 / 53 / 191. Leaving out output alone gives 81 / 191 / 344. Call diffs and long titles are small for a usual chat, so both stay.

**Output.** The server drops `output` and `outputAppend` from each `tool` event it sends and marks the call with `outputAt`, the index of that event. The fold copies it like any field, so it says both that there is output and which version. `thread.callOutput({ threadId, callId, at })` rebuilds the text up to that event. An open row reads one version at a time and reads again if a newer one came meanwhile.

**Commands.** The server sends each `commands` event with an empty list; the fold keeps the event's index as `commandsAt`, and `thread.commands({ threadId, at })` answers the list.

**Loading ahead.** `openAhead` fills the same held log an opening reads from (`['runcastle.thread.log', id]`). An opening waits for a read already on its way and does not start a second; one the click started counts as the opening's own, so what arrives during it follows as in any open chat. It draws from it at once only when the held log is known to be the newest (next note). A feature's row loads the feature, its thread list and then its lead's chat.

**Changed or not.** Every read of a chat notes, as it starts, what the live stream has said of that chat so far (`liveMark`). A held log is the newest (`heldIsCurrent`) when it has all that the last read answered and the stream has said nothing of the chat since. A stream that dropped and came back gives a different mark, so every chat counts as changed after it. A connection can also die while the browser still thinks it is open. So the server now pings a quiet stream every 5 s instead of 25, and after 8 s of silence the stream vouches for no chat. A chat shown at once still asks the server for anything new behind it, which bounds the last few seconds that cannot be known. In a real browser with that request held back 1.5 s, reopened chats were drawn before it answered, also after 9 quiet seconds, and a line the stream never announced still arrived.

**The part before.** A chat still opening no longer asks for its earlier part. Its empty column counted as scrolled to the top, so every reopening read one more page nobody had asked for.

**Rows inside a chat.** The review found that the rows of a "Started N workers" card loaded nothing on hover. They do now, as do the features card, the news block, a handback's and a stopped worker's "Open its chat", links to a feature or worker, and the popup that says where new work went.

## Review summary

- Shipped: 2026-12-23
- 13 commits · 39 files

### Review · drive review

- Outcome: handed-back

- **Resting on a worker's row in the chat's "Started N workers" card does not load its chat early** (defect, medium) — fixed: a3f7d572: the started-workers rows load on hover and click, and so do the features card, news rows, handbacks, stopped-worker notices, chat links and the routed popup. open-ahead.test.tsx covers six of these ways in.
- **Reopening a chat that changed still catches up before it is drawn (waiting on the human's answer)** (observation, low) — open
- **If the `/` command list cannot be fetched, no menu appears and nothing says why** (observation, low) — open
