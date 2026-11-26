/**
 * Scout's files, read the way Lookout reads them (Lookout/Topics/TopicFiles.swift):
 *
 *   ~/knowledge/topics/<slug>/topic.md            front matter + "## Signal looks like", "## Feeds"…
 *   ~/knowledge/topics/<slug>/digests/<date>.md   "## Pattern: Title" blocks with "- key: value" lines
 *   ~/knowledge/topics/.scout/last-run.json       when Scout last ran
 *
 * The `scout` command writes them, so the formats are regular; anything unexpected is skipped
 * rather than guessed at. Feed only reads these files: Scout and Lookout own them.
 */

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DigestNight, FeedRating, FeedTopic, ScoutItem } from './types.ts'

const RATINGS: Record<string, FeedRating> = { Pattern: 'pattern', Signal: 'signal', Hype: 'hype' }
const STATUSES = new Set(['proposed', 'active', 'paused', 'dropped'])
/** Digests older than this aren't read (Lookout keeps the same 60 nights) */
export const DIGEST_DAYS = 60

export function frontMatter(text: string): { fields: Record<string, string>; body: string } {
  const normalized = text.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { fields: {}, body: normalized }
  const end = normalized.indexOf('\n---\n', 4)
  if (end < 0) return { fields: {}, body: normalized }
  const fields: Record<string, string> = {}
  for (const line of normalized.slice(4, end).split('\n')) {
    const colon = line.indexOf(':')
    if (colon < 0) continue
    fields[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim()
  }
  return { fields, body: normalized.slice(end + 5) }
}

/** Lines under each "## Heading"; text before the first heading is under "" */
export function sections(body: string): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  let current = ''
  for (const line of body.split('\n')) {
    if (line.startsWith('## ')) {
      current = line.slice(3).trim()
      result[current] ??= []
    } else if (line.startsWith('# ') && current === '') {
      continue
    } else {
      ;(result[current] ??= []).push(line)
    }
  }
  return result
}

export function bullets(lines: string[] | undefined): string[] {
  return (lines ?? []).filter(l => l.startsWith('- ')).map(l => l.slice(2).trim()).filter(l => l && l !== '(none yet)')
}

function list(value: string | undefined): string[] {
  return (value ?? '').split(',').map(s => s.trim()).filter(Boolean)
}

/** "- https://… — W3C blog" lines */
function addresses(lines: string[] | undefined): Array<{ url: string; note: string }> {
  return bullets(lines).flatMap(line => {
    const space = line.indexOf(' ')
    const url = space < 0 ? line : line.slice(0, space)
    if (!url.startsWith('http')) return []
    const note = space < 0 ? '' : line.slice(space + 1).replace(/^[\s—-]+|[\s—-]+$/g, '')
    return [{ url, note }]
  })
}

export function parseTopic(text: string, slug: string): FeedTopic {
  const { fields, body } = frontMatter(text)
  const parts = sections(body)
  const status = STATUSES.has(fields.status ?? '') ? (fields.status as FeedTopic['status']) : 'active'
  const proposal = parts['Proposal']?.join('\n').trim()
  return {
    slug,
    name: fields.name || slug,
    status,
    summary: (parts[''] ?? []).join('\n').trim(),
    ...(fields.scope ? { scope: fields.scope } : {}),
    signalLooksLike: bullets(parts['Signal looks like']),
    hypeLooksLike: bullets(parts['Hype looks like']),
    feeds: addresses(parts['Feeds']),
    projects: list(fields.projects),
    ...(proposal ? { proposalNote: proposal } : {}),
    ...(fields.created ? { created: fields.created } : {}),
  }
}

/** A digest: its night's numbers and its items, in file order (patterns first) */
export function parseDigest(text: string, topicSlug: string, date: string): { night: DigestNight; items: ScoutItem[] } {
  const { fields, body } = frontMatter(text)
  const items: ScoutItem[] = []
  let current: { rating: FeedRating; title: string } | null = null
  let keys: Record<string, string> = {}
  let summary: string[] = []

  const flush = () => {
    if (!current || !keys.link) return
    const text = summary.join('\n').trim()
    items.push({
      topicSlug,
      date,
      rating: current.rating,
      title: current.title,
      link: keys.link,
      ...(keys.outlet ? { outlet: keys.outlet } : {}),
      ...(keys.published ? { published: keys.published } : {}),
      ...(keys.pattern ? { pattern: keys.pattern } : {}),
      projects: list(keys.projects),
      ...(keys.why ? { why: keys.why } : {}),
      ...(text ? { summary: text } : {}),
    })
  }

  for (const line of body.split('\n')) {
    const heading = /^## (Pattern|Signal|Hype):\s*(.*)$/.exec(line)
    if (heading) {
      flush()
      current = { rating: RATINGS[heading[1]!]!, title: heading[2]!.trim() }
      keys = {}
      summary = []
      continue
    }
    if (!current) continue
    if (summary.length === 0) {
      const kv = /^- ([A-Za-z]+):\s?(.*)$/.exec(line)
      if (kv) {
        keys[kv[1]!] = kv[2]!.trim()
        continue
      }
    }
    if (line.trim() || summary.length) summary.push(line)
  }
  flush()
  return { night: { topicSlug, date, checked: Number(fields.checked) || 0 }, items }
}

export interface ScoutFiles {
  topics: FeedTopic[]
  /** Newest night first, patterns first within a night */
  items: ScoutItem[]
  nights: DigestNight[]
  lastRun?: string
  /** False when the topics folder isn't there */
  present: boolean
}

function dayString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const ORDER: Record<FeedRating, number> = { pattern: 0, signal: 1, hype: 2 }

/** Every topic and the last 60 nights of digests under `root` (~/knowledge/topics) */
export async function readScoutFiles(root: string, now = new Date()): Promise<ScoutFiles> {
  let folders: string[]
  try {
    folders = (await readdir(root, { withFileTypes: true })).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name).sort()
  } catch {
    return { topics: [], items: [], nights: [], present: false }
  }
  const cutoff = dayString(new Date(now.getTime() - DIGEST_DAYS * 86_400_000))
  const topics: FeedTopic[] = []
  const items: ScoutItem[] = []
  const nights: DigestNight[] = []
  for (const slug of folders) {
    let text: string
    try {
      text = await readFile(join(root, slug, 'topic.md'), 'utf8')
    } catch {
      continue
    }
    topics.push(parseTopic(text, slug))
    let digests: string[] = []
    try {
      digests = (await readdir(join(root, slug, 'digests'))).filter(f => f.endsWith('.md'))
    } catch {
      // No digests yet
    }
    for (const file of digests) {
      const date = file.slice(0, -3)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < cutoff) continue
      try {
        const parsed = parseDigest(await readFile(join(root, slug, 'digests', file), 'utf8'), slug, date)
        nights.push(parsed.night)
        items.push(...parsed.items)
      } catch {
        // Unreadable digest: skipped
      }
    }
  }
  items.sort((a, b) => (a.date === b.date ? ORDER[a.rating] - ORDER[b.rating] : a.date < b.date ? 1 : -1))
  let lastRun: string | undefined
  try {
    const json = JSON.parse(await readFile(join(root, '.scout', 'last-run.json'), 'utf8')) as { started?: unknown }
    if (typeof json.started === 'string') lastRun = json.started
  } catch {
    // Scout hasn't run here
  }
  return { topics, items, nights, ...(lastRun ? { lastRun } : {}), present: true }
}
