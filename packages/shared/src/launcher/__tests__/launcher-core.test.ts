/**
 * The launcher core, with Lookout's own Swift test cases ported (CalculatorTests, MatcherTests),
 * so the TypeScript versions answer exactly as Lookout did.
 */
import { describe, expect, test } from 'bun:test'
import { evaluate, plainNumber } from '../calculator.ts'
import { unitFor } from '../units.ts'
import { matchScore, wordStarts } from '../match.ts'
import { pickBoost, recordPick } from '../picks.ts'
import { rankResults } from '../rank.ts'
import type { LauncherItem } from '../types.ts'

const value = (input: string) => evaluate(input)?.value

describe('calculator', () => {
  test.each([
    ['48*1.0825', 51.96], ['(1+2)*3', 9], ['2(3+4)', 14], ['10 / 4', 2.5], ['3 - -2', 5],
    ['1,234 + 1', 1235], ['6.02e23*2', 1.204e24], ['2 ** 10', 1024], ['sqrt(16)', 4], ['abs(-3)+1', 4],
    ['48 × 1.0825', 51.96], ['10 ÷ 4', 2.5],
  ])('%s = %d', (input, expected) => {
    const result = value(input)
    expect(result).toBeDefined()
    expect(Math.abs(result! - expected)).toBeLessThanOrEqual(Math.abs(expected) * 1e-12)
  })

  test('powers read like paper', () => {
    expect(value('2^3^2')).toBe(512)
    expect(value('-2^2')).toBe(-4)
    expect(value('2^-1')).toBe(0.5)
  })

  test('percentages read like a receipt', () => {
    expect(value('200 + 10%')).toBe(220)
    expect(value('200 - 10%')).toBe(180)
    expect(value('15% of 80')).toBe(12)
    expect(value('50%')).toBe(0.5)
  })

  test.each(['2024', '2.4.1', '1/0', '((1)', '1,23 + 1', 'hello', '', 'alert(1)', 'constructor(1)', '__proto__ + 1'])('"%s" is not a sum', input => {
    expect(evaluate(input)).toBeNull()
  })

  test('the clipboard text has no grouping or float noise', () => {
    expect(plainNumber(220)).toBe('220')
    expect(plainNumber(1_234_567.5)).toBe('1234567.5')
    expect(plainNumber(0.1 + 0.2)).toBe('0.3')
  })

  test('the expression is tidied for display', () => {
    expect(evaluate('48*1.0825')?.expression).toBe('48 × 1.0825')
  })
})

describe('units', () => {
  test('data sizes follow Finder', () => {
    expect(value('256 kb in bytes')).toBe(256_000)
    expect(Math.abs(value('1 gib in mb')! - 1073.741824)).toBeLessThan(1e-9)
  })

  test('lengths and temperatures', () => {
    expect(Math.abs(value('5 ft to cm')! - 152.4)).toBeLessThan(1e-9)
    expect(Math.abs(value('72f in c')! - 22.2222222)).toBeLessThan(1e-6)
    expect(evaluate('5 ft to cm')?.unit).toBe('cm')
  })

  test('only within one kind of unit', () => {
    expect(evaluate('3 kg in ft')).toBeNull()
    expect(unitFor('furlongs')).toBeNull()
  })
})

describe('matching', () => {
  test('exact beats prefix beats initials beats word start beats contains beats letters in order', () => {
    const exact = matchScore('felucca', 'Felucca')!
    const prefix = matchScore('fel', 'Felucca')!
    const initials = matchScore('vs', 'VoiceStudio')!
    const wordStart = matchScore('stu', 'VoiceStudio')!
    const contains = matchScore('ices', 'VoiceStudio')!
    const subsequence = matchScore('flca', 'Felucca')!
    expect(exact).toBe(100)
    expect(exact).toBeGreaterThan(prefix)
    expect(prefix).toBeGreaterThan(initials)
    expect(initials).toBeGreaterThan(wordStart)
    expect(wordStart).toBeGreaterThan(contains)
    expect(contains).toBeGreaterThan(subsequence)
  })

  test('shorter names win ties', () => {
    expect(matchScore('notes', 'Notes')!).toBeGreaterThan(matchScore('note', 'Notes Exporter')!)
    expect(matchScore('note', 'Notes')!).toBeGreaterThan(matchScore('note', 'Notes Exporter')!)
  })

  test('accents and case fold; out-of-order letters miss', () => {
    expect(matchScore('cafe', 'Café')).toBe(100)
    expect(matchScore('FELUCCA', 'felucca')).toBe(100)
    expect(matchScore('xyz', 'Felucca')).toBeNull()
    expect(matchScore('accuf', 'Felucca')).toBeNull()
  })

  test('word starts split at humps and punctuation', () => {
    expect(wordStarts('VoiceStudio')).toEqual(['voice', 'studio'])
    expect(wordStarts('my-file_name v2')).toEqual(['my', 'file', 'name', 'v2'])
    expect(wordStarts('S-4 Keys')).toEqual(['s', '4', 'keys'])
  })
})

describe('picks and ranking', () => {
  const day = 24 * 3600 * 1000
  const item = (id: string, kind: LauncherItem['kind'], score: number): LauncherItem => ({ id, kind, title: id, score, actions: [], spokenKind: kind })

  test('a pick boosts, and fades with a 30-day half-life', () => {
    let t = recordPick({}, 'app:notes', 0)
    t = recordPick(t, 'app:notes', 0)
    const now = pickBoost(t, 'app:notes', 0)
    expect(now).toBeGreaterThan(0)
    expect(now).toBeLessThanOrEqual(15)
    expect(pickBoost(t, 'app:notes', 30 * day)).toBeLessThan(now)
    expect(pickBoost(t, 'app:other', 0)).toBe(0)
  })

  test('ties go to the earlier kind; groups follow my order', () => {
    const ranked = rankResults([item('f', 'files', 80), item('a', 'applications', 80), item('p', 'projects', 60)], { kindOrder: ['projects'] })
    expect(ranked.top?.id).toBe('a')
    expect(ranked.groups.map(g => g.kind)).toEqual(['projects', 'applications', 'files'])
  })

  test('a learned pick lifts a result past a slightly better match', () => {
    let picks = recordPick({}, 'f', 0)
    for (let i = 0; i < 10; i++) picks = recordPick(picks, 'f', 0)
    expect(rankResults([item('f', 'files', 75), item('a', 'applications', 80)], { picks, now: 0 }).top?.id).toBe('f')
  })
})
