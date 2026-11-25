import { describe, it, expect } from 'bun:test'
import type { WritingEntry } from '@craft-agent/shared/writing/types'
import { draftsForDay, entriesForSection, folderName, writingSectionInfo } from '../sections'

const now = new Date(2026, 10, 25, 15, 0)
const at = (d: number, h = 10) => new Date(2026, 10, d, h).getTime()
const e = (path: string, modified: number, extra: Partial<WritingEntry> = {}): WritingEntry => ({
  path, title: path.replace(/\.md$/, '').split('/').pop()!, excerpt: '', words: 1,
  folder: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
  modifiedAt: modified, createdAt: modified, starred: false, pinned: false, ...extra,
})
const entries = [
  e('daily/2026-11-25.md', at(25, 8), { day: '2026-11-25' }),
  e('daily/2026-11-24.md', at(24), { day: '2026-11-24' }),
  e('Essays/Glass.md', at(25, 11), { starred: true }),
  e('Essays/Access.md', at(1)),
  e('Old.md', at(2) - 40 * 864e5, { pinned: true }),
  e('Today later.md', at(25, 14)),
]
const paths = (s: Parameters<typeof entriesForSection>[1]) => entriesForSection(entries, s, now).map(x => x.path)

describe('sections', () => {
  it('lists each section in its order', () => {
    expect(paths('today')).toEqual(['daily/2026-11-25.md', 'Today later.md', 'Essays/Glass.md'])
    expect(paths('drafts')).toEqual(['Today later.md', 'Essays/Glass.md', 'Essays/Access.md', 'Old.md'])
    expect(paths('daily')).toEqual(['daily/2026-11-25.md', 'daily/2026-11-24.md'])
    expect(paths('starred')).toEqual(['Essays/Glass.md'])
    expect(paths('pinned')).toEqual(['Old.md'])
    expect(paths('recent')).toEqual(['Today later.md', 'Essays/Glass.md', 'daily/2026-11-25.md', 'daily/2026-11-24.md'])
    expect(paths('folder:Essays')).toEqual(['Essays/Access.md', 'Essays/Glass.md'])
  })

  it('names sections and folders', () => {
    expect(writingSectionInfo('starred')).toMatchObject({ labelKey: 'writing.starred', glyph: 'star' })
    expect(writingSectionInfo('folder:Essays/2026').glyph).toBe('folder')
    expect(folderName('folder:Essays/2026')).toBe('2026')
    expect(folderName('today')).toBeNull()
  })
})

describe('draftsForDay', () => {
  const at = (iso: string) => new Date(iso).getTime()
  const base = { excerpt: '', words: 10, folder: '', createdAt: 0, starred: false, pinned: false }
  const entries = [
    { ...base, path: 'A.md', title: 'A', modifiedAt: at('2026-11-23T10:41:00') },
    { ...base, path: 'B.md', title: 'B', modifiedAt: at('2026-11-25T09:00:00') },
    { ...base, path: 'C.md', title: 'C', modifiedAt: at('2026-11-23T08:00:00') },
    { ...base, path: 'daily/2026-11-23.md', title: 'Monday', modifiedAt: at('2026-11-23T11:00:00'), day: '2026-11-23' },
  ]

  it('lists what the log credits to the day, and what changed that day, without daily notes', () => {
    const list = draftsForDay(entries, { '2026-11-23': { 'B.md': 412, 'daily/2026-11-23.md': 5 } }, '2026-11-23')
    expect(list.map(d => [d.entry.path, d.added])).toEqual([['B.md', 412], ['A.md', 0], ['C.md', 0]])
  })

  it('is empty for a day nothing was written', () => {
    expect(draftsForDay(entries, {}, '2026-11-01')).toEqual([])
  })
})
