import { describe, expect, it } from 'bun:test'
import type { Todo } from '@smith/shared/todos/types'
import { cellOf, deadlinesSoon, landingCell, mapCells, mattersOf, movePatch, nextUp, stepCell, whenOf } from '../task-map'

// Tuesday, December 15 2026
const today = '2026-12-15'
let n = 0
const task = (over: Partial<Todo> = {}): Todo => ({ id: `t${++n}`, listId: 'inbox', title: `Task ${n}`, completed: false, priority: 0, source: 'smith', ...over })

describe('where a task sits', () => {
  it('puts it in Today, This week or Later by its date', () => {
    expect(whenOf(task({ due: { date: today } }), today)).toBe('today')
    expect(whenOf(task({ due: { date: '2026-12-10' } }), today)).toBe('today')
    expect(whenOf(task({ deadline: today }), today)).toBe('today')
    expect(whenOf(task({ due: { date: '2026-12-21' } }), today)).toBe('week')
    expect(whenOf(task({ due: { date: '2026-12-22' } }), today)).toBe('later')
    expect(whenOf(task(), today)).toBe('later')
    expect(whenOf(task({ someday: true }), today)).toBe('later')
  })

  it('uses the priority you set, and guesses only without one', () => {
    expect(mattersOf(task({ priority: 1 }), today)).toEqual({ matters: 'more', reason: 'set' })
    expect(mattersOf(task({ priority: 9, due: { date: '2026-12-01' } }), today)).toEqual({ matters: 'less', reason: 'set' })
    expect(mattersOf(task({ due: { date: '2026-12-14' } }), today)).toEqual({ matters: 'more', reason: 'overdue' })
    expect(mattersOf(task({ deadline: '2026-12-17' }), today)).toEqual({ matters: 'more', reason: 'deadline' })
    expect(mattersOf(task({ deadline: '2026-12-18' }), today)).toEqual({ matters: 'less', reason: 'none' })
  })

  it('groups open tasks by cell, filtered by project', () => {
    const cells = mapCells([
      task({ title: 'a', due: { date: today }, priority: 1, project: 'trip' }),
      task({ title: 'b', due: { date: today }, project: 'home' }),
      task({ title: 'c', completed: true, due: { date: today } }),
    ], today, 'trip')
    expect(cells.get('today:more')!.map(t => t.title)).toEqual(['a'])
    expect(cells.get('today:less')).toEqual([])
  })
})

describe('moving a task', () => {
  it('dates it for Today, tomorrow for This week, and clears the date for Later', () => {
    const t = task({ due: { date: '2026-12-25' } })
    expect(movePatch(t, { when: 'today', matters: 'less' }, today)).toEqual({ due: { date: today } })
    expect(movePatch(t, { when: 'week', matters: 'less' }, today)).toEqual({ due: { date: '2026-12-16' } })
    expect(movePatch(task({ due: { date: today } }), { when: 'later', matters: 'less' }, today)).toEqual({ due: null })
  })

  it('sets the priority when the row changes', () => {
    expect(movePatch(task(), { when: 'later', matters: 'more' }, today)).toEqual({ priority: 1 })
    expect(movePatch(task({ priority: 1 }), { when: 'later', matters: 'less' }, today)).toEqual({ priority: 9 })
  })

  it('keeps a guessed "more" when the new date would undo the guess', () => {
    // Overdue (guessed more), moved to This week in the same row: no longer overdue, so set it
    expect(movePatch(task({ due: { date: '2026-12-10' } }), { when: 'week', matters: 'more' }, today)).toEqual({ due: { date: '2026-12-16' }, priority: 1 })
  })

  it('changes nothing when it stays put', () => {
    expect(movePatch(task({ due: { date: '2026-12-18' }, priority: 9 }), { when: 'week', matters: 'less' }, today)).toEqual({})
  })

  it('steps one cell with the arrow keys, stopping at the edges', () => {
    expect(stepCell({ when: 'today', matters: 'more' }, 'ArrowLeft')).toEqual({ when: 'today', matters: 'more' })
    expect(stepCell({ when: 'today', matters: 'more' }, 'ArrowRight')).toEqual({ when: 'week', matters: 'more' })
    expect(stepCell({ when: 'later', matters: 'more' }, 'ArrowDown')).toEqual({ when: 'later', matters: 'less' })
  })
})

describe('the side of the map', () => {
  it('says where a new task will land', () => {
    expect(landingCell({ due: { date: '2026-12-18' }, important: true }, today)).toEqual({ when: 'week', matters: 'more' })
    expect(landingCell({}, today)).toEqual({ when: 'later', matters: 'less' })
    expect(landingCell({ someday: true, deadline: '2026-12-16' }, today)).toEqual({ when: 'later', matters: 'more' })
  })

  it('picks Next up from the most pressing cell', () => {
    const a = task({ due: { date: '2026-12-18' }, priority: 1 })
    const b = task({ due: { date: today } })
    expect(nextUp(mapCells([a, b], today))?.id).toBe(b.id)
  })

  it('lists the nearest dates, deadlines first when a task has one', () => {
    const list = deadlinesSoon([
      task({ title: 'late', due: { date: '2026-12-14' } }),
      task({ title: 'talk', due: { date: '2026-12-16' }, deadline: '2026-12-18' }),
      task({ title: 'none' }),
    ], today)
    expect(list.map(d => [d.todo.title, d.days, d.kind])).toEqual([['late', -1, 'due'], ['talk', 3, 'deadline']])
  })
})

it('cellOf combines both axes', () => {
  expect(cellOf(task({ due: { date: today }, priority: 1 }), today)).toEqual({ when: 'today', matters: 'more' })
})
