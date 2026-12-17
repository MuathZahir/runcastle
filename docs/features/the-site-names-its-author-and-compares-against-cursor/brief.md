## Purpose

The human is about to market runcastle in public. People searching for an alternative to the tool they use, and anyone who clicks a link to `runcastle.dev`, land on the site's comparison posts or see its link preview. Those posts are signed "runcastle team", say nothing of the newer selling points, and there is no comparison against Cursor, which many people will search for.

Read `site/README.md` first: it holds the house rules for the site.

## Must not swallow

- **The generated landing page.** Per `site/README.md`, never hand-edit the body of `site/index.html`, `site/landing.css` or `site/landing.js`: they come from a design canvas through `scripts/port-landing.mjs`. Only the block of `site/index.html` between `<!-- page head -->` and `<!-- end page head -->` is hand-written, and that block is all you may change there.
- Pictures. "The README sells today's runcastle" is capturing pictures now and owns `site/assets/screens/` and `site/assets/posts/`. Use the pictures that exist; capture, replace or rename none. If the Cursor page needs a picture that does not exist, say so in your last message instead.
- `README.md`.
- Claims about competitors on the four existing posts. Change only runcastle's side.
- Discord: no link, no mention. None exists yet.
- A Paradev or Superset page. The human chose "Cursor only".
- Deploying the site. That needs a Cloudflare login and stays with the human.
- `.runcastle/design.json` must stay as on main.

## Decided with the human

- **Who sees it:** developers searching for alternatives to the tool they use, and anyone clicking a link to `runcastle.dev`.
- **Where it lives:** `site/compare/**`, the footers under `site/docs/**`, `site/sitemap.xml`, and the hand-written head block of `site/index.html`.
- **Author:** "My name and X link; no Discord for now". Replace the "runcastle team" byline on the four posts with Muath Zahir, linked to `https://x.com/ZaherMuath`, and add an X link (`@ZaherMuath`) to the footer of the compare and docs pages.
- **The four existing posts** (`conductor/`, `t3-code/`, `kiro/`, `claude-code-or-codex/`) and `site/compare/index.html` each mention today's selling points: answering questions while the agent keeps working, scenarios that put a test drive in a named state with one click, design mode, the "Involve me in" level, and "300+ features of runcastle were built with runcastle" (linking to `docs/features/` on GitHub; write "300+", not an exact count).
- **One new post:** `site/compare/cursor/index.html`, Cursor's background agents against runcastle, in the exact style and house rules of the existing posts. Add it to `site/compare/index.html` and `site/sitemap.xml`.
- **The landing page's head block:** a sharper `<title>`, `<meta name="description">` and OpenGraph and Twitter tags that lead with "Stop babysitting your coding agents" and name: answering questions while the agent works, designing in your own app, review with a video walkthrough, and one-click test-drive scenarios, for Claude Code and Codex.
- **One stop, although the level is Result only:** the human said the Cursor claims are researched on the web and shown to them before the page is written. Research what Cursor's background agents do today, from Cursor's own pages, then show the human the list of claims you would make about Cursor and wait for their yes. A comparison that gets a competitor wrong hurts more than no page.

## Understood

- The text of all these pages was made true of today's runcastle on 2026-11-29 by "The site's docs and compare pages describe today's runcastle". Read its brief in `docs/features/the-site-s-docs-and-compare-pages-describe-today-s-runcastle/`: it lists what each page says now, and which comparison rows argue less than they did. Keep its voice, length and layout; the posts are two-minute reads.
- Check each selling point against the app on your branch before writing it. An agent wrote the list from memory.
- The human rejects text-heavy pages. Add a selling point where it strengthens a comparison, in a sentence or a table row, not as a new section on every post.
- The brief the human brought claimed that Meta acquired Conductor and that its users are looking for a new home. Nobody has verified that. Do not write it, or anything like it, unless you confirm it from a primary source and the human agrees.

## Open

- Whether the byline shows a date change ("updated") when a post is refreshed.

## Ordering

Waits on nothing. Nothing waits on it.

Involve me in: Result only

## Decisions

Check first: 12, 7, 9, 10

