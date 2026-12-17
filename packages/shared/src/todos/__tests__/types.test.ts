import { describe, expect, it } from 'bun:test'
import { isTodoDue, normalizeTodosSettings, sortTodos, todoGroup, type Todo } from '../types.ts'

const todo = (title: string, extra: Partial<Todo> = {}): Todo => ({ id: title, listId: 'l', title, completed: false, priority: 0, source: 'smith', ...extra })
const today = '2026-12-15'

describe('todoGroup', () => {
  it('sorts a task into overdue, today, upcoming, no date or done', () => {
    expect(todoGroup(todo('a', { due: { date: '2026-12-14' } }), today)).toBe('overdue')
    expect(todoGroup(todo('b', { due: { date: today } }), today)).toBe('today')
    expect(todoGroup(todo('c', { due: { date: '2026-12-20' } }), today)).toBe('upcoming')
    expect(todoGroup(todo('d'), today)).toBe('someday')
    expect(todoGroup(todo('e', { completed: true, due: { date: '2026-12-01' } }), today)).toBe('done')
  })
})

describe('sortTodos', () => {
  it('puts overdue first, then by time, then high priority, and newest done last', () => {
    const list = [
      todo('someday'),
      todo('later today', { due: { date: today, time: '18:00' } }),
      todo('today, no time', { due: { date: today } }),
      todo('morning', { due: { date: today, time: '09:00' } }),
      todo('overdue', { due: { date: '2026-12-10' } }),
      todo('high, no date', { priority: 1 }),
      todo('done old', { completed: true, completedAt: 1 }),
      todo('done new', { completed: true, completedAt: 2 }),
    ]
    expect(sortTodos(list, today).map(t => t.title)).toEqual(
      ['overdue', 'morning', 'later today', 'today, no time', 'high, no date', 'someday', 'done new', 'done old'],
    )
  })
})

describe('isTodoDue / normalizeTodosSettings', () => {
  it('checks the due date shape', () => {
    expect(isTodoDue({ date: '2026-12-15' })).toBe(true)
    expect(isTodoDue({ date: '2026-12-15', time: '09:30' })).toBe(true)
    expect(isTodoDue({ date: '15/12/2026' })).toBe(false)
    expect(isTodoDue({ date: '2026-12-15', time: '25:00' })).toBe(false)
    expect(isTodoDue(null)).toBe(false)
  })
  it('fills gaps and drops junk', () => {
    expect(normalizeTodosSettings(undefined)).toEqual({ source: 'smith', lists: [], defaultList: null, pictureBehind: false, allTasksAs: 'map' })
    expect(normalizeTodosSettings({ source: 'reminders', lists: ['a', 'a', '' as string, 3 as unknown as string], defaultList: '' })).toEqual({ source: 'reminders', lists: ['a'], defaultList: null, pictureBehind: false, allTasksAs: 'map' })
  })
})
