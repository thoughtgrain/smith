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

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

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

/**
 * What a task carries beyond what Reminders can hold: a checklist, tags, its Smith project, a
 * deadline apart from when you'll do it, Someday, This Evening, repeating, and its place in the
 * order. Smith keeps these next to the tasks for both sources (todos/extras.ts), keyed by todoKey,
 * like the links to chats.
 *
 * `due` is when you'll do it (Things' "When"); `deadline` is when it has to be done by.
 */
export interface TodoExtras {
  checklist?: TodoChecklistItem[]
  /** Lower-case words without the #, e.g. 'home' */
  tags?: string[]
  /** A Smith project's slug */
  project?: string
  /** yyyy-mm-dd */
  deadline?: string
  /** Put away for later: kept out of Today, Upcoming and Anytime until it gets a date */
  someday?: boolean
  /** Today, in the evening part */
  evening?: boolean
  repeat?: TodoRepeat
  /** Place in a hand-made order (drag to reorder); lower comes first */
  rank?: number
}

export interface TodoChecklistItem {
  id: string
  title: string
  done: boolean
}

export type TodoRepeatUnit = 'day' | 'week' | 'month' | 'year'

/** Every `every` `unit`s, counted from the task's date (or the day it was done, without one) */
export interface TodoRepeat {
  every: number
  unit: TodoRepeatUnit
}

/** A change to the extras: a field set to null is cleared */
export type TodoExtrasPatch = { [K in keyof TodoExtras]?: TodoExtras[K] | null }

export const TODO_EXTRA_KEYS = ['checklist', 'tags', 'project', 'deadline', 'someday', 'evening', 'repeat', 'rank'] as const satisfies readonly (keyof TodoExtras)[]

export const TODO_TAG_MAX = 40
export const TODO_TAGS_MAX = 20
export const TODO_CHECKLIST_MAX = 100

/** A tag as stored: lower case, no #, letters, digits, - and _ only */
export function cleanTag(raw: string): string {
  return raw.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, TODO_TAG_MAX)
}

const REPEAT_UNITS: readonly TodoRepeatUnit[] = ['day', 'week', 'month', 'year']

/**
 * Checks one extras patch from untrusted input. Unknown keys and bad values are dropped; null
 * stays null (clear that field). Throws nothing.
 */
export function cleanTodoExtrasPatch(raw: unknown): TodoExtrasPatch {
  const i = (raw ?? {}) as Record<string, unknown>
  const out: TodoExtrasPatch = {}
  if (i.checklist === null) out.checklist = null
  else if (Array.isArray(i.checklist)) {
    out.checklist = i.checklist.slice(0, TODO_CHECKLIST_MAX).flatMap((c): TodoChecklistItem[] => {
      const v = c as Partial<TodoChecklistItem>
      if (typeof v?.id !== 'string' || !v.id || v.id.length > 64 || typeof v.title !== 'string') return []
      return [{ id: v.id, title: v.title.replace(/\s+/g, ' ').trim().slice(0, TODO_TITLE_MAX), done: v.done === true }]
    })
  }
  if (i.tags === null) out.tags = null
  else if (Array.isArray(i.tags)) {
    out.tags = [...new Set(i.tags.filter((x): x is string => typeof x === 'string').map(cleanTag).filter(Boolean))].slice(0, TODO_TAGS_MAX)
  }
  if (i.project === null) out.project = null
  else if (typeof i.project === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(i.project)) out.project = i.project
  if (i.deadline === null) out.deadline = null
  else if (typeof i.deadline === 'string' && DATE.test(i.deadline)) out.deadline = i.deadline
  if (i.someday === null || typeof i.someday === 'boolean') out.someday = i.someday
  if (i.evening === null || typeof i.evening === 'boolean') out.evening = i.evening
  if (i.repeat === null) out.repeat = null
  else if (i.repeat && typeof i.repeat === 'object') {
    const v = i.repeat as Partial<TodoRepeat>
    if (REPEAT_UNITS.includes(v.unit as TodoRepeatUnit) && Number.isInteger(v.every) && v.every! >= 1 && v.every! <= 365) {
      out.repeat = { every: v.every!, unit: v.unit! }
    }
  }
  if (i.rank === null) out.rank = null
  else if (typeof i.rank === 'number' && Number.isFinite(i.rank)) out.rank = i.rank
  return out
}

/** Splits a patch (or a new task) into what the task's own source stores and the extras Smith keeps. */
export function splitTodoExtras<T extends object>(input: T): { core: Omit<T, keyof TodoExtras>; extras: TodoExtrasPatch } {
  const core: Record<string, unknown> = {}
  const extras: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(input)) {
    if ((TODO_EXTRA_KEYS as readonly string[]).includes(k)) extras[k] = v
    else core[k] = v
  }
  return { core: core as Omit<T, keyof TodoExtras>, extras: cleanTodoExtrasPatch(extras) }
}

/** Applies an extras patch: null clears a field; empty lists and false flags aren't kept. */
export function applyTodoExtrasPatch(current: TodoExtras, patch: TodoExtrasPatch): TodoExtras {
  const next: Record<string, unknown> = { ...current }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    if (v === null || v === false || (Array.isArray(v) && v.length === 0)) delete next[k]
    else next[k] = v
  }
  return next as TodoExtras
}

export interface Todo extends TodoExtras {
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
  /** Show Home's picture behind the Tasks map, with the panels frosted over it */
  pictureBehind: boolean
  /** How the page for all tasks shows them: the map (when × how much it matters) or the list */
  allTasksAs: 'map' | 'list'
}

export const TODOS_DEFAULTS: TodosSettings = { source: 'smith', lists: [], defaultList: null, pictureBehind: false, allTasksAs: 'map' }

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

export interface NewTodo extends TodoExtrasPatch {
  title: string
  listId?: string
  notes?: string
  due?: TodoDue | null
  priority?: TodoPriority
}

export interface TodoPatch extends TodoExtrasPatch {
  title?: string
  notes?: string | null
  due?: TodoDue | null
  completed?: boolean
  priority?: TodoPriority
}

export const TODO_TITLE_MAX = 500
export const TODO_NOTES_MAX = 4000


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
    pictureBehind: raw?.pictureBehind === true,
    allTasksAs: raw?.allTasksAs === 'list' ? 'list' : 'map',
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
