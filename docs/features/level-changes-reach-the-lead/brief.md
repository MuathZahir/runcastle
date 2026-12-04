## Purpose
The human changed a feature's "Involve me in" level to Nothing. The notice row showed in the lead's chat, but the lead said later it had never been told and was still working at Everything.

A screenshot of the problem is at .runcastle-attachments/pnote_H9gBJQ9UFoxv.png in your workspace — Read it before starting.

## The human's words (note)
"Agent not informed that the feature \"Involve me\" level changed even though I see the notification in the chat.."

## Understood
- The level change writes the notice and then sends the lead a line marked as news, in the background (`packages/server/src/services/involvement.ts`, `tellLead`). The notice is written even when the line never reaches the agent.

## Open
- Why the line was lost: likely when the lead is busy or idle with no process. Reproduce, fix, and test both cases.
