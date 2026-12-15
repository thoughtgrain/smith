# Plan: Feed

Feed is Lookout's Reader brought into Smith as a view of its own: the feeds I follow and the ones Scout watches, read in one place, with Apple's on-device model sorting signal from hype as items arrive. Anything worth keeping becomes a Writing draft (or a knowledge note, or a session in a project) in one step.

## Where it stands

All four steps in **Order** below are built: the view, Save to…, on-device ratings, and the pattern search. The one piece left is Save to… a connected source such as Notion or Craft docs. Here's where things live, and the few calls I made along the way.

- **Data:** `packages/shared/src/feed/` reads Lookout's files and keeps Feed's own cache and state under Smith's config folder (`feed/`). It's pure enough to test without a server, so 16 tests cover parsing, rows, ratings and drafts.
- **Server:** `packages/server-core/src/handlers/rpc/feed.ts` answers the `feed:*` channels, all local-only. Ratings go through `local-model.ts`, the same model, budgets and timeouts as Writing's quick actions, so Settings → Writing picks the model for both.
- **View:** `apps/electron/src/renderer/components/feed/`, with routes in `apps/electron/src/shared/feed-route.ts`. The playground has a Feed entry with the mock's content.
- **Keys:** J, K, Space, O, M, S and R are actions in the registry (category Feed), so they show up on the shortcuts page and only fire while Feed is open and I'm not typing. The buttons say the key in their tooltips, in words.

Calls I made while building:

- **Images aren't loaded.** A remote image tells its server I read the piece, which is the opposite of what a text-only reader is for. Each one shows its description and an Open Image link instead.
- **An entry stays where it is when I read it.** Opening it in Unread marks it read, and Lookout's Reader keeps it in the list until I leave the section, so Feed does too. Otherwise J loses its place.
- **Topics are read-only here.** `topic.md` belongs to Scout and Lookout, so following a proposal or changing a topic still happens in Lookout's Topics. Feed picks the change up on its next read.
- **Following isn't rated in the background.** That's my default for the open question below: each Following entry has a Rate on This Mac button, but nothing runs on its own.
- **The sidebar lists at most ten Following feeds**, the ones with something unread. A Reeder import can bring dozens, and the Following section has them all.
- **A session in a project fills in the question and doesn't send it,** so I can add to it first. It goes through the same new-chat route as everything else, so the session lands in the project.

## Where it sits

Feed is a **sidebar item with sections**, the same pattern as Sources (APIs, MCPs, Local Folders) and Writing (Today, Drafts, Daily notes…). So it's three columns, like the rest of Smith, and Cmd+1/2/3 move between them:

| Column | What's in it |
|---|---|
| Sidebar | **Feed**, with Topics, Unread, Starred, All, each topic and its feeds, then Following |
| Middle | Entries, grouped by day: rated items first (patterns, then signal), the rest after, hype folded under a count |
| Detail | The article reduced to text, with the rating box on top and Save to… in the header |

**Topics** is Lookout's overview of what Scout follows (proposals, two weeks of what stood out, a card per topic). In Smith it's the first section of Feed, not a separate place. Lookout gave the Reader its own window so it could live on another screen; I'm starting with a view and adding a window only if I miss that.

Keys carry over from the Reader: J and K move, Space pages on, O opens in the browser, M marks read, S stars, R refreshes. Each one also gets a menu entry and a tooltip in words, never only a key.

## Where the data comes from

Smith reads what Lookout already keeps, rather than starting its own copy, so a feed added in either app shows up in both:

- **Following:** `~/.config/lookout/feeds.opml`, plain OPML, which is also how I import from Reeder or NetNewsWire.
- **Topics:** Scout's files in `~/Knowledge/Topics/<slug>/`: `topic.md` (scope, feeds, what counts as signal and hype) and the dated digests with Scout's ratings and pattern ids.
- **Entries:** fetched by Smith's server, every 30 minutes while Feed is open, and kept in a cache for 60 days. An article is fetched on this Mac and reduced to its text: no web view, no scripts, no ads. A page built by scripts comes back thin, and Feed says so and offers the browser.

## Ratings on device

The three ratings are Scout's: **hype** (loud, little substance yet), **signal** (concrete, credible, matters for the topic) and **pattern** (signal that connects to earlier items, with an id that's reused so the thread shows).

**Hype or signal, per item, as it arrives.** The topic's own definitions plus the item's title and text, cut to fit, go to the on-device model through guided generation. The answer comes back as a fixed shape: `{rating: hype | signal, why: one sentence}`. That fits easily in the 4,096-token context, runs within seconds of a refresh rather than at 3:40, and nothing leaves the Mac.

**Patterns, with a search the model writes.** A pattern needs history, and the history won't fit in 4,096 tokens, so the model asks for it:

1. For an item rated signal, the model writes a short search query: `{query}`, through guided generation.
2. Smith runs that query over Scout's digests and Feed's cache (the same ripgrep-style search `kb` uses), and keeps the top five as one line each: title, date, pattern id.
3. A second call gets the item and those five lines, and answers `{pattern: id | new | none, why}`. A match reuses the id, so "seen 4 times" works across both apps.

That's the same loop the Margin runs (ask, search, answer), with the search in TypeScript where Feed's data lives. Foundation Models' own tool calling could do steps 1 and 2 inside one session, but the search would then have to live in Swift, and the results would eat into the context. I'd only switch if the two-step version turns out too slow.

**Where Scout's ratings fit:** Scout's rating wins when both exist; the on-device rating fills in everything Scout hasn't rated, and it's marked "on device" so the two never read as equally confident. The cross-topic "what stood out these two weeks" stays with Scout, or with Flash-Next on Splash, once a night.

**What the on-device model can't do:** it's a ~3B model judging from the text alone. It can't open links, it doesn't know which sources are credible, and Apple's guardrails may decline some news. Its rating is a first pass.

## Save to…

One action on an article, with a Writing draft as the default:

- **New Writing draft:** a draft in the library, its front matter carrying the source (`source`, `feed`, `published`, and the rating). The folded front matter chip already shows those. The body starts with the rating's one-line why and a short attributed quote, never the whole article, since drafts can end up on the blog.
- **Knowledge note:** a Markdown file in `~/Knowledge/Notes`, with the same front matter as a draft. Nothing has to file it: Smith's chats find it with their own file tools, and the toast can show it in Finder.
- **A session in a project:** Lookout's Send to Crew, which asks what the item means for that project.
- **A connected source** such as Notion or Craft docs, only when one is set up.

## Order

1. Feed view on the shared feeds and Scout's ratings, no model calls.
2. Save to a Writing draft (then knowledge and a project session).
3. On-device hype and signal ratings.
4. Patterns: the query, the search, the judgement.

## Open question

In Lookout, Following feeds are never rated, so Scout and the crew never see them. Rating them on device would keep that privacy (nothing goes into `~/Knowledge`). Should on-device ratings cover Following too, or stay with topic feeds only?
