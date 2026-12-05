/**
 * Feed's data hooks. Everything comes from the `feed:*` RPC (server-core handlers/rpc/feed.ts),
 * and every hook reloads on `feed:changed`, so a refresh, a rating or a mark in another window
 * shows up everywhere.
 *
 * The overview (sidebar counts, topic cards) is one shared store: the sidebar and the middle
 * column read the same copy instead of each asking for it. Refreshing the feeds themselves, a
 * network job, only runs while Feed is on screen (useFeedRefresh): at most every 30 minutes,
 * which the server enforces too, or when I ask.
 */

import * as React from 'react'
import type {
  ArticleResult, DeviceRating, FeedChangedEvent, FeedList, FeedOverview, FeedRow, FeedTopicDetail,
} from '@craft-agent/shared/feed/types'
import type { FeedSection } from '../../../shared/types'

/** While Feed is open it refreshes this often; the server skips a refresh that's sooner */
export const REFRESH_EVERY_MS = 30 * 60_000

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

// MARK: The shared overview

interface OverviewState {
  overview: FeedOverview | null
  error: string | null
  refreshing: boolean
}

let overviewState: OverviewState = { overview: null, error: null, refreshing: false }
const listeners = new Set<() => void>()
let loading: Promise<void> | null = null
let unsubscribe: (() => void) | null = null

function setOverview(next: Partial<OverviewState>): void {
  overviewState = { ...overviewState, ...next }
  for (const listener of listeners) listener()
}

function loadOverview(): Promise<void> {
  if (!loading) {
    loading = window.electronAPI.getFeedOverview()
      .then(overview => setOverview({ overview, error: null }))
      .catch(err => setOverview({ error: message(err) }))
      .finally(() => { loading = null })
  }
  return loading
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    void loadOverview()
    unsubscribe = window.electronAPI.onFeedChanged(() => void loadOverview())
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      unsubscribe?.()
      unsubscribe = null
    }
  }
}

/** Fetches the feeds; `force` skips the 30-minute wait (the Refresh button, R) */
export async function refreshFeed(force: boolean): Promise<void> {
  if (overviewState.refreshing) return
  setOverview({ refreshing: true })
  try {
    const overview = await window.electronAPI.refreshFeed({ force })
    setOverview({ overview, error: null })
  } catch (err) {
    setOverview({ error: message(err) })
  } finally {
    setOverview({ refreshing: false })
  }
}

const NO_SUBSCRIBE = () => () => undefined
const EMPTY: OverviewState = { overview: null, error: null, refreshing: false }

/** Feed's counts, shared. `enabled` false (Feed turned off) neither loads nor listens */
export function useFeedOverview(enabled = true): OverviewState {
  const state = React.useSyncExternalStore(enabled ? subscribe : NO_SUBSCRIBE, () => overviewState, () => overviewState)
  return enabled ? state : EMPTY
}

/** Keeps the feeds fresh while the component that calls it is mounted (Feed's navigator) */
export function useFeedRefresh(): void {
  React.useEffect(() => {
    void refreshFeed(false)
    const timer = setInterval(() => void refreshFeed(false), REFRESH_EVERY_MS)
    return () => clearInterval(timer)
  }, [])
}

// MARK: One-off loads that follow changes

function useLoad<T>(key: string | null, load: (key: string) => Promise<T>, reloadOn?: (event: FeedChangedEvent) => boolean) {
  const [state, setState] = React.useState<{ key: string | null; value: T | null; error: string | null }>({ key: null, value: null, error: null })
  const loadRef = React.useRef(load)
  loadRef.current = load
  const reloadRef = React.useRef(reloadOn)
  reloadRef.current = reloadOn

  const run = React.useCallback((k: string) => {
    loadRef.current(k)
      .then(value => setState(s => (k === key ? { key: k, value, error: null } : s)))
      .catch(err => setState(s => (k === key ? { key: k, value: s.key === k ? s.value : null, error: message(err) } : s)))
  }, [key])

  React.useEffect(() => {
    if (key === null) return
    run(key)
    return window.electronAPI.onFeedChanged(event => {
      if (!reloadRef.current || reloadRef.current(event)) run(key)
    })
  }, [key, run])

  // A value for another key is never shown, so switching entries never flashes the old one
  const current = state.key === key
  return { value: current ? state.value : null, error: current ? state.error : null, loading: key !== null && !current, reload: () => key !== null && run(key) }
}