### 1. Who sees it and where it lives
**Decision:** Developers searching for alternatives to the tool they use, and anyone clicking a link to `runcastle.dev`. The change lives in `site/compare/**`, the footers under `site/docs/**`, `site/sitemap.xml`, and the hand-written head block of `site/index.html`.
**Why:** The human's words in the brief.

### 2. The author
**Decision:** The four posts are signed Muath Zahir, linked to `https://x.com/ZaherMuath`, in place of "runcastle team". The footer of every compare and docs page gains an X link to `@ZaherMuath`. No Discord.
**Why:** The human: "My name and X link; no Discord for now".

### 3. Today's selling points on the existing pages
**Decision:** The four posts and the compare index each mention, where it strengthens the comparison, in a sentence or a table row: answering questions while the agent keeps working, scenarios that put a test drive in a named state with one click, design mode, the "Involve me in" level, and "300+ features of runcastle were built with runcastle" linking to `docs/features/` on GitHub. Competitor claims stay as they are.
**Why:** The human's words in the brief.

### 4. A Cursor post
**Decision:** A new post, `site/compare/cursor/`, Cursor's background agents against runcastle, in the style and house rules of the existing posts, listed on the compare index and in the sitemap.
**Why:** The human chose "Cursor only".

### 5. The landing page's title and social tags
**Decision:** A sharper title, description and OpenGraph and Twitter tags that lead with "Stop babysitting your coding agents" and name answering questions while the agent works, designing in your own app, review with a video walkthrough, and one-click test-drive scenarios, for Claude Code and Codex.
**Why:** The human's words in the brief.

### 6. The Cursor claims wait for the human's yes
**Decision:** The Cursor claims are researched on Cursor's own pages and shown to the human as a list before the Cursor page is written. Everything else is built meanwhile.
**Why:** The human: a comparison that gets a competitor wrong hurts more than no page.

### 7. The byline after a refresh
**Decision:** The byline keeps the first date and adds "Updated Dec 6, 2026": `Muath Zahir · Nov 5, 2026 · Updated Dec 6, 2026 · 2 min read`. The compare index cards show the same. The structured data keeps `datePublished` and moves `dateModified`. The "Checked … against" line under each table keeps its old date, since the competitor claims were not re-checked.
**Why:** It is honest about what changed, and readers and search engines both see the page is current. Chosen over showing only the first date (looks stale next to new features) and over replacing it with the new date (claims the competitor facts are newer than they are).
**Decided without you.** Alternative: keep only the first date.

### 8. The X link's label
**Decision:** The footer link reads `@ZaherMuath` and opens `https://x.com/ZaherMuath` in a new tab, last in the footer's link row.
**Why:** The handle says whose account it is; a bare "X" would read as runcastle's own account.
**Decided without you.** Alternative: a link labelled "X".

### 9. The landing page's words
**Decision:** Title `Stop babysitting your coding agents · runcastle`. Description and social description: "Answer questions while the agent keeps working, design in your own app, get reviews with a video walkthrough and one-click test drives. For Claude Code and Codex." The social title is the headline alone. The social picture stays the current `og.png`, whose image still shows the old headline.
**Why:** The headline leads, the brand stays in the tab; the description names the four points in one sentence, about the length search results show. The picture belongs to the README picture feature.
**Decided without you.** Alternative: keep "the software development engine" in the title after the headline.

### 10. Where the selling points go on each post
**Decision:** Each post gets at most two short additions on runcastle's side, plus one line for "300+ features built with runcastle". The questions and "Involve me in" points go in the sentence that already says the agent asks "only as much as you chose"; the scenario point goes where the post already says "one click to test drive"; design mode already appears as "designs new screens in your real app" and stays as is. The compare index lede gains one sentence. No new sections.
**Why:** The human rejects text-heavy pages; the posts are two-minute reads.
**Decided without you.** Alternative: a new table row per point on every post.

