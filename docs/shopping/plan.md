# Plan: Shopping

Shopping is a sidebar view for buying things with an agent's help, without the agent ever buying anything. I ask for something, it searches the web and comes back with products as cards. When I'm choosing between a few, it builds me a picker: a view made for that one decision. A picker I want to keep an eye on gets frozen into a watch, which rechecks prices on a schedule and shows the products I'm watching the way Feed shows topics. And the Quince outfit maker lives here too, as the first store with its own tool: its catalog and looks on this Mac, its stylist and sync, and a Publish button that pushes it to GitHub Pages.

## Progress

- **Steps 1 to 3 (14 Dec).** The `shopping` feature module, the `shopping:*` channels, the view with all four sections, the two skills (`shopping-find`, `shopping-picker`), watches with the scheduled price check, and the outfit maker bundled with Set up, its tasks and Publish. 12 tests in `packages/shared/src/shopping/__tests__` cover reading prices, robots.txt, the check loop, freezing, a real scheduled check run against a local server, and Set up plus the publish preview on a real git repository. I drove the view in the playground (`playground/registry/shopping.tsx`): freezing a picker, Check now, a task run, and creating the repository.
- **Still to do:** a first run in the real app on the Mac (a real chat building a picker, and Publish against GitHub).

## Calls I made while building

- **A price is only what the page states for programs.** The check reads a product's JSON-LD offer or its price meta tags and nothing else; a page without them is "no readable price", never a guess scraped from the text. Most stores publish one of the two because search engines read them.
- **The check asks robots.txt first and introduces itself.** Its user agent says what it is (`SmithPriceCheck/1`, a personal price watch), it reads each store's robots.txt once per run, it waits two seconds between requests to the same store, and a 401, 403 or 429 means it stops asking that store for the rest of the run. Each outcome is a state the board shows in words.
- **One check script, generated.** A watch's refresh runs `shopping/check-prices.ts` in the workspace. It's written from `check-script.ts`: the check functions' own source, then the page data writer's body from `pages/data-write.ts`, which I split out so both scripts store data with the same SQL. It imports nothing at run time, so it works in dev and packaged builds.
- **Pickers stay pages.** Nothing about a picker lives outside its page: the `shopping` value in its data says it's one, and a freeze adds the watch to that value plus a refresh schedule. Deleting the page deletes the picker; Pages' own view opens it.
- **Long work runs in the background.** RPC calls time out at 30 seconds and a sync can take half an hour, so Check now, the outfit maker's tasks and Publish return at once and report their end as a push.

## What it reuses instead of building

Smith already has most of the moving parts, so Shopping is mostly a view over them:

| Need | What Smith has | How Shopping uses it |
|---|---|---|
| A view built for one decision | **Pages** (`packages/shared/src/pages/`): self-contained HTML mini apps with a data snapshot, rendered sandboxed | A picker is a `live` page, made by the agent with `create_page`, tagged as Shopping's |
| Checking prices on a schedule | Page `refresh` (a cron the scheduler runs) and `write_page_data` series | A watch is a picker with a refresh schedule; each price is a series, so history charts for free |
| The agent doing the looking | Sessions, web search and fetch, skills | A Shopping session with a bundled `shopping` skill that says how to search, what a product card holds, and how to build a picker |
| Running the outfit maker's scripts | Bash in a session, Workbench's project handling | The Quince section runs `npm run sync` (dry run), `check` and `build` in the project folder |
| Publishing | `git` and `gh` | Publish commits and, after I confirm the summary, pushes; the repo's own workflow deploys to Pages |

So the new code is the view, a small store for products I'm watching, the skill, and the Quince section. Nothing new fetches on its own: every check is either me asking or a schedule I turned on.

## Where it sits

A sidebar item with sections, like Feed and Writing:

| Section | What's in it |
|---|---|
| **Ask** | A composer at the top ("I need rain boots under $150, wide fit") that starts a Shopping session; finds come back as cards |
| **Pickers** | The decision views I've had built, newest first; open one to see it full size |
| **Watching** | Frozen views as a board: each watched product with its current price, the change since I froze it, and a sparkline. A topic-like card per watch |
| **Quince** | The outfit maker: looks, catalog status, the last sync report, and Run sync, Check, Preview and Publish |

## The pieces

- **Store** (`packages/shared/src/shopping/`): `watch.json` in the workspace's `shopping/` folder, the products I'm watching (title, store, URL, price when frozen, the watch they belong to, which page holds their history). Pure and tested like Feed's store. Price history stays in the page's series, not here, so there's one copy.
- **RPC** (`packages/server-core/src/handlers/rpc/shopping.ts`, channels `shopping:*`, behind a new `shopping` feature module): list watches and pickers, freeze a picker, unfreeze, recheck now, and the Quince actions.
- **Skill** (`apps/electron/resources/skills/shopping/SKILL.md`): how to search across stores, the product card shape, picker layouts (compare table, side by side, a ranked shortlist), and the rules below.
- **View** (`apps/electron/src/renderer/components/shopping/`): the four sections; pickers and watches render through the existing `PageFrame`.
- **Quince** (`apps/electron/resources/shopping/quince-outfits/`): the project ships inside Smith. The first time I open the Quince section, Set up copies it to a folder I pick (default `~/Projects/quince-outfits`), runs `git init` and `npm install`, and from then on works on that copy. Publish needs a GitHub repo: the first Publish offers to create one with `gh` (shown, then confirmed), and after that it's commit, summary, confirm, push.

## Rules

- **Buying stays with me.** The agent finds, compares and watches; it never adds to a cart, checks out or enters payment details. Every card links to the store's own page.
- **No working around stores.** A store page that blocks automated reading is reported as unreadable and left alone, never retried through another route. Quince's sync already works this way (two requests at a time, a pause between, refuses to write if 40% look gone).
- **Local first.** Watches, pickers and history live in the workspace. Checks run from this Mac only when I ask or on a schedule I set, and the default schedule is once a day.
- **Accessible like the rest.** Every card has its price and store in words, changes are never shown by colour alone (an arrow glyph and the amount), and the board is a list with headings, not a grid only a pointer can read.

## Order

1. The `shopping` module, store and RPC, and the view with Ask and Pickers (sessions plus the skill; pickers are pages).
2. Watching: freeze a picker into a watch, the board, recheck now, the daily schedule.
3. Quince: bundle the project, Set up, sync dry run, check, preview, and Publish with the confirm step.
4. The playground entry, the notes and the README paragraph.
