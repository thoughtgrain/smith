/**
 * The Tasks map's rules (pure, shared by the page and its tests).
 *
 * The map is a 3 × 2 grid: across is *when* (Today, This week, Later), down is *how much it
 * matters* (more, less). Where a task sits comes from what it already has, so the map is a view of
 * the same tasks the lists show, not a second copy:
 *
 * - When: Today is what the Today list holds (due today or earlier, or its deadline has come);
 *   This week is dated within the next six days; Later is everything else open (later dates,
 *   no date, Someday).
 * - How much it matters: the task's own priority, which Reminders keeps too. High (and medium)
 *   is "matters more", low is "matters less". A task with no priority gets Smith's guess: it
 *   matters more when it's overdue or its deadline is within two days. Moving it up or down
 *   sets the priority, so a guess never overrides what you chose.
 *
 * Moving a task changes only what the move means: to Today dates it today, to This week dates it
 * tomorrow (unless it's already this week), to Later takes its date off (a Someday task stays
 * put away). Up and down set high or low priority.
 */

import { addDays } from '@smith/shared/todos/schedule'
import type { Todo, TodoPatch, TodoPriority } from '@smith/shared/todos/types'
import { orderSection, partOf } from './todo-groups'

export type MapWhen = 'today' | 'week' | 'later'
export type MapMatters = 'more' | 'less'
export interface MapCell { when: MapWhen; matters: MapMatters }

export const MAP_WHENS: readonly MapWhen[] = ['today', 'week', 'later']
export const MAP_MATTERS: readonly MapMatters[] = ['more', 'less']

/** Days ahead that still count as This week, after today */
export const WEEK_DAYS = 6
/** A deadline this close (or passed) makes Smith guess "matters more" */
export const GUESS_DEADLINE_DAYS = 2

export function whenOf(todo: Pick<Todo, 'completed' | 'due' | 'deadline' | 'someday'>, today: string): MapWhen {
  if (partOf(todo as Todo, today) === 'today') return 'today'
  if (todo.due && todo.due.date <= addDays(today, WEEK_DAYS)) return 'week'
  return 'later'
}

/** Why a task sits where it does on the down axis: set by you, or Smith's guess and its reason */
export type MattersReason = 'set' | 'overdue' | 'deadline' | 'none'

export function mattersOf(todo: Pick<Todo, 'priority' | 'due' | 'deadline'>, today: string): { matters: MapMatters; reason: MattersReason } {
  if (todo.priority === 1 || todo.priority === 5) return { matters: 'more', reason: 'set' }
  if (todo.priority === 9) return { matters: 'less', reason: 'set' }
  if (todo.due && todo.due.date < today) return { matters: 'more', reason: 'overdue' }
  if (todo.deadline && todo.deadline <= addDays(today, GUESS_DEADLINE_DAYS)) return { matters: 'more', reason: 'deadline' }
  return { matters: 'less', reason: 'none' }
}

export function cellOf(todo: Todo, today: string): MapCell {
  return { when: whenOf(todo, today), matters: mattersOf(todo, today).matters }
}

export const cellKey = (c: MapCell) => `${c.when}:${c.matters}`

/** Open tasks by cell, each cell in the lists' own order */
export function mapCells(todos: readonly Todo[], today: string, project?: string | null): Map<string, Todo[]> {
  const out = new Map<string, Todo[]>()
  for (const w of MAP_WHENS) for (const m of MAP_MATTERS) out.set(cellKey({ when: w, matters: m }), [])
  for (const t of todos) {
    if (t.completed) continue
    if (project && t.project !== project) continue
    out.get(cellKey(cellOf(t, today)))!.push(t)
  }
  for (const [k, items] of out) out.set(k, orderSection(items, today))
  return out
}

/** What moving a task to a cell changes; empty when nothing needs to */
export function movePatch(todo: Todo, to: MapCell, today: string): TodoPatch {
  const from = cellOf(todo, today)
  const patch: TodoPatch = {}
  if (to.when !== from.when) {
    if (to.when === 'today') patch.due = { date: today, ...(todo.due?.date === today && todo.due.time ? { time: todo.due.time } : {}) }
    else if (to.when === 'week') patch.due = { date: addDays(today, 1) }
    else if (todo.due) patch.due = null
  }
  // Set the priority when the row changes, or when the new date would flip Smith's guess away
  // from the row it was put in (an overdue task moved to Today is no longer guessed "more")
  const after = { ...todo, ...(patch.due !== undefined ? { due: patch.due ?? undefined } : {}) }
  if (to.matters !== from.matters || mattersOf(after, today).matters !== to.matters) {
    const priority: TodoPriority = to.matters === 'more' ? 1 : 9
    if (priority !== todo.priority) patch.priority = priority
  }
  return patch
}

/** The cell one arrow key away, or the same cell at an edge */
export function stepCell(c: MapCell, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): MapCell {
  const w = MAP_WHENS.indexOf(c.when)
  if (key === 'ArrowLeft') return { ...c, when: MAP_WHENS[Math.max(0, w - 1)]! }
  if (key === 'ArrowRight') return { ...c, when: MAP_WHENS[Math.min(MAP_WHENS.length - 1, w + 1)]! }
  if (key === 'ArrowUp') return { ...c, matters: 'more' }
  return { ...c, matters: 'less' }
}

/** Where a task about to be added lands: its when from the date it was given, matters from "!" or the guess */
export function landingCell(input: { due?: { date: string }; someday?: boolean; deadline?: string; important?: boolean }, today: string): MapCell {
  const draft = { completed: false, due: input.someday ? undefined : input.due, deadline: input.deadline, someday: input.someday, priority: (input.important ? 1 : 0) as TodoPriority }
  return { when: whenOf(draft, today), matters: mattersOf(draft, today).matters }
}

/** What Next up shows when nothing is picked: the first task in the most pressing cell that has one */
export function nextUp(cells: Map<string, Todo[]>): Todo | null {
  for (const key of ['today:more', 'today:less', 'week:more', 'later:more', 'week:less', 'later:less']) {
    const first = cells.get(key)?.[0]
    if (first) return first
  }
  return null
}

export interface DeadlineSoon { todo: Todo; date: string; days: number; kind: 'deadline' | 'due' }

/** The nearest dates coming up (a deadline, else the date it's due), soonest first, overdue included */
export function deadlinesSoon(todos: readonly Todo[], today: string, max = 4): DeadlineSoon[] {
  const toDays = (date: string) => {
    const [a, b] = [date, today].map(d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y!, m! - 1, dd!) })
    return Math.round((a! - b!) / 86_400_000)
  }
  return todos
    .filter(t => !t.completed && (t.deadline || t.due))
    .map((t): DeadlineSoon => t.deadline
      ? { todo: t, date: t.deadline, days: toDays(t.deadline), kind: 'deadline' }
      : { todo: t, date: t.due!.date, days: toDays(t.due!.date), kind: 'due' })
    .sort((a, b) => a.days - b.days || a.todo.title.localeCompare(b.todo.title))
    .slice(0, max)
}
