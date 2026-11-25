import { describe, it, expect } from 'bun:test'
import { changeAffects, dayTitle } from '../useWriting'

describe('writing hooks helpers', () => {
  it('matches change events to a draft', () => {
    expect(changeAffects({}, 'a.md')).toBe(true)
    expect(changeAffects({ paths: [] }, 'a.md')).toBe(true)
    expect(changeAffects({ paths: ['a.md', 'b.md'] }, 'a.md')).toBe(true)
    expect(changeAffects({ paths: ['b.md'] }, 'a.md')).toBe(false)
  })

  it('writes a day out in full, on that local day', () => {
    expect(dayTitle('2026-11-25', 'en-US')).toBe('Wednesday, November 25, 2026')
    expect(dayTitle('2026-01-01', 'en-US')).toBe('Thursday, January 1, 2026')
  })
})