### 11. The claims the Cursor post makes
**Decision:** The post states only these claims about Cursor, each read on Cursor's own pages on 2026-12-06 (cursor.com now redirects its docs and pricing to grok.com):
1. Cursor is now Grok Build: cursor.com says "Cursor is now Grok Build", announced 30 Nov 2026 ([announcement](https://grok.com/news/cursor-is-now-grok-build)). It belongs to SpaceX; the pricing page is "© 2026 SpaceX Super Intelligence LLC".
2. Its background agents are now called Cloud Agents: "Cloud Agents were formerly called Background Agents" ([docs](https://docs.grok.com/build/agents-window/cloud-agent)).
3. They "run in isolated VMs in the cloud … instead of on your local machine", on Grok Build's AWS, with your repo cloned there (same docs, [security](https://docs.grok.com/build/agents-window/cloud-agent/security-network)).
4. A self-hosted option runs file edits and commands on your machine, but "Grok Build runs the agent loop, inference, and planning" ([self-hosted](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted)).
5. "You can run as many agents as you want in parallel", started from the desktop app, the web, mobile, Slack, GitHub, Linear or the API.
6. They test their own work by driving a desktop and browser, and hand back "merge-ready PRs" with screenshots, videos and logs; you can take over the agent's remote desktop ([capabilities](https://docs.grok.com/build/agents-window/cloud-agent/capabilities)).
7. You can message a running agent to steer it without stopping it ([changelog, Aug 19](https://cursor.com/changelog/08-19-26)); teammates can send follow-ups from Slack, GitHub or Linear.
8. Plan Mode asks clarifying questions before it builds; Bugbot reviews pull requests and can start an agent to fix what it finds.
9. Cloud Agents need the Premium plan ($30 a month) or higher; Free and Plus don't include them ([pricing](https://grok.com/pricing)).
10. Not in its docs, so the post says "not in its docs", never "it can't": using your own Claude Code or Codex subscription, designing screens in your running app before the build, and a test drive that opens in a named state.

The post would argue runcastle's side from what is true and different: it runs on your machine, on the Claude or ChatGPT plan you already pay for; it plans with you and asks only as much as "Involve me in" says; it designs in your real app before building; and one click opens a test drive in the state worth checking. It concedes what Cursor does well: parallel agents, self-testing with videos, steering mid-run.
**Why:** The human asked to see the claims before the page is written; a comparison that gets a competitor wrong hurts more than no page. The human approved all ten on 2026-12-06.

### 12. The post is about "Cursor (now Grok Build)"
**Decision:** The post keeps Cursor in its address (`/compare/cursor/`), title and card, since that is what people search for, and says in its first line that Cursor is now Grok Build and its background agents are now Cloud Agents. Its headline: "Cursor's agents build in its cloud. runcastle runs the project on your machine."
**Why:** Searchers still type "Cursor"; a page that ignored the rename would look out of date within days.
**Decided without you.** Alternative: name it "vs Grok Build" with Cursor only in the text.

## Build notes

Static HTML only; the lead builds it alone, no workers. The selling points were checked against the code on this branch on 2026-12-06: questions show in place of the message box while the agent works; Test drive opens the first scenario the agent handed over, in its state (it needs the project's scenario runner set up); designs run in the project's own dev server, but the UI never says "design mode", so the copy says "designs new screens in your real app"; the review records a real video ("Walkthrough") beside its screenshots; Codex is a full runtime. 306 folders sit under `docs/features/`, so "300+" holds.

The landing head is edited only between the two "page head" comments, which the port script keeps. The author's structured data is a Person; the publisher stays runcastle. Checks: every page's structured data parses, the HTML parses, and a served copy of the site is looked at by the review.

The Cursor post is written only after the human approves the claims list. It reuses the posts' existing pictures (`build`, `review`, `drive`); there is no Cursor logo and none is needed, since no post uses logos. When it lands, Cursor leaves the "Also on the list" line on the compare index, the index's title gains Cursor, and the post's neighbours' "Next / Or" links stay as they are.

Left out: the social picture `og.png` still shows the old landing headline; refreshing it belongs to the picture work. The Conductor post already says Conductor is joining Meta, citing Conductor's changelog; per the brief, competitor claims on existing posts are untouched.

## Review summary

- Shipped: 2026-12-06
- 7 commits · 13 files

### Review · drive review

- Outcome: dropped

- **Conductor and T3 Code posts mention design mode only as a diagram label, not in their text** (defect, low) — fixed: b5434409 fix(site): both posts now say the agent "designs new screens in your real app" in the runcastle paragraph.
- **No scenario reaches the static site; reviewed it from a plain static server instead** (observation, low) — open
