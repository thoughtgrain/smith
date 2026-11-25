import { describe, expect, it } from 'bun:test'
import { addDays, addMonths, barLengths, firstDayOfWeek, MIN_BAR, monthWeeks } from '../calendar'

describe('monthWeeks', () => {
  it('lays November 2026 out in whole Sunday-first weeks', () => {
    const weeks = monthWeeks(2026, 10, 0)
    expect(weeks).toHaveLength(5)
    expect(weeks[0]![0]).toEqual({ day: '2026-11-01', date: 1, inMonth: true }) // Nov 1 2026 is a Sunday
    expect(weeks[4]!.map(d => d.day)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(weeks[4]![2]!.inMonth).toBe(false)
  })

  it('starts weeks on Monday when the locale does', () => {
    const weeks = monthWeeks(2026, 10, 1)
    expect(weeks[0]![0]).toEqual({ day: '2026-10-26', date: 26, inMonth: false })
    expect(weeks[0]![6]!.day).toBe('2026-11-01')
    expect(weeks.every(w => w.length === 7)).toBe(true)
  })
})

describe('moving between days', () => {
  it('crosses months and years', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2027-01-03', -7)).toBe('2026-12-27')
  })
  it('keeps the date where the month allows', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-11-25', -1)).toBe('2026-10-25')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
  })
})

describe('barLengths', () => {
  it('measures each day against the busiest one in view, with a visible minimum', () => {
    const bars = barLengths(['a', 'b', 'c', 'd'], { a: 400, b: 100, c: 4 })
    expect(bars.get('a')).toBe(1)
    expect(bars.get('b')).toBe(0.25)
    expect(bars.get('c')).toBe(MIN_BAR)
    expect(bars.get('d')).toBe(0)
  })
  it('is empty for a month with no writing', () => {
    expect([...barLengths(['a'], {}).values()]).toEqual([0])
  })
})

describe('firstDayOfWeek', () => {
  it('reads the locale, with Sunday as the fallback', () => {
    expect(firstDayOfWeek('en-US')).toBe(0)
    expect([0, 1]).toContain(firstDayOfWeek('de-DE'))
    expect(firstDayOfWeek('zz-invalid-!!')).toBe(0)
  })
})
