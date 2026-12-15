import { describe, expect, it } from 'bun:test'
import { addDays, addMonths, daysBetween, nextRepeatDate } from '../schedule.ts'

describe('schedule', () => {
  it('adds days and months on local dates', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(daysBetween('2026-12-15', '2026-12-22')).toBe(7)
  })

  it('brings a repeat back after today, skipping missed ones', () => {
    expect(nextRepeatDate('2026-12-15', { every: 1, unit: 'week' }, '2026-12-15')).toBe('2026-12-22')
    expect(nextRepeatDate('2026-11-01', { every: 1, unit: 'week' }, '2026-12-15')).toBe('2026-12-20')
    expect(nextRepeatDate('2026-12-20', { every: 1, unit: 'day' }, '2026-12-15')).toBe('2026-12-21')
    expect(nextRepeatDate('2026-01-31', { every: 1, unit: 'month' }, '2026-02-01')).toBe('2026-02-28')
  })
})
