import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  FOLLOWING_SLUG, buildOverview, buildPatternPrompt, buildRows, draftFromRow, mergeEntries, parseDigest, parseFeed,
  parseOpml, parsePattern, parseQuery, parseRating, parseTopic, readScoutFiles, readState, readableArticle,
  rowsForSection, searchEarlier, slugFromTitle, topicDetail, writeState,
  type FeedData, type FeedEntry, type FeedState, type ScoutItem,
} from '../index.ts'

const TOPIC = `---
name: On-device LLMs on Apple silicon
status: active
projects: Lookout, Bryo
scope: Foundation Models, MLX
---
# On-device LLMs

Models that run on the Mac itself.

## Signal looks like
- Measured numbers on named hardware
- (none yet)

## Hype looks like
- Predictions without methods

## Feeds
- https://desk.example/feed — Swift on the Desk
- https://found.example/rss (Scout, 2026-10-21: found via search)
- not-a-url
`

const DIGEST = `---
checked: 14
---
# Digest

## Pattern: Token counting arrives
- link: https://desk.example/tokens
- outlet: Swift on the Desk
- pattern: fm-limits
- projects: Lookout
- why: Third post on the context.

The summary line.

## Hype: Local models win by spring
- link: https://rumors.example/spring
- why: No methods.
`

describe('Scout files', () => {
  it('reads a topic', () => {
    const t = parseTopic(TOPIC, 'on-device')
    expect(t.name).toBe('On-device LLMs on Apple silicon')
    expect(t.summary).toBe('Models that run on the Mac itself.')
    expect(t.signalLooksLike).toEqual(['Measured numbers on named hardware'])
    expect(t.feeds).toEqual([
      { url: 'https://desk.example/feed', note: 'Swift on the Desk' },
      { url: 'https://found.example/rss', note: '(Scout, 2026-10-21: found via search)' },
    ])
    expect(t.projects).toEqual(['Lookout', 'Bryo'])
  })

  it('reads a digest', () => {
    const { night, items } = parseDigest(DIGEST, 'on-device', '2026-11-20')
    expect(night.checked).toBe(14)
    expect(items.map(i => [i.rating, i.title, i.pattern])).toEqual([['pattern', 'Token counting arrives', 'fm-limits'], ['hype', 'Local models win by spring', undefined]])
    expect(items[0]!.summary).toBe('The summary line.')
    expect(items[0]!.projects).toEqual(['Lookout'])
  })

  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'feed-topics-')) })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('reads the folder, skipping old digests', async () => {
    mkdirSync(join(root, 'on-device', 'digests'), { recursive: true })
    writeFileSync(join(root, 'on-device', 'topic.md'), TOPIC)
    writeFileSync(join(root, 'on-device', 'digests', '2026-11-20.md'), DIGEST)
    writeFileSync(join(root, 'on-device', 'digests', '2026-01-01.md'), DIGEST)
    mkdirSync(join(root, '.scout'))
    writeFileSync(join(root, '.scout', 'last-run.json'), JSON.stringify({ started: '2026-11-26T11:40:00Z' }))
    const files = await readScoutFiles(root, new Date('2026-11-26T12:00:00'))
    expect(files.topics.map(t => t.slug)).toEqual(['on-device'])
    expect(files.items).toHaveLength(2)
    expect(files.lastRun).toBe('2026-11-26T11:40:00Z')
    expect((await readScoutFiles(join(root, 'missing'))).present).toBe(false)
  })
})

describe('feeds and articles', () => {
  it('parses feeds that are not quite XML', () => {
    const broken = '<rss><channel><title>A &amp; B</title><item><title>Caf&eacute; &mdash; R&D</title><link>https://x/1</link></item></channel></rss>'
    const parsed = parseFeed(broken)!
    expect(parsed.entries[0]!.title).toBe('Café — R&D')
  })

  it('reads OPML at any depth, once per feed', () => {
    const subs = parseOpml('<opml><body><outline text="F"><outline text="A" xmlUrl="https://a/f"/></outline><outline text="A again" xmlUrl="https://a/f"/></body></opml>')
    expect(subs).toEqual([{ url: 'https://a/f', title: 'A' }])
  })

  it('reduces an article and calls a short page thin', () => {
    const a = readableArticle('<body><nav><p>menu</p></nav><article><p>Just a few words here.</p></article></body>', 'https://x/a')
    expect(a.blocks).toEqual([{ type: 'paragraph', text: 'Just a few words here.' }])
    expect(a.thin).toBe(true)
  })
})

