Found while driving the scenarios of scenarios-for-the-screens-no-review-could-reach (shipped 2026-11-29): after Accept on a routing card, nothing shows for about 3 seconds before the "N routed" pop-up. A new user will think the click did nothing and click again. Two earlier features could not take it ("Small leftovers before publishing" was past its review; "One consistent look across the app" did not include it).

Give the Accept button the app's standard busy state for that wait: disabled against a second click, in the look "One consistent look across the app" (shipped 2026-11-29) settled. Read apps/web/STYLE.md first and reuse the existing button primitive's busy state if it has one. Check a second click cannot route twice.

Reproduce and prove it with the "New work finds its own home" scenario.

Must not swallow: any other change to the routing card, or making the routing itself faster.

Involve me in: Nothing
