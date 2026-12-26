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

## Decisions

Check first: 2, 3

### 1. Typing readies a finished chat, and only sending reopens it
**Decision:** "Yes, prepare it while I type and reopen only when I send". Typing in a chat whose work is finished gets its folder and agent ready. Until a message is sent it stays completed or archived, no branch is made and nothing on screen changes.
**Why:** the human chose it (2026-12-25), over leaving finished chats to start only on send. It replaces the part of decision 8 of `the-agent-is-ready-when-you-send` that left finished work out.

### 2. Every finished chat that can still take a message counts, but for workers that had their own folder
**Decision:** completed and archived epics, merged and archived features, and finished workers that built in the feature's folder. A finished worker that had a folder and branch of its own starts nothing: both were removed when it finished.
**Why:** the human named a completed epic as the example, and the wait is the same in the others. A worker whose branch is gone has nowhere to work.
**Decided without you.**

### 3. What was prepared goes 30 minutes after the last key
**Decision:** when nothing is sent, the folder goes together with the agent, at the same 30 minutes. If runcastle restarts first, an epic's or merged feature's folder goes at the next start. A folder that was already there stays, and so does one that somebody changed something in.
**Why:** one time to know, the human's own, and nobody's work is ever removed. Removing it sooner would make a pause in typing slow again.
**Worth knowing:** each finished chat you type in and leave holds a copy of the project's files as well as the agent's 500 MB for those 30 minutes.
**Decided without you.**

### 4. While a finished chat is still being cleaned up, typing starts nothing
**Decision:** right after Complete, a merge or an archive, runcastle takes the old folder away. Typing prepares nothing until that is done.
**Why:** the two would work on the same folder at once. It lasts seconds, and the next bit of typing starts the agent.
**Decided without you.**

## Build notes

- A prepared folder stands on the commit its branch has, or would be cut from, and on no branch. An epic's folder is the one its branch will name, worked out by the same rule that cuts it.
- When a message takes the agent over, the ordinary placing of that chat runs first: it cuts the branch when there is none and checks it out in that same folder. If it would now work in another folder (another epic took the name meanwhile), the message gets a start of its own, as after any early start that failed.
- Being on no branch is also what says nobody uses it. The folder is removed only while it is on no branch, with nothing uncommitted, its commit on some branch, and when no other chat's early agent stands in it.
- Preparing, using and removing one folder wait for each other, so a removal never meets a start.
- Tested on real git folders with the fake agent, at the host, and at the router.
- Left out: any mark on screen, a cap on early agents, a change to the idle stop.
- Measured on 2026-12-26 with a real agent (Haiku, a short conversation) in a completed epic of a copy of this repo, two runs each: the reply began 2.6 and 3.2 s after sending with no typing first, 1.1 and 1.6 s after ten seconds of typing. The brief's 18 s did not show up here, and making the folder alone takes 0.3 to 1.3 s, so what those 11 s went to is still unknown.

## Review summary

- Shipped: 2026-12-26
- 6 commits · 13 files

### Review · drive review

- Outcome: handed-back

- **Removal after 30 minutes, restart cleanup, typing during cleanup and finished workers were not driven live** (observation, low) — open
- **Sending in an archived feature answers but leaves it Archived; only completed epics reopen** (observation, low) — open