/**
 * Rows that leave a list while I'm in it stay until I leave the section, as in Lookout's Reader:
 * an entry I open in Unread is marked read, and it would otherwise vanish under the cursor (and
 * J would lose its place). They stay where they were, with their new state. Fresh rows keep the
 * server's order; new arrivals land after them.
 */
export function keepVanished(previous: FeedRow[] | null, fresh: FeedRow[], section: FeedSection): FeedRow[] {
  if (!previous || (section !== 'unread' && section !== 'starred')) return fresh
  const freshById = new Map(fresh.map(r => [r.id, r]))
  const kept = previous.map(r => freshById.get(r.id) ?? (section === 'unread' ? { ...r, read: true } : { ...r, starred: false }))
  const seen = new Set(previous.map(r => r.id))
  return [...kept, ...fresh.filter(r => !seen.has(r.id))]
}

export function useFeedList(section: FeedSection) {
  const { value, error, loading, reload } = useLoad<FeedList>(section, s => window.electronAPI.listFeed(s as FeedSection))
  const shown = React.useRef<{ section: FeedSection; rows: FeedRow[] } | null>(null)
  const rows = React.useMemo(() => {
    if (!value) return null
    const previous = shown.current?.section === section ? shown.current.rows : null
    return keepVanished(previous, value.rows, section)
  }, [value, section])
  React.useEffect(() => {
    if (rows) {
      shown.current = { section, rows }
      rememberRows(rows)
    }
  }, [rows, section])
  return { rows, error, loading, reload }
}

// MARK: The open entry

const rowCache = new Map<string, FeedRow>()
const rowListeners = new Set<() => void>()

/** The list's rows, so the article pane shows the same row the list does, without a fetch */
export function rememberRows(rows: FeedRow[]): void {
  for (const row of rows) rowCache.set(row.id, row)
  for (const listener of rowListeners) listener()
}

/**
 * One entry, as the list last showed it. Opened from a link with no list loaded, it's looked up
 * in All once.
 */
export function useFeedRow(id: string | null): { row: FeedRow | null; missing: boolean } {
  const row = React.useSyncExternalStore(
    React.useCallback((listener: () => void) => { rowListeners.add(listener); return () => { rowListeners.delete(listener) } }, []),
    () => (id ? rowCache.get(id) ?? null : null),
  )
  const [missing, setMissing] = React.useState(false)
  React.useEffect(() => {
    setMissing(false)
    if (!id || rowCache.has(id)) return
    let live = true
    window.electronAPI.listFeed('all')
      .then(list => {
        rememberRows(list.rows)
        if (live && !rowCache.has(id)) setMissing(true)
      })
      .catch(() => live && setMissing(true))
    return () => { live = false }
  }, [id])
  return { row, missing }
}

export function useFeedTopic(slug: string | null) {
  const { value, error, loading } = useLoad<FeedTopicDetail | null>(slug, s => window.electronAPI.getFeedTopic(s))
  return { detail: value, error, loading }
}

/** The article, reduced to text. Loaded once per URL: state changes don't touch it */
export function useFeedArticle(url: string | null) {
  const { value, error, loading } = useLoad<ArticleResult>(url, u => window.electronAPI.getFeedArticle(u), () => false)
  return { result: value, error, loading }
}

/** The on-device rating's details (the search it ran), for "How it found the pattern" */
export function useDeviceRating(id: string | null) {
  const { value } = useLoad<DeviceRating | null>(id, i => window.electronAPI.getFeedRating(i), event => event.kind === 'rated')
  return value
}
