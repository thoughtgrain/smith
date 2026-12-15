import { describe, expect, it } from 'bun:test'
import { dayPartOf, rankStarts } from '../start-suggestions'

const now = new Date(2026, 11, 15, 9, 0).getTime() // a Tuesday morning
const day = 86_400_000
const all = ['project', 'draft', 'drawing', 'page'] as const

describe('rankStarts', () => {
  it('falls back to draft, drawing and page with no history', () => {
    expect(rankStarts([], now, { available: all }).map(s => s.kind)).toEqual(['draft', 'drawing', 'page'])
  })

  it('puts what you start most, lately and at this time of day, first', () => {
    const events = [
      { kind: 'page' as const, at: now - 1 * day },
      { kind: 'page' as const, at: now - 2 * day },
      { kind: 'project' as const, project: 'trail', at: now - 1 * day },
      { kind: 'project' as const, project: 'trail', at: now - 3 * day },
      { kind: 'project' as const, project: 'trail', at: now - 5 * day },
      { kind: 'draft' as const, at: now - 60 * day },
    ]
    const r = rankStarts(events, now, { available: all })
    expect(r.map(s => s.kind)).toEqual(['project', 'page', 'draft'])
    expect(r[0]!.project).toBe('trail')
  })

  it('leaves out what is switched off and very old history', () => {
    const r = rankStarts([{ kind: 'drawing', at: now - day }, { kind: 'page', at: now - 200 * day }], now, { available: ['page', 'draft'] })
    expect(r.map(s => s.kind)).toEqual(['draft', 'page'])
    expect(r.every(s => s.score === 0)).toBe(true)
  })

  it('reads the part of the day', () => {
    expect(dayPartOf(new Date(2026, 0, 1, 8).getTime())).toBe(0)
    expect(dayPartOf(new Date(2026, 0, 1, 14).getTime())).toBe(1)
    expect(dayPartOf(new Date(2026, 0, 1, 19).getTime())).toBe(2)
    expect(dayPartOf(new Date(2026, 0, 1, 2).getTime())).toBe(3)
  })
})
