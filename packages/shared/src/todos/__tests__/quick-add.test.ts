import { describe, expect, it } from 'bun:test'
import { parseQuickAdd } from '../quick-add.ts'

// Tuesday, December 15 2026
const today = '2026-12-15'
const projects = [{ slug: 'trail-app', name: 'Trail app' }]
const p = (s: string) => parseQuickAdd(s, { today, projects })

describe('parseQuickAdd', () => {
  it('reads a day, a time and tags, and keeps the rest as the title', () => {
    expect(p('Call Mom tomorrow 5pm #home #Family')).toEqual({
      title: 'Call Mom', due: { date: '2026-12-16', time: '17:00' }, tags: ['home', 'family'],
    })
  })

  it('knows today, tonight, weekdays and dates', () => {
    expect(p('Water herbs today').due).toEqual({ date: today })
    expect(p('Read tonight')).toMatchObject({ title: 'Read', due: { date: today }, evening: true })
    expect(p('Pay rent fri').due).toEqual({ date: '2026-12-18' })
    expect(p('Standup next tuesday').due).toEqual({ date: '2026-12-22' })
    expect(p('Party dec 31').due).toEqual({ date: '2026-12-31' })
    expect(p('Dentist 3 jan').due).toEqual({ date: '2027-01-03' })
    expect(p('Taxes 4/15').due).toEqual({ date: '2027-04-15' })
    expect(p('Trip in 2 weeks').due).toEqual({ date: '2026-12-29' })
  })

  it('reads "!" as mattering more, and leaves "!" inside a word alone', () => {
    expect(p('Book the campsite ! fri')).toMatchObject({ title: 'Book the campsite', important: true, due: { date: '2026-12-18' } })
    expect(p('!important renew passport')).toMatchObject({ title: 'renew passport', important: true })
    expect(p('Say hi!').important).toBeUndefined()
  })

  it('reads a deadline apart from the day', () => {
    expect(p('Draft the talk tomorrow due fri')).toMatchObject({ title: 'Draft the talk', due: { date: '2026-12-16' }, deadline: '2026-12-18' })
  })

  it('reads repeats', () => {
    expect(p('Water plants every 2 weeks').repeat).toEqual({ every: 2, unit: 'week' })
    expect(p('Stretch daily').repeat).toEqual({ every: 1, unit: 'day' })
    expect(p('Team sync every monday')).toMatchObject({ title: 'Team sync', repeat: { every: 1, unit: 'week' }, due: { date: '2026-12-21' } })
  })

  it('reads someday and a known project, leaves unknown @words alone', () => {
    expect(p('Learn Rust someday')).toMatchObject({ title: 'Learn Rust', someday: true })
    expect(p('Send sketch @trail-app')).toMatchObject({ title: 'Send sketch', project: 'trail-app' })
    expect(p('Email @priya').title).toBe('Email @priya')
  })

  it('leaves bare numbers and in-word matches in the title', () => {
    expect(p('Buy 5 apples').title).toBe('Buy 5 apples')
    expect(p('Fix the monitor').title).toBe('Fix the monitor')
    expect(p('Sunday roast prep').due).toEqual({ date: '2026-12-20' })
  })

  it('keeps the words as typed when nothing is left for a title', () => {
    expect(p('tomorrow')).toEqual({ title: 'tomorrow', tags: [] })
  })
})
