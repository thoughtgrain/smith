import { describe, expect, it } from 'bun:test'
import { mergeFitnessDays, parseFitnessDay, parseFitnessFile } from '../types.ts'

describe('parseFitnessDay', () => {
  it('reads the documented shape', () => {
    expect(parseFitnessDay({ date: '2026-12-14', steps: 8412, exerciseMinutes: 46, sleepHours: 7.2, restingHeartRate: 58, weight: 72.4, weightUnit: 'kg', workouts: [{ type: 'Running', minutes: 32, distanceKm: 5.1 }] }))
      .toEqual({ date: '2026-12-14', steps: 8412, exerciseMinutes: 46, sleepHours: 7.2, restingHeartRate: 58, weight: 72.4, weightUnit: 'kg', workouts: [{ type: 'Running', minutes: 32, distanceKm: 5.1 }] })
  })

  it('takes numbers as text and other key spellings, as a Shortcut may write them', () => {
    expect(parseFitnessDay({ Date: '2026-12-14', 'Step Count': '8,412', 'Active Minutes': '46 min', Sleep: '7.25' }))
      .toEqual({ date: '2026-12-14', steps: 8412, exerciseMinutes: 46, sleepHours: 7.25 })
    expect(parseFitnessDay({ date: '2026-12-14', sleepHours: '7,5', weight: '72,4 kg' })).toEqual({ date: '2026-12-14', sleepHours: 7.5, weight: 72.4 })
  })

  it('drops values out of range and days without a date', () => {
    expect(parseFitnessDay({ date: '2026-12-14', steps: -5, sleepHours: 30, restingHeartRate: 5 })).toEqual({ date: '2026-12-14' })
    expect(parseFitnessDay({ steps: 10 })).toBeNull()
    expect(parseFitnessDay({ steps: 10 }, '2026-12-13')).toEqual({ date: '2026-12-13', steps: 10 })
  })
})

describe('parseFitnessFile / mergeFitnessDays', () => {
  it('reads one day, a list, or { days }, using the file name for a lone undated day', () => {
    expect(parseFitnessFile('{"steps": 100}', '2026-12-14.json')).toEqual([{ date: '2026-12-14', steps: 100 }])
    expect(parseFitnessFile('[{"date":"2026-12-13","steps":1},{"date":"2026-12-14","steps":2}]', 'week.json')).toHaveLength(2)
    expect(parseFitnessFile('{"days":[{"date":"2026-12-13"}]}', 'x.json')).toEqual([{ date: '2026-12-13' }])
    expect(parseFitnessFile('not json', 'x.json')).toEqual([])
  })

  it('merges by date and keeps the newest days', () => {
    const days = mergeFitnessDays([{ date: '2026-12-14', steps: 1 }, { date: '2026-12-13', steps: 5 }, { date: '2026-12-14', sleepHours: 7 }], 1)
    expect(days).toEqual([{ date: '2026-12-14', steps: 1, sleepHours: 7 }])
  })
})