const entry = (slug: string, link: string, published: string, feedUrl = 'https://desk.example/feed'): FeedEntry =>
  ({ slug, feedUrl, feedTitle: 'Swift on the Desk', title: link.split('/').pop()!, link, published, summary: '' })

describe('the list', () => {
  const topic = parseTopic(TOPIC, 'on-device')
  const items: ScoutItem[] = parseDigest(DIGEST, 'on-device', '2026-11-26').items
  const state: FeedState = { read: ['on-device|https://desk.example/old'], starred: { 'on-device|https://desk.example/b': '2026-11-26' }, ratings: {}, failures: [] }
  const data: FeedData = {
    topics: [topic, { ...topic, slug: 'idea', name: 'Idea', status: 'proposed' }],
    items,
    entries: {
      'on-device': [
        entry('on-device', 'https://desk.example/b', '2026-11-26T09:00:00Z'),
        entry('on-device', 'https://desk.example/tokens', '2026-11-26T08:00:00Z'),
        entry('on-device', 'https://desk.example/old', '2026-11-20T08:00:00Z'),
      ],
      [FOLLOWING_SLUG]: [entry(FOLLOWING_SLUG, 'https://kern.example/1', '2026-11-26T07:00:00Z', 'https://kern.example/feed')],
    },
    subscriptions: [{ url: 'https://kern.example/feed', title: 'Kerning Club' }],
    state,
    hasTopics: true,
  }
  const rows = buildRows(data, '2026-11-26')

  it('puts patterns first in a day, hype last, and adds Scout items no feed gave', () => {
    const today = rows.filter(r => r.day === '2026-11-26' || r.day === localToday(r.published))
    expect(rows[0]!.title).toBe('tokens')
    expect(rows[0]!.rating).toMatchObject({ rating: 'pattern', by: 'scout', pattern: 'fm-limits', patternSeen: 1 })
    expect(rows.find(r => r.link === 'https://rumors.example/spring')!.rating!.rating).toBe('hype')
    expect(today.length).toBeGreaterThan(0)
  })

  it('filters sections and counts', () => {
    expect(rowsForSection(rows, 'unread').some(r => r.read)).toBe(false)
    expect(rowsForSection(rows, 'starred').map(r => r.title)).toEqual(['b'])
    expect(rowsForSection(rows, 'feed:https://kern.example/feed')).toHaveLength(1)
    const overview = buildOverview(data, rows)
    expect(overview.topics).toHaveLength(1)
    expect(overview.counts).toMatchObject({ starred: 1, all: rows.length, proposals: 1 })
    expect(overview.following[0]).toMatchObject({ title: 'Kerning Club', unread: 1 })
  })

  it('uses an on-device rating only where Scout has none', () => {
    const rated = buildRows({ ...data, state: { ...state, ratings: {
      'on-device|https://desk.example/b': { rating: 'signal', why: 'Measured.', pattern: 'fm-limits', model: 'm', at: 1 },
      'on-device|https://desk.example/tokens': { rating: 'hype', why: 'x', model: 'm', at: 1 },
    } } }, '2026-11-26')
    expect(rated.find(r => r.title === 'b')!.rating).toMatchObject({ by: 'device', pattern: 'fm-limits', patternSeen: 2 })
    expect(rated.find(r => r.title === 'tokens')!.rating!.by).toBe('scout')
  })

  it('builds a topic page', () => {
    const detail = topicDetail(data, rows, 'on-device', new Date('2026-11-26T12:00:00'))!
    expect(detail.stoodOut[0]).toMatchObject({ rating: 'pattern', pattern: 'fm-limits' })
    expect(detail.feeds.map(f => f.name)).toEqual(['Swift on the Desk', 'found.example'])
  })
})

