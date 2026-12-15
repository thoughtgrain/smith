import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { addTodoLink, readTodoLinks, removeTodoLinks, todoKeysForSession } from '../links.ts'
import { todoKey } from '../types.ts'

describe('task ↔ chat links', () => {
  const original = process.env.SMITH_CONFIG_DIR
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'smith-todo-links-'))
    process.env.SMITH_CONFIG_DIR = dir
  })
  afterEach(() => {
    if (original === undefined) delete process.env.SMITH_CONFIG_DIR
    else process.env.SMITH_CONFIG_DIR = original
    rmSync(dir, { recursive: true, force: true })
  })

  it('keys by source and id, so the two lists never mix', () => {
    expect(todoKey({ id: 'a', source: 'smith' })).toBe('smith:a')
    expect(todoKey({ id: 'a', source: 'reminders' })).toBe('reminders:a')
  })

  it('adds, re-ties without duplicating, finds by chat and removes', () => {
    addTodoLink('smith:a', { sessionId: 's1', kind: 'from', at: 1 })
    addTodoLink('smith:a', { sessionId: 's2', kind: 'started', at: 2 })
    addTodoLink('smith:a', { sessionId: 's1', kind: 'started', at: 3 })
    expect(readTodoLinks()['smith:a']).toEqual([
      { sessionId: 's2', kind: 'started', at: 2 },
      { sessionId: 's1', kind: 'started', at: 3 },
    ])
    addTodoLink('reminders:b', { sessionId: 's1', kind: 'from', at: 4 })
    expect(todoKeysForSession('s1').sort()).toEqual(['reminders:b', 'smith:a'])
    expect(todoKeysForSession('nope')).toEqual([])
    removeTodoLinks('smith:a')
    expect(todoKeysForSession('s1')).toEqual(['reminders:b'])
  })

  it('reads a damaged file as empty and drops bad entries', () => {
    mkdirSync(join(dir, 'todos'), { recursive: true })
    writeFileSync(join(dir, 'todos', 'links.json'), '{not json')
    expect(readTodoLinks()).toEqual({})
    writeFileSync(join(dir, 'todos', 'links.json'), JSON.stringify({ 'smith:a': [{ sessionId: 's', kind: 'odd', at: 1 }, { sessionId: 's', kind: 'from', at: 1 }], x: 'y' }))
    expect(readTodoLinks()).toEqual({ 'smith:a': [{ sessionId: 's', kind: 'from', at: 1 }] })
  })
})
