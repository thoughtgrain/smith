/**
 * How Tasks lays its views out, shared by the page and the sidebar's counts so the two agree.
 * The views follow Things:
 *
 * - Today: what's due today or earlier, and anything whose deadline has come; This Evening under it
 * - Upcoming: what's dated after today, one section per day
 * - Anytime: open tasks without a date and not put away, by project
 * - Someday: put away for later, by project
 * - Logbook (done): done tasks, by the day they were done
 * - no view: Today, Upcoming, Anytime and Someday on one page
 *
 * Inside a section, a hand-made order (rank, from drag to reorder) comes first, then the usual
 * order: date and time, priority, title.
 */

import { sortTodos, todoKey, type Todo } from '@smith/shared/todos/types'
import { addDays } from '@smith/shared/todos/schedule'
import type { TodosView } from '../../../shared/types'
import { todayKey } from './useTodos'

export type TodoSectionKind = 'plain' | 'evening' | 'day' | 'project' | 'part' | 'doneDay'

export interface TodoSection {
  key: string
  kind: TodoSectionKind
  /** 'day' and 'doneDay': the date; 'project': the slug ('' for none); 'part': the view it summarises */
  value?: string
  items: Todo[]
}

type Part = 'today' | 'upcoming' | 'anytime' | 'someday'

export function partOf(todo: Todo, today: string): Part | 'done' {
  if (todo.completed) return 'done'
  if (todo.due && todo.due.date <= today) return 'today'
  if (todo.deadline && todo.deadline <= today && !(todo.due && todo.due.date > today)) return 'today'
  if (todo.due) return 'upcoming'
  return todo.someday ? 'someday' : 'anytime'
}

/** The hand-made order first, then the usual one */
export function orderSection(items: readonly Todo[], today: string): Todo[] {
  const usual = sortTodos(items, today)
  const at = new Map(usual.map((t, i) => [todoKey(t), i]))
  return [...usual].sort((a, b) => {
    const ra = a.rank ?? Number.POSITIVE_INFINITY
    const rb = b.rank ?? Number.POSITIVE_INFINITY
    if (ra !== rb) return ra - rb
    return at.get(todoKey(a))! - at.get(todoKey(b))!
  })
}

function byProject(items: Todo[], today: string, prefix: string): TodoSection[] {
  const groups = new Map<string, Todo[]>()
  for (const t of items) groups.set(t.project ?? '', [...(groups.get(t.project ?? '') ?? []), t])
  // Tasks without a project first, then projects by slug (the page shows their names)
  return [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b))).map(slug => ({
    key: `${prefix}project:${slug}`,
    kind: slug ? 'project' : 'plain',
    value: slug,
    items: orderSection(groups.get(slug)!, today),
  }))
}

function todaySections(items: Todo[], today: string, prefix = ''): TodoSection[] {
  const day = items.filter(t => !t.evening)
  const evening = items.filter(t => t.evening)
  const out: TodoSection[] = []
  if (day.length) out.push({ key: `${prefix}today`, kind: 'plain', items: orderSection(day, today) })
  if (evening.length) out.push({ key: `${prefix}evening`, kind: 'evening', items: orderSection(evening, today) })
  return out
}

function upcomingSections(items: Todo[], today: string, prefix = ''): TodoSection[] {
  const days = new Map<string, Todo[]>()
  for (const t of items) days.set(t.due!.date, [...(days.get(t.due!.date) ?? []), t])
  return [...days.keys()].sort().map(date => ({ key: `${prefix}day:${date}`, kind: 'day', value: date, items: orderSection(days.get(date)!, today) }))
}

export function todoSections(todos: readonly Todo[], view: TodosView | undefined, today = todayKey()): TodoSection[] {
  const parts: Record<Part | 'done', Todo[]> = { today: [], upcoming: [], anytime: [], someday: [], done: [] }
  for (const t of todos) parts[partOf(t, today)].push(t)

  switch (view) {
    case 'today': return todaySections(parts.today, today)
    case 'upcoming': return upcomingSections(parts.upcoming, today)
    case 'anytime': return byProject(parts.anytime, today, '')
    case 'someday': return byProject(parts.someday, today, '')
    case 'done': {
      const days = new Map<string, Todo[]>()
      for (const t of parts.done) {
        const d = t.completedAt ? todayKey(new Date(t.completedAt)) : ''
        days.set(d, [...(days.get(d) ?? []), t])
      }
      return [...days.keys()].sort().reverse().map(date => ({
        key: `done:${date}`,
        kind: 'doneDay',
        value: date,
        items: [...days.get(date)!].sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
      }))
    }
    default: {
      // Everything open, part by part, under the part's own name
      const out: TodoSection[] = []
      for (const part of ['today', 'upcoming', 'anytime', 'someday'] as const) {
        if (!parts[part].length) continue
        out.push({ key: `part:${part}`, kind: 'part', value: part, items: [] })
        if (part === 'today') out.push(...todaySections(parts.today, today, 'all:'))
        else if (part === 'upcoming') out.push(...upcomingSections(parts.upcoming, today, 'all:'))
        else out.push(...byProject(parts[part], today, `all:${part}:`))
      }
      return out
    }
  }
}

/** The numbers beside each view in the sidebar: what's open there (Logbook: done today) */
export function todoCounts(todos: readonly Todo[], today = todayKey()): Record<'all' | TodosView, number> {
  const c = { all: 0, today: 0, upcoming: 0, anytime: 0, someday: 0, done: 0 }
  for (const t of todos) {
    const p = partOf(t, today)
    if (p === 'done') {
      if (t.completedAt && todayKey(new Date(t.completedAt)) === today) c.done++
      continue
    }
    c[p]++
    if (p !== 'someday') c.all++
  }
  return c
}

/** What a task added in a view starts with: Today adds for today, Upcoming for tomorrow, Someday puts it away */
export function defaultsForView(view: TodosView | undefined, today = todayKey()): { due?: { date: string }; someday?: boolean } {
  if (view === 'today') return { due: { date: today } }
  if (view === 'upcoming') return { due: { date: addDays(today, 1) } }
  if (view === 'someday') return { someday: true }
  return {}
}

/** The next seven days from tomorrow, for Upcoming's strip, with how many tasks each has */
export function weekStrip(todos: readonly Todo[], today = todayKey()): { date: string; count: number }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i + 1)
    return { date, count: todos.filter(t => !t.completed && t.due?.date === date).length }
  })
}
