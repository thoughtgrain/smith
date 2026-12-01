/**
 * Feed's own files, in Smith's config folder under `feed/` (never in ~/Knowledge, which Scout
 * owns, and never in Lookout's settings):
 *
 *   feed/cache/<slug>.json      entries per topic (and `~following`), 60 days, newest first
 *   feed/articles/<hash>.json   articles already reduced to text
 *   feed/state.json             read, starred, on-device ratings, the last refresh's failures
 *
 * Read and starred state are kept by Lookout's key (`slug|link`), so a row and Scout's item for
 * the same link share them.
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { CONFIG_DIR } from '../config/paths.ts'
import { readableArticle } from './article.ts'
import { parseFeed } from './parse.ts'
import type { ArticleResult, DeviceRating, FeedEntry, ReadableArticle } from './types.ts'

export const ENTRY_DAYS = 60
const MAX_ENTRIES_PER_SLUG = 600
/** Feeds fetched at once */
const AT_ONCE = 8
const FETCH_TIMEOUT_MS = 20_000
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Smith-Feed/1.0'

export interface FeedState {
  read: string[]
  /** id → the day it was starred */
  starred: Record<string, string>
  ratings: Record<string, DeviceRating>
  failures: Array<{ feedUrl: string; reason: string }>
  refreshedAt?: number
}

export function feedDir(base = CONFIG_DIR): string {
  return join(base, 'feed')
}

async function writeAtomic(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, path)
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

// MARK: State

export async function readState(dir = feedDir()): Promise<FeedState> {
  const raw = await readJson<Partial<FeedState>>(join(dir, 'state.json'), {})
  return {
    read: Array.isArray(raw.read) ? raw.read.filter((x): x is string => typeof x === 'string') : [],
    starred: raw.starred && typeof raw.starred === 'object' ? raw.starred : {},
    ratings: raw.ratings && typeof raw.ratings === 'object' ? raw.ratings : {},
    failures: Array.isArray(raw.failures) ? raw.failures : [],
    ...(typeof raw.refreshedAt === 'number' ? { refreshedAt: raw.refreshedAt } : {}),
  }
}

/**
 * Saves the state. `live` is every id still on screen: read ids for anything else are dropped
 * once the list passes 4,000, so the file stays small (Lookout trims its read list the same way).
 */
export async function writeState(state: FeedState, live?: Set<string>, dir = feedDir()): Promise<void> {
  let read = state.read
  if (live && read.length > 4000) read = read.filter(id => live.has(id))
  let ratings = state.ratings
  if (live && Object.keys(ratings).length > 4000) ratings = Object.fromEntries(Object.entries(ratings).filter(([id]) => live.has(id)))
  await writeAtomic(join(dir, 'state.json'), JSON.stringify({ ...state, read, ratings }, null, 1) + '\n')
}

// MARK: Entries

export async function readCached(slug: string, dir = feedDir()): Promise<FeedEntry[]> {
  const entries = await readJson<FeedEntry[]>(join(dir, 'cache', `${encodeURIComponent(slug)}.json`), [])
  return Array.isArray(entries) ? entries : []
}

async function writeCached(slug: string, entries: FeedEntry[], dir: string): Promise<void> {
  await writeAtomic(join(dir, 'cache', `${encodeURIComponent(slug)}.json`), JSON.stringify(entries) + '\n')
}

/** Why a fetch failed, in the words Lookout's Reader uses */
export function failureReason(error: unknown, status?: number): string {
  if (status) {
    if (status === 401 || status === 403) return `the server turned Feed away (${status})`
    if (status === 404 || status === 410) return `the feed isn't there any more (${status})`
    if (status === 429) return 'the server asked Feed to slow down (429)'
    if (status >= 500) return `the server had a problem (${status})`
    return `the server answered ${status}`
  }
  const text = error instanceof Error ? `${error.name} ${error.message} ${(error as { cause?: { code?: string } }).cause?.code ?? ''}` : String(error)
  if (/timeout|timed out|AbortError/i.test(text)) return 'the server timed out'
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(text)) return "its address didn't resolve"
  if (/ECONNREFUSED/i.test(text)) return 'the server refused the connection'
  if (/ENETUNREACH|ENETDOWN|offline/i.test(text)) return 'this Mac is offline'
  if (/certificate|SSL|TLS/i.test(text)) return "the server's certificate isn't trusted"
  return "it couldn't be reached"
}

async function fetchText(url: string): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.8, */*;q=0.5' },
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok) return { ok: false, reason: failureReason(null, response.status) }
    return { ok: true, text: await response.text() }
  } catch (error) {
    return { ok: false, reason: failureReason(error) }
  }
}

export interface RefreshGroup {
  slug: string
  feeds: Array<{ url: string; title: string }>
}

/** Merges new entries into a cache: one per link, newest first, 60 days, capped */
export function mergeEntries(cached: FeedEntry[], fresh: FeedEntry[], now = Date.now()): FeedEntry[] {
  const byLink = new Map<string, FeedEntry>()
  for (const entry of [...fresh, ...cached]) if (!byLink.has(entry.link)) byLink.set(entry.link, entry)
  const cutoff = now - ENTRY_DAYS * 86_400_000
  return [...byLink.values()]
    .filter(e => !e.published || Date.parse(e.published) >= cutoff)
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''))
    .slice(0, MAX_ENTRIES_PER_SLUG)
}

/** Fetches every group's feeds (a few at a time), merges each with its cache and saves it */
export async function refreshGroups(groups: RefreshGroup[], dir = feedDir()): Promise<{ entries: Record<string, FeedEntry[]>; failures: Array<{ feedUrl: string; reason: string }> }> {
  const jobs = groups.flatMap(g => g.feeds.map(f => ({ slug: g.slug, ...f })))
  const fresh: Record<string, FeedEntry[]> = {}
  const failures: Array<{ feedUrl: string; reason: string }> = []
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!
      const got = await fetchText(job.url)
      if (!got.ok) { failures.push({ feedUrl: job.url, reason: got.reason }); continue }
      const parsed = parseFeed(got.text)
      if (!parsed) { failures.push({ feedUrl: job.url, reason: "what came back isn't a feed" }); continue }
      const title = job.title || parsed.title || job.url
      ;(fresh[job.slug] ??= []).push(...parsed.entries.map(e => ({ slug: job.slug, feedUrl: job.url, feedTitle: title, ...e })))
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker))
  const entries: Record<string, FeedEntry[]> = {}
  for (const group of groups) {
    const merged = mergeEntries(await readCached(group.slug, dir), fresh[group.slug] ?? [])
    entries[group.slug] = merged
    await writeCached(group.slug, merged, dir)
  }
  return { entries, failures }
}

// MARK: Articles

function articlePath(url: string, dir: string): string {
  return join(dir, 'articles', `${createHash('sha1').update(url).digest('hex')}.json`)
}

/** The article reduced to text: from the cache, else fetched and read here */
export async function loadArticle(url: string, dir = feedDir()): Promise<ArticleResult> {
  if (!/^https?:\/\//.test(url)) return { ok: false, reason: "it isn't a web address" }
  const cached = await readJson<ReadableArticle | null>(articlePath(url, dir), null)
  if (cached && Array.isArray(cached.blocks)) return { ok: true, article: cached }
  const got = await fetchText(url)
  if (!got.ok) return { ok: false, reason: got.reason }
  const article = readableArticle(got.text, url)
  if (!article.thin) await writeAtomic(articlePath(url, dir), JSON.stringify(article))
  return { ok: true, article }
}
