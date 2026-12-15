/**
 * Feed over RPC (`feed:*`, docs/feed/plan.md). Everything is on this machine: the feeds I follow
 * (`~/.config/lookout/feeds.opml`), Scout's topics (`~/Knowledge/Topics`), and Feed's own cache
 * and state (packages/shared/src/feed/store.ts).
 *
 * - Overview, lists and topic pages are built from those files on each call; they're small.
 * - Refresh fetches every followed and topic feed (a few at a time), at most every 30 minutes
 *   unless forced, then rates new topic entries on the local model in the background.
 * - Ratings run on the writing model (local-model.ts), so nothing leaves the Mac: hype or signal
 *   per item, then for signal a query the model writes, a search, and a pattern judgement.
 * - Save to writes a Writing draft or a knowledge note; a session in a project is started by the
 *   renderer, which owns the session flow.
 */

import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { getWritingLibraryPath } from '@craft-agent/shared/config'
import type {
  ArticleResult, DeviceRating, FeedList, FeedOverview, FeedRating, FeedRow, FeedSection, FeedTopicDetail, RateResult, SaveResult,
} from '@craft-agent/shared/feed/types'
import { pushTyped, type RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import { createLocalModel } from './local-model'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.feed.GET_OVERVIEW,
  RPC_CHANNELS.feed.LIST,
  RPC_CHANNELS.feed.REFRESH,
  RPC_CHANNELS.feed.GET_ARTICLE,
  RPC_CHANNELS.feed.SET_READ,
  RPC_CHANNELS.feed.SET_STARRED,
  RPC_CHANNELS.feed.GET_TOPIC,
  RPC_CHANNELS.feed.GET_RATING,
  RPC_CHANNELS.feed.RATE,
  RPC_CHANNELS.feed.CORRECT,
  RPC_CHANNELS.feed.SAVE,
] as const

/** Feeds aren't fetched again sooner than this unless I press Refresh */
const REFRESH_EVERY_MS = 30 * 60_000
/** New topic entries rated in the background after a refresh, newest first */
const AUTO_RATE_LIMIT = 30

/** ~/Knowledge (or $KNOWLEDGE_DIR): Scout's topics are read from it and Knowledge notes go into it */
export function knowledgeRoot(): string {
  return process.env.KNOWLEDGE_DIR ? resolve(process.env.KNOWLEDGE_DIR) : join(homedir(), 'Knowledge')
}

