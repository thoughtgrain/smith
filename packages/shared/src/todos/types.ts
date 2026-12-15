/**
 * Tasks: your own to-dos (the agent's multi-step work is called Jobs). Browser-safe shapes and pure
 * rules; the server side is server-core handlers/rpc/todos.ts.
 *
 * Two places a task can live:
 * - Apple Reminders (macOS): the lists you pick in Settings › Tasks are read and written straight
 *   through EventKit, so Reminders stays the one copy and nothing needs merging.
 * - Smith's own list (`<config dir>/todos/todos.json`): where Reminders isn't available or isn't
 *   wanted.
 */

export type TodoSource = 'reminders' | 'smith'

export interface TodoDue {
  /** Local date, yyyy-mm-dd */
  date: string
  /** Local time, HH:mm, when the due date has one */
  time?: string
}

/** Reminders' priorities: 0 none, 1 high, 5 medium, 9 low */
export type TodoPriority = 0 | 1 | 5 | 9

export interface TodoList {
  id: string
  title: string
  /** #rrggbb, from Reminders */
  color?: string
  source: TodoSource
}

export interface Todo {
  id: string
  listId: string
  title: string
  notes?: string
  due?: TodoDue
  completed: boolean
  completedAt?: number
  priority: TodoPriority
  createdAt?: number
  modifiedAt?: number
  source: TodoSource
  /** Chats tied to this task, newest last (filled in by the server from todos/links.ts) */
  chats?: TodoChatLink[]
}

/**
 * A task's tie to a chat. Kept by Smith next to the tasks (never in Reminders), so it works for
 * both sources:
 * - 'from': the chat added the task (add_todo)
 * - 'started': the chat was started from the task ("Work on this")
 */
export interface TodoChatLink {
  sessionId: string
  kind: 'from' | 'started'
  at: number
}

/** The key a task's links are stored under: its source and id, since the two lists can share ids. */
export function todoKey(t: { id: string; source: TodoSource }): string {
  return `${t.source}:${t.id}`
}

export interface TodosSettings {
  source: TodoSource
  /** Reminders lists shown in Smith (ids); empty means none picked yet */
  lists: string[]
  /** Where new tasks go (a Reminders list id, or 'inbox' for Smith's own list) */
  defaultList: string | null
}

export const TODOS_DEFAULTS: TodosSettings = { source: 'smith', lists: [], defaultList: null }

/** Smith's own list */
export const SMITH_INBOX_ID = 'inbox'

/**
 * Whether Smith may use Reminders:
 * - 'unsupported': not a Mac, or the helper isn't built
 * - 'notDetermined': macOS hasn't asked yet
 * - 'denied' / 'restricted' / 'writeOnly': turned off in System Settings › Privacy › Reminders
 * - 'granted': full access
 */
export type RemindersAccess = 'unsupported' | 'notDetermined' | 'denied' | 'restricted' | 'writeOnly' | 'granted'

export interface TodosState {
  settings: TodosSettings
  access: RemindersAccess
  /** Every list there is to pick from (Reminders lists when access is granted, else Smith's) */
  lists: TodoList[]
}

export interface NewTodo {
  title: string
  listId?: string
  notes?: string
  due?: TodoDue | null
  priority?: TodoPriority
}

export interface TodoPatch {
  title?: string
  notes?: string | null
  due?: TodoDue | null
  completed?: boolean
  priority?: TodoPriority
}

export const TODO_TITLE_MAX = 500
export const TODO_NOTES_MAX = 4000

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function isTodoDue(value: unknown): value is TodoDue {
  if (!value || typeof value !== 'object') return false
  const v = value as { date?: unknown; time?: unknown }
  return typeof v.date === 'string' && DATE.test(v.date) && (v.time === undefined || (typeof v.time === 'string' && TIME.test(v.time)))
}

export function normalizeTodosSettings(raw: Partial<TodosSettings> | null | undefined): TodosSettings {
  return {
    source: raw?.source === 'reminders' ? 'reminders' : 'smith',
    lists: Array.isArray(raw?.lists) ? [...new Set(raw!.lists.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 300))] : [],
    defaultList: typeof raw?.defaultList === 'string' && raw.defaultList ? raw.defaultList : null,
  }
}

/** Where a task sits on the list: overdue, today, upcoming, no date or done. */
export type TodoGroup = 'overdue' | 'today' | 'upcoming' | 'someday' | 'done'

export const TODO_GROUP_ORDER: readonly TodoGroup[] = ['overdue', 'today', 'upcoming', 'someday', 'done']

export function todoGroup(todo: Pick<Todo, 'completed' | 'due'>, today: string): TodoGroup {
  if (todo.completed) return 'done'
  if (!todo.due) return 'someday'
  if (todo.due.date < today) return 'overdue'
  if (todo.due.date === today) return 'today'
  return 'upcoming'
}

/** Sorted for showing: by group, then due date and time, then priority (high first), then title. */
export function sortTodos<T extends Pick<Todo, 'completed' | 'due' | 'priority' | 'title' | 'completedAt'>>(todos: readonly T[], today: string): T[] {
  const rank = (p: TodoPriority) => (p === 0 ? 10 : p)
  return [...todos].sort((a, b) => {
    const ga = TODO_GROUP_ORDER.indexOf(todoGroup(a, today))
    const gb = TODO_GROUP_ORDER.indexOf(todoGroup(b, today))
    if (ga !== gb) return ga - gb
    if (a.completed && b.completed) return (b.completedAt ?? 0) - (a.completedAt ?? 0)
    const da = a.due ? `${a.due.date} ${a.due.time ?? '99:99'}` : ''
    const db = b.due ? `${b.due.date} ${b.due.time ?? '99:99'}` : ''
    if (da !== db) return da < db ? -1 : 1
    if (a.priority !== b.priority) return rank(a.priority) - rank(b.priority)
    return a.title.localeCompare(b.title)
  })
}
