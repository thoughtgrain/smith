# Plan: Feed

Feed is Lookout's Reader brought into Craft as a view of its own: the feeds I follow and the ones Scout watches, read in one place, with Apple's on-device model sorting signal from hype as items arrive. Anything worth keeping becomes a Writing draft (or a knowledge note, or a session in a project) in one step.

Nothing here is built yet. It's the next thing after the Writing view's steps 1 to 8.

## Where it sits

Feed is a **sidebar item with sections**, the same pattern as Sources (APIs, MCPs, Local Folders) and Writing (Today, Drafts, Daily notes…). So it's three columns, like the rest of Craft, and Cmd+1/2/3 move between them:

| Column | What's in it |
|---|---|
| Sidebar | **Feed**, with Topics, Unread, Starred, All, each topic and its feeds, then Following |
| Middle | Entries, grouped by day: rated items first (patterns, then signal), the rest after, hype folded under a count |
| Detail | The article reduced to text, with the rating box on top and Save to… in the header |

**Topics** is Lookout's overview of what Scout follows (proposals, two weeks of what stood out, a card per topic). In Craft it's the first section of Feed, not a separate place. Lookout gave the Reader its own window so it could live on another screen; I'm starting with a view and adding a window only if I miss that.

Keys carry over from the Reader: J and K move, Space pages on, O opens in the browser, M marks read, S stars, R refreshes. Each one also gets a menu entry and a tooltip in words, never only a key.

## Where the data comes from

Craft reads what Lookout already keeps, rather than starting its own copy, so a feed added in either app shows up in both:

- **Following:** `~/.config/lookout/feeds.opml`, plain OPML, which is also how I import from Reeder or NetNewsWire.
- **Topics:** Scout's files in `~/knowledge/topics/<slug>/`: `topic.md` (scope, feeds, what counts as signal and hype) and the dated digests with Scout's ratings and pattern ids.
- **Entries:** fetched by Craft's server, every 30 minutes while Feed is open, and kept in a cache for 60 days. An article is fetched on this Mac and reduced to its text: no web view, no scripts, no ads. A page built by scripts comes back thin, and Feed says so and offers the browser.

## Ratings on device

The three ratings are Scout's: **hype** (loud, little substance yet), **signal** (concrete, credible, matters for the topic) and **pattern** (signal that connects to earlier items, with an id that's reused so the thread shows).

**Hype or signal, per item, as it arrives.** The topic's own definitions plus the item's title and text, cut to fit, go to the on-device model through guided generation. The answer comes back as a fixed shape: `{rating: hype | signal, why: one sentence}`. That fits easily in the 4,096-token context, runs within seconds of a refresh rather than at 3:40, and nothing leaves the Mac.

**Patterns, with a search the model writes.** A pattern needs history, and the history won't fit in 4,096 tokens, so the model asks for it:

1. For an item rated signal, the model writes a short search query: `{query}`, through guided generation.
2. Craft runs that query over Scout's digests and Feed's cache (the same ripgrep-style search `kb` uses), and keeps the top five as one line each: title, date, pattern id.
3. A second call gets the item and those five lines, and answers `{pattern: id | new | none, why}`. A match reuses the id, so "seen 4 times" works across both apps.

That's the same loop the Margin runs (ask, search, answer), with the search in TypeScript where Feed's data lives. Foundation Models' own tool calling could do steps 1 and 2 inside one session, but the search would then have to live in Swift, and the results would eat into the context. I'd only switch if the two-step version turns out too slow.

**Where Scout's ratings fit:** Scout's rating wins when both exist; the on-device rating fills in everything Scout hasn't rated, and it's marked "on device" so the two never read as equally confident. The cross-topic "what stood out these two weeks" stays with Scout, or with Flash-Next on Splash, once a night.

**What the on-device model can't do:** it's a ~3B model judging from the text alone. It can't open links, it doesn't know which sources are credible, and Apple's guardrails may decline some news. Its rating is a first pass.

## Save to…

One action on an article, with a Writing draft as the default:

- **New Writing draft:** a draft in the library, its front matter carrying the source (`source`, `feed`, `published`, and the rating). The folded front matter chip already shows those. The body starts with the rating's one-line why and a short attributed quote, never the whole article, since drafts can end up on the blog.
- **Knowledge note:** `kb add` into `~/knowledge`, so the crew's search finds it.
- **A session in a project:** Lookout's Send to Crew, which asks what the item means for that project.
- **A connected source** such as Notion or Craft docs, only when one is set up.

## Order

1. Feed view on the shared feeds and Scout's ratings, no model calls.
2. Save to a Writing draft (then knowledge and a project session).
3. On-device hype and signal ratings.
4. Patterns: the query, the search, the judgement.

## Open question

In Lookout, Following feeds are never rated, so Scout and the crew never see them. Rating them on device would keep that privacy (nothing goes into `~/knowledge`). Should on-device ratings cover Following too, or stay with topic feeds only?