function localToday(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('the store', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'feed-store-')) })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('keeps one entry per link, newest first, 60 days', () => {
    const now = Date.parse('2026-11-26T12:00:00Z')
    const merged = mergeEntries(
      [entry('t', 'https://x/1', '2026-11-20T00:00:00Z'), entry('t', 'https://x/old', '2026-08-01T00:00:00Z')],
      [entry('t', 'https://x/2', '2026-11-25T00:00:00Z'), { ...entry('t', 'https://x/1', '2026-11-20T00:00:00Z'), title: 'new title' }],
      now,
    )
    expect(merged.map(e => e.link)).toEqual(['https://x/2', 'https://x/1'])
    expect(merged[1]!.title).toBe('new title')
  })

  it('round-trips the state and trims read ids no longer shown', async () => {
    expect(await readState(dir)).toEqual({ read: [], starred: {}, ratings: {}, failures: [] })
    const read = Array.from({ length: 4100 }, (_, i) => `t|${i}`)
    await writeState({ read, starred: {}, ratings: {}, failures: [] }, new Set(['t|1']), dir)
    expect((await readState(dir)).read).toEqual(['t|1'])
  })
})

describe('on-device rating prompts', () => {
  it('reads a rating strictly', () => {
    expect(parseRating('{"rating":"signal","why":"Measured on an M5."}')).toEqual({ rating: 'signal', why: 'Measured on an M5.' })
    expect(parseRating('<think>hm</think>```json\n{"rating":"hype","why":"No methods."}\n```')).toEqual({ rating: 'hype', why: 'No methods.' })
    expect(parseRating('{"rating":"pattern","why":"x"}')).toBeNull()
    expect(parseRating('Signal, clearly')).toBeNull()
  })

  it('reads a query and finds earlier items for it', () => {
    expect(parseQuery('{"query":"\\"foundation models\\" context limit"}')).toBe('foundation models context limit')
    const items = parseDigest(DIGEST, 'on-device', '2026-11-20').items
    const found = searchEarlier('token counting context', 'on-device', 'on-device|https://desk.example/new', items, [])
    expect(found.map(f => f.title)).toEqual(['Token counting arrives'])
    expect(searchEarlier('token', 'other-topic', 'x', items, [])).toEqual([])
  })

  it('judges a pattern only against what it was given', () => {
    const candidates = [{ id: 'a', title: 'Token counting arrives', date: '2026-11-20', pattern: 'fm-limits' }, { id: 'b', title: 'Context limits', date: '2026-11-10' }]
    expect(buildPatternPrompt({ title: 'T', summary: '' }, 'why', candidates)).toContain('(pattern: fm-limits)')
    expect(parsePattern('{"pattern":"fm-limits","matches":[1],"why":"Same limit."}', candidates)).toEqual({ pattern: 'fm-limits', matched: [0], why: 'Same limit.' })
    expect(parsePattern('{"pattern":"made-up","why":"x"}', candidates)!.pattern).toBeNull()
    expect(parsePattern('{"pattern":"new","name":"Context limits","matches":[2],"why":"x"}', candidates)).toMatchObject({ pattern: 'context-limits', name: 'Context limits', matched: [1] })
    expect(parsePattern('{"pattern":"new","name":"Context limits","matches":[],"why":"x"}', candidates)!.pattern).toBeNull()
  })
})

describe('Save to', () => {
  it('makes a draft with the source in front matter and a short quote', () => {
    const row = buildRows({ topics: [], items: [], entries: { t: [{ ...entry('t', 'https://desk.example/fm', '2026-11-26T01:15:00Z'), title: 'Context grows to 16K', summary: 'The limit moved.' }] }, subscriptions: [], state: { read: [], starred: {}, ratings: { 't|https://desk.example/fm': { rating: 'signal', why: 'Tested on the beta.', model: 'm', at: 1 } }, failures: [] }, hasTopics: true })[0]!
    const md = draftFromRow(row, null)
    expect(md).toStartWith('---\nsource: https://desk.example/fm\nfeed: Swift on the Desk\npublished: 2026-11-26\nrating: signal\n---\n# Context grows to 16K\n')
    expect(md).toContain('> The limit moved.\n> [Swift on the Desk](https://desk.example/fm)')
    expect(md).toContain('Signal (on device). Tested on the beta.')
    expect(slugFromTitle('Context grows to 16K — in the 27.1 beta!')).toBe('context-grows-to-16k-in-the-27-1-beta')
  })
})