export function registerFeedHandlers(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger
  const model = createLocalModel(deps)

  async function lib() {
    return import('@craft-agent/shared/feed')
  }

  /** Everything Feed shows, read fresh */
  async function load() {
    const f = await lib()
    const [scout, subscriptions, state] = await Promise.all([
      f.readScoutFiles(join(knowledgeRoot(), 'Topics')),
      f.readSubscriptions(),
      f.readState(),
    ])
    const followed = scout.topics.filter(t => t.status === 'active' || t.status === 'paused')
    const entries: Record<string, import('@craft-agent/shared/feed/types').FeedEntry[]> = {}
    for (const slug of [...followed.map(t => t.slug), f.FOLLOWING_SLUG]) entries[slug] = await f.readCached(slug)
    const data = {
      topics: scout.topics, items: scout.items, entries, subscriptions, state,
      ...(scout.lastRun ? { lastScoutRun: scout.lastRun } : {}), hasTopics: scout.present,
    }
    return { f, data, rows: f.buildRows(data), followed }
  }

  function changed(kind: 'refreshed' | 'state' | 'rated'): void {
    pushTyped(server, RPC_CHANNELS.feed.CHANGED, { to: 'all' }, { kind })
  }

  // MARK: Reading

  server.handle(RPC_CHANNELS.feed.GET_OVERVIEW, async (): Promise<FeedOverview> => {
    const { f, data, rows } = await load()
    return f.buildOverview(data, rows)
  })

  server.handle(RPC_CHANNELS.feed.LIST, async (_ctx, section: FeedSection): Promise<FeedList> => {
    const { f, rows } = await load()
    return { section, rows: f.rowsForSection(rows, section) }
  })

  server.handle(RPC_CHANNELS.feed.GET_TOPIC, async (_ctx, slug: string): Promise<FeedTopicDetail | null> => {
    const { f, data, rows } = await load()
    return f.topicDetail(data, rows, String(slug))
  })

  server.handle(RPC_CHANNELS.feed.GET_ARTICLE, async (_ctx, url: string): Promise<ArticleResult> =>
    (await lib()).loadArticle(String(url)))

  server.handle(RPC_CHANNELS.feed.GET_RATING, async (_ctx, id: string): Promise<DeviceRating | null> =>
    (await (await lib()).readState()).ratings[String(id)] ?? null)

  // MARK: State

  // One write at a time, so two quick marks never lose each other
  let stateChain: Promise<unknown> = Promise.resolve()
  function withState<T>(fn: (state: import('@craft-agent/shared/feed').FeedState) => T | Promise<T>): Promise<T> {
    const run = stateChain.then(async () => {
      const f = await lib()
      const state = await f.readState()
      const result = await fn(state)
      await f.writeState(state)
      return result
    })
    stateChain = run.catch(() => undefined)
    return run
  }

  server.handle(RPC_CHANNELS.feed.SET_READ, async (_ctx, ids: string[], read: boolean) => {
    const list = (Array.isArray(ids) ? ids : []).map(String)
    await withState(state => {
      const set = new Set(state.read)
      for (const id of list) read ? set.add(id) : set.delete(id)
      state.read = [...set]
    })
    changed('state')
  })

  server.handle(RPC_CHANNELS.feed.SET_STARRED, async (_ctx, id: string, starred: boolean) => {
    const today = new Date().toISOString().slice(0, 10)
    await withState(state => {
      if (starred) state.starred[String(id)] = today
      else delete state.starred[String(id)]
    })
    changed('state')
  })

  // MARK: Refresh

  let refreshing: Promise<FeedOverview> | null = null

  async function refresh(force: boolean): Promise<FeedOverview> {
    const { f, followed, data } = await load()
    const fresh = data.state.refreshedAt && Date.now() - data.state.refreshedAt < REFRESH_EVERY_MS
    if (fresh && !force) {
      const again = await load()
      return f.buildOverview(again.data, again.rows)
    }
    const groups = [
      ...followed.filter(t => t.status === 'active').map(t => ({ slug: t.slug, feeds: t.feeds.map(x => ({ url: x.url, title: x.note && !x.note.startsWith('(Scout,') ? x.note : '' })) })),
      { slug: f.FOLLOWING_SLUG, feeds: data.subscriptions.map(s => ({ url: s.url, title: s.title })) },
    ]
    const { failures } = await f.refreshGroups(groups)
    await withState(state => {
      state.failures = failures
      state.refreshedAt = Date.now()
    })
    changed('refreshed')
    void autoRate()
    const after = await load()
    return f.buildOverview(after.data, after.rows)
  }

  server.handle(RPC_CHANNELS.feed.REFRESH, async (_ctx, options?: { force?: boolean }) => {
    if (!refreshing) refreshing = refresh(options?.force === true).finally(() => { refreshing = null })
    return refreshing
  })

  // MARK: Ratings

  /** Rates one row on the local model: hype or signal, then, for signal, the pattern search */
  async function rateRow(id: string): Promise<RateResult> {
    if (!model.engine()) return { ok: false, reason: 'noModel' }
    const { f, data, rows } = await load()
    const row = rows.find(r => r.id === id)
    if (!row) return { ok: false, reason: 'error', message: 'That item is no longer in Feed' }
    const topic = data.topics.find(t => t.slug === row.slug)
    try {
      // The article's text when it's cached or quick to get; the feed's summary otherwise
      const article = await f.loadArticle(row.link).catch(() => null)
      const text = article && article.ok && !article.article.thin ? f.articleText(article.article) : row.summary
      const rated = await model.ask(f.buildRatingPrompt(topic, row, text), `feed-rate`, 'feedRating')
      const parsed = f.parseRating(rated?.text)
      if (!rated || !parsed) return { ok: false, reason: 'error', message: "The model answered, but not with a rating" }
      const rating: DeviceRating = { rating: parsed.rating, why: parsed.why, model: rated.model, at: Date.now() }
      if (parsed.rating === 'signal') await findPattern(row, rating, data.items, rows)
      await withState(state => { state.ratings[id] = rating })
      changed('rated')
      return { ok: true, rating }
    } catch (err) {
      log?.warn?.('[feed] rating failed:', err)
      return { ok: false, reason: 'error', message: err instanceof Error ? err.message : String(err) }
    }
  }

  /** The model writes a query, Feed searches, the model judges; the rating gains a pattern */
  async function findPattern(row: FeedRow, rating: DeviceRating, items: import('@craft-agent/shared/feed/types').ScoutItem[], rows: FeedRow[]): Promise<void> {
    const f = await lib()
    const asked = await model.ask(f.buildQueryPrompt(undefined, row, rating.why), 'feed-query', 'feedQuery')
    const query = f.parseQuery(asked?.text)
    if (!query) return
    const candidates = f.searchEarlier(query, row.slug, row.id, items, rows)
    if (!candidates.length) {
      rating.search = { query, matches: [] }
      return
    }
    const judged = await model.ask(f.buildPatternPrompt(row, rating.why, candidates), 'feed-pattern', 'feedPattern')
    const judgement = f.parsePattern(judged?.text, candidates)
    rating.search = {
      query,
      matches: candidates.map((c, i) => ({ id: c.id, title: c.title, date: c.date, ...(c.pattern ? { pattern: c.pattern } : {}), matched: !!judgement?.matched.includes(i) })),
    }
    if (judgement?.pattern) {
      rating.rating = 'pattern'
      rating.pattern = judgement.pattern
      if (judgement.name) rating.patternName = judgement.name
      if (judgement.why) rating.why = judgement.why
    }
  }

  let autoRating = false
  /** After a refresh: the newest unrated topic entries, one at a time, while a model is there */
  async function autoRate(): Promise<void> {
    if (autoRating || !model.engine()) return
    autoRating = true
    try {
      const { f, rows } = await load()
      const todo = rows.filter(r => r.slug !== f.FOLLOWING_SLUG && !r.rating && !r.read).slice(0, AUTO_RATE_LIMIT)
      for (const row of todo) {
        const result = await rateRow(row.id)
        if (!result.ok && result.reason === 'noModel') break
      }
    } finally {
      autoRating = false
    }
  }

  server.handle(RPC_CHANNELS.feed.RATE, async (_ctx, id: string): Promise<RateResult> => rateRow(String(id)))

  /** "Keep the Pattern", "Just Signal", "It's Hype": my correction wins, and is kept */
  server.handle(RPC_CHANNELS.feed.CORRECT, async (_ctx, id: string, rating: FeedRating | 'keep') => {
    await withState(state => {
      const current = state.ratings[String(id)]
      if (!current) return
      if (rating === 'keep') { current.corrected = true; return }
      if (rating !== 'signal' && rating !== 'hype') return
      const { pattern: _pattern, patternName: _name, ...rest } = current
      state.ratings[String(id)] = { ...rest, rating, corrected: true }
    })
    changed('rated')
  })

  // MARK: Save to

  server.handle(RPC_CHANNELS.feed.SAVE, async (_ctx, id: string, target: 'draft' | 'knowledge'): Promise<SaveResult> => {
    const { f, rows, data } = await load()
    const row = rows.find(r => r.id === String(id))
    if (!row) return { ok: false, reason: 'That item is no longer in Feed' }
    const article = await f.loadArticle(row.link).then(a => (a.ok ? a.article : null)).catch(() => null)
    const device = data.state.ratings[row.id]
    const words = device?.patternName ?? (row.rating?.pattern ? f.patternName(row.rating.pattern) : undefined)
    const markdown = f.draftFromRow(row, article, words)
    try {
      if (target === 'draft') {
        const w = await import('@craft-agent/shared/writing')
        const root = resolve(getWritingLibraryPath() ?? w.DEFAULT_WRITING_LIBRARY)
        await w.ensureLibrary(root)
        const path = await w.createWritingDraft(root, row.title, '', new Date(), markdown)
        await withState(state => { if (!state.read.includes(row.id)) state.read.push(row.id) })
        changed('state')
        return { ok: true, target: 'draft', path }
      }
      if (target === 'knowledge') {
        // A plain Markdown note in ~/Knowledge/Notes, with the same front matter as a draft (source,
        // feed, date, rating). Nothing has to file it: it's searchable where it lands, by me in
        // Finder and by Smith's chats with their own file tools.
        const notes = join(knowledgeRoot(), 'Notes')
        await mkdir(notes, { recursive: true })
        const stem = `${new Date().toISOString().slice(0, 10)}-${f.slugFromTitle(row.title)}`
        let file = join(notes, `${stem}.md`)
        for (let n = 2; existsSync(file) && n < 100; n++) file = join(notes, `${stem}-${n}.md`)
        await writeFile(file, markdown, { encoding: 'utf8', flag: 'wx' })
        return { ok: true, target: 'knowledge', path: file }
      }
      return { ok: false, reason: 'Unknown place to save to' }
    } catch (err) {
      log?.warn?.('[feed] save failed:', err)
      return { ok: false, reason: err instanceof Error ? err.message : String(err) }
    }
  })
}
