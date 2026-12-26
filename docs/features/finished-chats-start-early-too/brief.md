The human wrote to a completed epic and noticed: "the 'starting the agent' improvement doesn't seem to be applied.. I've been typing the above prompt for some time and it took a long time to start". Typing starts a stopped agent early only in chats that are still open. This extends it to finished ones.

## Must not swallow

- Starting an agent because a chat was opened or hovered. Typing is still what starts it.
- Chats that take no messages at all.
- The 30-minute idle stop.

## Decided with the human

On 2026-12-25 I asked whether typing should also start the agent early in a chat whose work is finished, such as a completed epic. They took my pick: "Yes, prepare it while I type and reopen only when I send".

The question told them the cost: a folder of about 50 MB or more and an agent of about 500 MB for messages never sent, until they are cleaned up.

They have not been asked about the level. I set "Result only" to match this epic's other features, and told them so.

## Understood (2026-12-25)

- This replaces decision 8 of `the-agent-is-ready-when-you-send`, marked "Decided without you". Its reason: a start in a finished chat would bring back a cleaned-up folder for a message that may never come. The check is `startsAsTheHumanTypes` in `trpc/routers/thread.ts`: it refuses closed and archived chats, features that are not active, and landed or dropped workers.
- The human's message to the completed epic: sent 21:22:23.7, epic reopened and its branch cut again the same second, the agent's process created about 21:22:34, running 21:22:41.7. That is 18 s, about 11 of them before the process existed. I did not measure what those 11 s went to; making the folder again is my guess.

## Open

- What is cleaned up when nothing is sent, and when. A prepared folder must not make a finished epic or feature look open, or leave a branch behind.
- Which finished chats count: completed epics were the example. Shipped and archived features, and finished workers, are for you to judge.
- Whether the folder can be prepared without cutting the branch, since reopening must wait for the message.

## Ordering

Starts by itself once `chats-never-get-stuck` merges: both change how an agent starts in `threads/host.ts`.

Involve me in: Result only
