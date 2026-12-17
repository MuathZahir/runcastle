## Purpose

A small fix from the human's notes. The line under an agent's message, with the copy icon, the model name and how long the turn took, sits on top of the block that follows it.

## Must not swallow

- A restyle of messages, cards or tool rows beyond stopping the overlap.
- The see-through floating indicators. Another quick fix, "Indicators never show the chat through them", is open on that; do not redo its work, and expect a small merge with it since both touch chat styling.
- Anything in the questions box.

## Decided with the human

- **What, in their words:** "The model name and copy, etc.. text overlap with other text/tools".
- **Where:** a chat's messages, in `apps/web`.
- **Who sees it:** anyone reading a chat.
- The human agreed this is a quick fix cut from main, at Result only.

A screenshot of the problem is at .runcastle-attachments/pnote_GNQS1P1FbwKh.png in your workspace — Read it before starting.

## Understood

The epic's reading of the screenshot on 2026-12-07; check it on your branch.

- The screenshot shows the line "Opus 5.5 (1M) · 1m 7s" with the copy icon overlapping the top edge of a "Review package" card that follows the message. The human also says "tools", so tool rows are affected too.
- Find why the line and the next block share space (it may be placed to appear on hover without reserving room), and fix it for every kind of block that can follow a message: cards, tool rows, changed-files rows, the next message. Check both themes and the phone.
- Read `apps/web/STYLE.md` first. List what you changed under "Decided without you".

## Open

- Nothing for the human.

## Ordering

Starts now, cut from main. Nothing waits on it.

Involve me in: Result only

## Decisions

1. The human saw the first fix (20px under every agent stretch) and said it looked odd: the line should appear once, at the end of the full message. So only the turn's last words carry the copy, branch, model and time line, and only they reserve 20px below it. Earlier stretches have no line and no extra gap. Their own stretch copy button is gone.

## Build notes

- One change, `AgentMessage` in `apps/web/src/components/chat/thread/ChatThread.tsx`. Lead built it alone; no workers. Typecheck and tests could not run here (dependencies not installed in this worktree).

## Review summary

- Shipped: 2026-12-08
- 3 commits · 2 files

- No review ran
