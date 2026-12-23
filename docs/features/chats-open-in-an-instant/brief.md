The human wants runcastle to feel instant. Their words: "The chats open in an instant, runcastle operations (feature creation, starting, etc..) are 10x faster, test drives and design mode load at least 10x faster". This feature is the chats part, for everyone who opens a chat (orchestrator, feature lead or worker), and matters most to someone reaching runcastle over a tunnel.

## Must not swallow

- When agents start or stop: that is "The agent is ready when you send".
- Creating and starting features, design mode, test drives.
- What a chat shows once open. Every row stays, and expanding a tool row still shows its full output.

## Decided with the human

On 2026-12-23 the human accepted this cut at "Result only", as I worded it:

- Opening a chat no longer downloads tool output; a row fetches its output when you expand it.
- Hovering over a chat's row loads it early.
- A chat you reopen shows at once and catches up. **This one is being confirmed again; see Open.**

## Understood (measured or read in code, 2026-12-23)

- I read the opening download (`thread.page`) of 60 chats from the last 21 days on the live server. Zipped, median / slowest tenth / largest: feature chats 239 / 929 / 1,442 KB, workers 104 / 181 / 323 KB. Replacing every tool-call field over 600 bytes with nothing, and emptying the slash-command lists, gave 18 / 38 / 62 KB for feature chats. That is a simulation, not a build.
- Tool output was 25.8 MB of the raw text in those reads, and tool titles 2.7 MB. A slash-command list is about 79 KB raw and can repeat within one page. Server time was 119 ms median for feature chats, 400 ms at most.
- The web shows a call's output only in an expanded row (`CallRow` in `Work.tsx`). The row also uses `!!call.output` to decide whether it can expand, so it still needs to know that output exists. I did not check every other reader of `output`.
- `chats-open-fast` did the same for file diffs: `withoutDiffLines` on the server, and `thread.fileDiff` to fetch one file's lines. It knowingly left tool output in. `sent()` in `threads/read.ts` serves both the page read and the later `thread.events` read.
- A page is cut at a message and a long turn is never cut, so a page can hold 2,000 events although it aims for 400.
- Browser timing: headless Chrome, a scratch copy of the data, four of one project's largest chats, simulated tunnel of 60 ms and 10 Mbit/s. Time until chat items were on screen: first open about 0.4 to 2.1 s, reopen 0.14 to 0.37 s; reopen without the tunnel 0.12 to 0.23 s. One run each, moved to by address rather than a click, so no hover loading was included.
- On a first open the requests form a chain: `feature.get` and the thread list answer, and only then does `thread.page` start. Resting on a row for 80 ms loads only the feature (`prefetch-feature.ts`).

## Open

- **Reopening.** The human said yes to showing the held content at once and catching up, but my question wrongly said the present behaviour was chosen without asking them. In fact the brief of `threads-open-fast-and-show-the-truth` records their own complaint: chats showed an old state and then jumped, and they wanted never to be shown an old state before the current one. Its decision 8 follows from that. I have asked again with this corrected. Build the other parts first; I will send you the answer.
- How the output is fetched, and what happens to output arriving live in a chat already on screen, are yours to decide.

## Ordering

Nothing must merge before it. "Designs open ready" waits for it. "The agent is ready when you send" runs alongside and may touch the same chat column.

Involve me in: Result only
