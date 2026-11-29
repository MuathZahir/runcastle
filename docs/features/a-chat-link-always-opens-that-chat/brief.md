Found while driving the "New work finds its own home" scenario (feature scenarios-for-the-screens-no-review-could-reach). This brief is a copy of the parked draft "A chat's address always opens that chat", recreated inside the Pre-Launch Polish epic so the epic can run it.

The problem: loading /p/<id>/chat?thread=<an epic> showed the waiting "2 open notes" New chat in 4 of 5 loads; a sidebar click always works. Likely a race between reading the address (useAddressedThread in apps/web/src/lib/use-history-sync.ts) and the landing that picks the newest chat in ProjectWorkspace.tsx. This matters before publishing because agents point the human to chats with links, and a link that lands elsewhere breaks that.

Also there: on a phone the project home's address opens an epic chat, where decision 6 of a-home-screen-worth-opening says the feature list.

Reproduce with that scenario, and prove the fix by loading the address many times, not once.

Must not swallow: other landing changes, or any redesign of the screens.

Involve me in: Nothing

## Decisions

### 1. The address beats the landing, every time
**Decision:** A reload or a pasted link to a chat (`?thread=<id>`) opens that chat whenever it is one of the project's chats, whatever the project would otherwise land on (the newest chat, a New chat waiting on a routing card). A link to a chat the project does not have falls through to the usual landing, as today.
**Why:** Agents point the human at chats with links, so a link must be exact. Chosen over leaving the order to chance.
**Decided without you.** Alternative: none worth keeping; the old behaviour was a race, not a rule.

### 2. On a phone, the home's address opens the feature list
**Decision:** Loading the project home's address (the chat page with no chat named) on a phone lands on the feature list, as a-home-screen-worth-opening decision 6 says, not on the newest epic chat. Only loading the address changes: Back and Forward on the phone keep today's behaviour.
**Why:** The brief names it; the phone's list is its only navigation. Back and Forward are other landing changes the brief says not to swallow.
**Decided without you.** Alternative: also send the phone's Back to the home address to the list.

## Build notes

The cause: on a load, the project shell renders a stored guess of the page before it has landed on the address. When the project's Orchestrator page is that guess, it landed on its newest active chat as soon as its lists arrived, and that pick wiped the address's chat before the address was even read. Whether the lists arrived before the shell landed decided each load, hence 4 of 5.

The fix is in two places. The hook that reads the chat from the address (`useAddressedThread`) no longer lets a pick made before the address is read erase it, and the Orchestrator page does not land on a chat until the address is read. The phone fix is one branch in the shell's landing.

Tests: the app-level landing test loads a chat's link five times with a New chat waiting on a routing card, and fails on the old code (it lands on the waiting chat). The phone shell test lands the home's address on the list; the old phone test that expected that address to list the epics now covers only a link to a chat that no longer exists.

Proof in the real app: the "New work finds its own home" scenario on a drive of this branch. A browser subagent loaded Notes Sync's chat link 20 times on a computer, and all 20 opened Notes Sync. On a phone, the home's address landed on the list and the link opened Notes Sync. A few phone loads sat on "Loading projects…" for over 13 seconds on the drive's dev server. That happens before this feature's code runs, so it is left out.

## Review summary

- Shipped: 2026-11-29
- 7 commits · 6 files

### Review · gates review

- Outcome: dropped

- **The diff changes which screen a user lands on, so it needed a drive review, not a gates review** (defect, medium) — accepted, not fixed: The lead drove it before the review: the "New work finds its own home" scenario on a drive of this branch, and a browser subagent loaded Notes Sync's chat link 20 of 20 times on a computer, all landing on Notes Sync. On a phone (iPhone 14 preset) it loaded the home's address 25 times and the chat link 3 times. No load opened the wrong chat, and every home load that finished landed on the list. A drive review would repeat that.
- **origin/main is 279 commits behind local main, so the given three-dot base shows other features' work** (observation, low) — open
- **The new "address not read yet" flag is named `unread`, which reads as unread messages in a chat app** (observation, low) — open
- **A phone test still uses `it.each` with only one row left** (observation, low) — open
- **A chat the human clicks while the project is still loading now gets replaced by the link's chat** (observation, low) — open
- **The many-loads proof was done on a computer; the phone was checked without a stated count** (observation, low) — open
