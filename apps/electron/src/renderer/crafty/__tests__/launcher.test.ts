import { describe, expect, test } from 'bun:test'
import type { LauncherItem } from '@craft-agent/shared/launcher'
import { askText, autoSelect, launcherQuery } from '../launcher'

const item = (kind: LauncherItem['kind'], score: number): LauncherItem => ({ id: `${kind}:${score}`, kind, title: kind, score, actions: [], spokenKind: kind })

describe('Quick Ask launcher mode', () => {
  test('searches only before the first question, and never for a ? question', () => {
    expect(launcherQuery('notes', true)).toBe('notes')
    expect(launcherQuery('notes', false)).toBeNull()
    expect(launcherQuery('? what is this', true)).toBeNull()
    expect(launcherQuery('   ', true)).toBeNull()
    expect(launcherQuery('line one\nline two', true)).toBeNull()
  })

  test('Return runs a result only when it is clearly meant', () => {
    expect(autoSelect([item('calculator', 1000)], true)).toBe(0)
    expect(autoSelect([item('applications', 90)], false)).toBe(0)
    // Something selected underneath: I came to ask about it
    expect(autoSelect([item('applications', 90)], true)).toBe(-1)
    // A weak match never takes Return
    expect(autoSelect([item('files', 60)], false)).toBe(-1)
    expect(autoSelect([], false)).toBe(-1)
  })

  test('the ? prefix is dropped from what is asked', () => {
    expect(askText('?  what changed')).toBe('what changed')
    expect(askText('notes')).toBe('notes')
  })
})
