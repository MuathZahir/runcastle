Found while driving the "New work finds its own home" scenario (feature scenarios-for-the-screens-no-review-could-reach). This brief is a copy of the parked draft "A chat's address always opens that chat", recreated inside the Pre-Launch Polish epic so the epic can run it.

The problem: loading /p/<id>/chat?thread=<an epic> showed the waiting "2 open notes" New chat in 4 of 5 loads; a sidebar click always works. Likely a race between reading the address (useAddressedThread in apps/web/src/lib/use-history-sync.ts) and the landing that picks the newest chat in ProjectWorkspace.tsx. This matters before publishing because agents point the human to chats with links, and a link that lands elsewhere breaks that.

Also there: on a phone the project home's address opens an epic chat, where decision 6 of a-home-screen-worth-opening says the feature list.

Reproduce with that scenario, and prove the fix by loading the address many times, not once.

Must not swallow: other landing changes, or any redesign of the screens.

Involve me in: Nothing
