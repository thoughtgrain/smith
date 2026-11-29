/**
 * Feed's types (docs/feed/plan.md): Lookout's Reader as a Smith view. Pure, so the renderer
 * can import them.
 *
 * Feed reads what Lookout already keeps, so a feed added in either app shows up in both:
 * - Following: `~/.config/lookout/feeds.opml`;
 * - Topics: Scout's `~/knowledge/topics/<slug>/topic.md` and its nightly `digests/<date>.md`.
 * Entries, articles and Feed's own state (read, starred, on-device ratings) live in Smith's
 * config folder, under `feed/`.
 */

/** Scout's three ratings, in the order they sort: patterns first */
export type FeedRating = 'pattern' | 'signal' | 'hype'

export const FEED_RATINGS: readonly FeedRating[] = ['pattern', 'signal', 'hype']

/** One topic Scout follows, from its topic.md */
export interface FeedTopic {
  slug: string
  name: string
  status: 'proposed' | 'active' | 'paused' | 'dropped'
  /** The paragraph under the title */
  summary: string
  scope?: string
  signalLooksLike: string[]
  hypeLooksLike: string[]
  feeds: Array<{ url: string; note: string }>
  projects: string[]
  /** For a proposal: Scout's or the manager's note on why */
  proposalNote?: string
  created?: string
}

/** One rated item from a Scout digest */
export interface ScoutItem {
  topicSlug: string
  /** The digest's night, yyyy-mm-dd */
  date: string
  rating: FeedRating
  title: string
  link: string
  outlet?: string
  published?: string
  pattern?: string
  projects: string[]
  why?: string
  summary?: string
}

/** A digest's numbers for one topic and night */
export interface DigestNight {
  topicSlug: string
  date: string
  checked: number
}

/** A feed I follow just to read: no topic, no Scout */
export interface Subscription {
  url: string
  title: string
  siteUrl?: string
}

/** Entries from Following are cached under this one name, beside the topics' */
export const FOLLOWING_SLUG = '~following'

/** One entry from a feed */
export interface FeedEntry {
  /** A topic's slug, or FOLLOWING_SLUG */
  slug: string
  feedUrl: string
  feedTitle: string
  title: string
  link: string
  /** ISO date, when the feed gave one */
  published?: string
  /** Plain text, short */
  summary: string
}

/** The same key Lookout uses: read and starred state follow it */
export function entryId(slug: string, link: string): string {
  return `${slug}|${link}`
}

/** A rating from the on-device model, kept in Feed's state */
export interface DeviceRating {
  rating: FeedRating
  why: string
  /** A pattern id: one of Scout's, or a new one the model named */
  pattern?: string
  /** The pattern's name in words, when the model named a new one */
  patternName?: string
  /** How the pattern was found: the query, and what came back */
  search?: { query: string; matches: Array<{ id: string; title: string; date: string; pattern?: string; matched: boolean }> }
  model: string
  at: number
  /** Set when I correct it ("Just Signal", "It's Hype") */
  corrected?: boolean
}

/** Who rated a row */
export type RatingSource = 'scout' | 'device'

/** A row in the list: an entry (or a Scout item with no entry), with what's known about it */
export interface FeedRow {
  id: string
  slug: string
  /** The topic's name, or "Following" */
  topicName: string
  feedUrl?: string
  /** The feed's name, or the outlet Scout gave */
  source: string
  title: string
  link: string
  published?: string
  /** Local day, yyyy-mm-dd: the published date, or the digest's night */
  day: string
  summary: string
  rating?: {
    rating: FeedRating
    by: RatingSource
    why?: string
    pattern?: string
    /** How many items share the pattern, this one included */
    patternSeen?: number
    projects: string[]
  }
  read: boolean
  starred: boolean
}

/**
 * The sections in the sidebar. `topic:<slug>` is one topic's entries, `feed:<url>` one followed
 * feed's, `following` all of them; `topics` is the overview page.
 */
export type FeedSection = 'topics' | 'unread' | 'starred' | 'all' | 'following' | `topic:${string}` | `feed:${string}`

export const FEED_SECTIONS = ['topics', 'unread', 'starred', 'all', 'following'] as const

/** What the sidebar shows: names and unread counts */
export interface FeedOverview {
  topics: Array<{ slug: string; name: string; status: FeedTopic['status']; unread: number; patterns: number; feeds: number }>
  following: Array<{ url: string; title: string; unread: number }>
  counts: { unread: number; starred: number; all: number; proposals: number }
  lastScoutRun?: string
  /** False when ~/knowledge/topics isn't there (Scout isn't set up) */
  hasTopics: boolean
  /** Feeds that didn't refresh last time, with why */
  failures: Array<{ feedUrl: string; reason: string }>
  refreshedAt?: number
}

/** The rows for one section, newest day first */
export interface FeedList {
  section: FeedSection
  rows: FeedRow[]
}

/** An article reduced to what's worth reading, with no scripts run */
export type ArticleBlock =
  | { type: 'heading'; text: string; level: number }
  | { type: 'paragraph'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'listItem'; text: string }
  | { type: 'code'; text: string }
  | { type: 'image'; src: string; alt: string }

export interface ReadableArticle {
  url: string
  title: string
  byline?: string
  blocks: ArticleBlock[]
  wordCount: number
  /** Too little came through to be the article (a script-built page, a cookie wall) */
  thin: boolean
}

export type ArticleResult = { ok: true; article: ReadableArticle } | { ok: false; reason: string }

/** One topic in full, for the Topics page */
export interface FeedTopicDetail {
  topic: FeedTopic
  /** Two weeks of what stood out: patterns (with how often seen) and signal, newest first */
  stoodOut: Array<{ rating: FeedRating; title: string; why?: string; pattern?: string; seen: number; link: string; date: string }>
  feeds: Array<{ url: string; name: string; unread: number }>
}

/** Where Save to puts an article */
export type SaveTarget = 'draft' | 'knowledge' | 'project'

export type SaveResult =
  | { ok: true; target: 'draft'; path: string }
  | { ok: true; target: 'knowledge'; path: string; filed: boolean }
  | { ok: true; target: 'project'; sessionId: string }
  | { ok: false; reason: string }

/** The result of rating one row on device */
export type RateResult =
  | { ok: true; rating: DeviceRating }
  | { ok: false; reason: 'noModel' | 'error'; message?: string }

export interface FeedChangedEvent {
  kind: 'refreshed' | 'state' | 'rated'
}
