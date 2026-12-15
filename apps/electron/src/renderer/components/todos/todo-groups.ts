/**
 * How Tasks splits the list, shared by the task list and the sidebar's counts so the two agree.
 *
 * Every open task: Overdue, Today, one group per day coming up, No date, then Done folded away.
 * A view (picked under Tasks in the sidebar) shows one part of that.
 */

import { sortTodos, todoGroup, type Todo } from '@smith/shared/todos/types'
import type { TodosView } from '../../../shared/types'
import { todayKey } from './useTodos'

export interface TodoListGroup {
  key: string
  /** A label key with its options, or a day to format ('day:2026-12-17') */
  label: { key: string; count?: number } | { day: string }
  items: Todo[]
  /** Folded until opened (Done) */
  collapsible?: boolean
}

/** Done tasks completed in the last two weeks are shown; older ones live in Reminders or the file. */
const DONE_DAYS = 14

function recentDone(todo: Todo, now: number): boolean {
  return todo.completed && (!todo.completedAt || now - todo.completedAt < DONE_DAYS * 86_400_000)
}

export function groupTodos(todos: readonly Todo[], view: TodosView | undefined, today = todayKey(), now = Date.now()): TodoListGroup[] {
  const sorted = sortTodos(todos, today)
  const by = (g: ReturnType<typeof todoGroup>) => sorted.filter(t => todoGroup(t, today) === g)
  const overdue = by('overdue')
  const dueToday = by('today')
  const upcoming = by('upcoming')
  const someday = by('someday')
  const done = sorted.filter(t => recentDone(t, now)).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))

  const days: TodoListGroup[] = []
  for (const todo of upcoming) {
    const date = todo.due!.date
    const last = days[days.length - 1]
    if (last && 'day' in last.label && last.label.day === date) last.items.push(todo)
    else days.push({ key: `day:${date}`, label: { day: date }, items: [todo] })
  }

  const groups: TodoListGroup[] = []
  const push = (g: TodoListGroup) => { if (g.items.length) groups.push(g) }
  if (view === undefined || view === 'today') {
    push({ key: 'overdue', label: { key: 'todos.group.overdue' }, items: overdue })
    push({ key: 'today', label: { key: 'todos.group.today' }, items: dueToday })
  }
  if (view === undefined || view === 'upcoming') groups.push(...days)
  if (view === undefined || view === 'nodate') push({ key: 'someday', label: { key: 'todos.group.someday' }, items: someday })
  if (view === undefined) push({ key: 'done', label: { key: 'todos.group.done' }, items: done, collapsible: true })
  if (view === 'today') {
    const doneToday = done.filter(t => t.completedAt && todayKey(new Date(t.completedAt)) === today)
    push({ key: 'done', label: { key: 'todos.group.doneToday' }, items: doneToday, collapsible: true })
  }
  if (view === 'done') push({ key: 'done', label: { key: 'todos.group.done' }, items: done })
  return groups
}

/** The numbers beside each view in the sidebar: what's still open there (Done: what's done today). */
export function todoCounts(todos: readonly Todo[], today = todayKey()): Record<'all' | TodosView, number> {
  let all = 0, todayN = 0, upcoming = 0, nodate = 0, done = 0
  for (const t of todos) {
    const g = todoGroup(t, today)
    if (g === 'done') {
      if (t.completedAt && todayKey(new Date(t.completedAt)) === today) done++
      continue
    }
    all++
    if (g === 'overdue' || g === 'today') todayN++
    else if (g === 'upcoming') upcoming++
    else nodate++
  }
  return { all, today: todayN, upcoming, nodate, done }
}

/** The date a task added in a view gets: Today adds for today, Coming up for tomorrow. */
export function dueForNewTask(view: TodosView | undefined, today = todayKey()): string | null {
  if (view === 'today') return today
  if (view === 'upcoming') {
    const [y, m, d] = today.split('-').map(Number)
    return todayKey(new Date(y!, m! - 1, d! + 1))
  }
  return null
}
