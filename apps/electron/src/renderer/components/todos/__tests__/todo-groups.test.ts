import { describe, expect, it } from 'bun:test'
import type { Todo } from '@smith/shared/todos/types'
import { defaultsForView, orderSection, todoCounts, todoSections, weekStrip } from '../todo-groups'

const T = '2026-12-15'
let n = 0
function todo(over: Partial<Todo>): Todo {
  return { id: String(++n), listId: 'inbox', title: `t${n}`, completed: false, priority: 0, source: 'smith', ...over } as Todo
}

const late = todo({ title: 'late', due: { date: '2026-12-14' } })
const now = todo({ title: 'now', due: { date: T } })
const eve = todo({ title: 'eve', due: { date: T }, evening: true })
const deadline = todo({ title: 'deadline today', deadline: T })
const thu = todo({ title: 'thu', due: { date: '2026-12-17' } })
const free = todo({ title: 'free' })
const proj = todo({ title: 'proj', project: 'trail-app' })
const later = todo({ title: 'later', someday: true })
const done = todo({ title: 'did', completed: true, completedAt: new Date(2026, 11, 15, 9).getTime() })
const all = [late, now, eve, deadline, thu, free, proj, later, done]
const titles = (s: { items: Todo[] }) => s.items.map(t => t.title)

describe('todoSections', () => {
  it('Today has what is due or past due, deadlines that came, and This Evening', () => {
    const s = todoSections(all, 'today', T)
    expect(s.map(x => x.kind)).toEqual(['plain', 'evening'])
    expect(titles(s[0]!).sort()).toEqual(['deadline today', 'late', 'now'])
    expect(titles(s[1]!)).toEqual(['eve'])
  })

  it('Upcoming is by day, Anytime and Someday by project, Logbook by day done', () => {
    expect(todoSections(all, 'upcoming', T).map(x => x.value)).toEqual(['2026-12-17'])
    expect(todoSections(all, 'anytime', T).map(x => [x.kind, x.value, titles(x)])).toEqual([['plain', '', ['free']], ['project', 'trail-app', ['proj']]])
    expect(titles(todoSections(all, 'someday', T)[0]!)).toEqual(['later'])
    expect(todoSections(all, 'done', T).map(x => x.value)).toEqual(['2026-12-15'])
  })

  it('the whole list names each part', () => {
    expect(todoSections(all, undefined, T).filter(x => x.kind === 'part').map(x => x.value)).toEqual(['today', 'upcoming', 'anytime', 'someday'])
  })
})

describe('orderSection', () => {
  it('puts the hand-made order first', () => {
    const a = todo({ title: 'a' }), b = todo({ title: 'b', rank: 0 }), c = todo({ title: 'c' })
    expect(orderSection([a, b, c], T).map(t => t.title)).toEqual(['b', 'a', 'c'])
  })
})

describe('counts and defaults', () => {
  it('counts each part', () => {
    expect(todoCounts(all, T)).toMatchObject({ today: 4, upcoming: 1, anytime: 2, someday: 1, all: 7 })
  })
  it('dates a new task by its view', () => {
    expect(defaultsForView('today', T)).toEqual({ due: { date: T } })
    expect(defaultsForView('upcoming', T)).toEqual({ due: { date: '2026-12-16' } })
    expect(defaultsForView('someday', T)).toEqual({ someday: true })
    expect(defaultsForView('anytime', T)).toEqual({})
  })
  it('lays out the week ahead', () => {
    const w = weekStrip(all, T)
    expect(w).toHaveLength(7)
    expect(w[1]).toEqual({ date: '2026-12-17', count: 1 })
  })
})
