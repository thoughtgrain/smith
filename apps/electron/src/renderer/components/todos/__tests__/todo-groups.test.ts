import { describe, expect, it } from 'bun:test'
import type { Todo } from '@smith/shared/todos/types'
import { dueForNewTask, groupTodos, todoCounts } from '../todo-groups'

const T = '2026-12-15'
const NOW = new Date(2026, 11, 15, 18).getTime()
let n = 0
function todo(over: Partial<Todo>): Todo {
  return { id: String(++n), title: `t${n}`, completed: false, priority: 0, source: 'smith', ...over } as Todo
}

const list = [
  todo({ title: 'late', due: { date: '2026-12-14' } }),
  todo({ title: 'now', due: { date: T } }),
  todo({ title: 'thu', due: { date: '2026-12-17' } }),
  todo({ title: 'thu2', due: { date: '2026-12-17' } }),
  todo({ title: 'fri', due: { date: '2026-12-18' } }),
  todo({ title: 'whenever' }),
  todo({ title: 'did', completed: true, completedAt: NOW - 3_600_000 }),
  todo({ title: 'old', completed: true, completedAt: NOW - 30 * 86_400_000 }),
]

describe('groupTodos', () => {
  it('lays out every open task by when it is due, with Done folded', () => {
    const g = groupTodos(list, undefined, T, NOW)
    expect(g.map(x => x.key)).toEqual(['overdue', 'today', 'day:2026-12-17', 'day:2026-12-18', 'someday', 'done'])
    expect(g[2]!.items.map(t => t.title)).toEqual(['thu', 'thu2'])
    expect(g.at(-1)!.collapsible).toBe(true)
    expect(g.at(-1)!.items.map(t => t.title)).toEqual(['did'])
  })

  it('shows one part per view', () => {
    expect(groupTodos(list, 'today', T, NOW).map(x => x.key)).toEqual(['overdue', 'today', 'done'])
    expect(groupTodos(list, 'upcoming', T, NOW).map(x => x.key)).toEqual(['day:2026-12-17', 'day:2026-12-18'])
    expect(groupTodos(list, 'nodate', T, NOW).map(x => x.key)).toEqual(['someday'])
    expect(groupTodos(list, 'done', T, NOW).map(x => x.key)).toEqual(['done'])
  })
})

describe('todoCounts', () => {
  it('counts what is open in each part, and what was done today', () => {
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const c = todoCounts([todo({ due: { date: today } }), todo({}), todo({ completed: true, completedAt: Date.now() })], today)
    expect(c).toEqual({ all: 2, today: 1, upcoming: 0, nodate: 1, done: 1 })
  })
})

describe('dueForNewTask', () => {
  it('dates a new task by the view it was added in', () => {
    expect(dueForNewTask('today', T)).toBe(T)
    expect(dueForNewTask('upcoming', T)).toBe('2026-12-16')
    expect(dueForNewTask('nodate', T)).toBeNull()
    expect(dueForNewTask(undefined, T)).toBeNull()
  })
})
