/**
 * Tasks' operations (todos/types.ts), shared by the todos:* RPC handlers and the add_todo /
 * list_todos chat tools so both behave the same: Reminders lists through the app's EventKit helper
 * when Settings › Tasks says so and macOS allows it, else Smith's own list. Reminders stays the one
 * copy of a Reminders task: every read and write goes straight to it.
 */

import {
  SMITH_INBOX,
  addLocalTodo,
  deleteLocalTodo,
  getTodosSettings,
  listLocalTodos,
  setTodosSettings,
  updateLocalTodo,
} from '@smith/shared/todos/local-store'
import { addTodoLink, readTodoLinks, removeTodoLinks, todoKeysForSession } from '@smith/shared/todos/links'
import {
  TODO_NOTES_MAX,
  TODO_TITLE_MAX,
  isTodoDue,
  todoKey,
  type NewTodo,
  type RemindersAccess,
  type Todo,
  type TodoList,
  type TodoPatch,
  type TodoPriority,
  type TodoSource,
  type TodosSettings,
  type TodosState,
} from '@smith/shared/todos/types'
import type { RemindersBridge, RemindersItem } from '../runtime/platform'

const PRIORITIES: readonly TodoPriority[] = [0, 1, 5, 9]

function priorityOf(value: unknown): TodoPriority | undefined {
  return PRIORITIES.includes(value as TodoPriority) ? (value as TodoPriority) : undefined
}

function fromReminder(r: RemindersItem): Todo {
  return {
    id: r.id,
    listId: r.listId,
    title: r.title,
    ...(r.notes ? { notes: r.notes } : {}),
    ...(r.due && isTodoDue(r.due) ? { due: r.due } : {}),
    completed: r.completed,
    ...(r.completedAtMs ? { completedAt: r.completedAtMs } : {}),
    priority: priorityOf(r.priority) ?? 0,
    ...(r.createdAtMs ? { createdAt: r.createdAtMs } : {}),
    ...(r.modifiedAtMs ? { modifiedAt: r.modifiedAtMs } : {}),
    source: 'reminders',
  }
}

/** A new task from untrusted input; throws on one without a title. */
export function cleanNewTodo(input: unknown): NewTodo {
  const i = (input ?? {}) as Record<string, unknown>
  const title = typeof i.title === 'string' ? i.title.replace(/\s+/g, ' ').trim().slice(0, TODO_TITLE_MAX) : ''
  if (!title) throw new Error('A task needs a title')
  return {
    title,
    ...(typeof i.listId === 'string' && i.listId ? { listId: i.listId } : {}),
    ...(typeof i.notes === 'string' && i.notes.trim() ? { notes: i.notes.trim().slice(0, TODO_NOTES_MAX) } : {}),
    ...(isTodoDue(i.due) ? { due: i.due } : {}),
    ...(priorityOf(i.priority) !== undefined ? { priority: priorityOf(i.priority)! } : {}),
  }
}

export function cleanTodoPatch(input: unknown): TodoPatch {
  const i = (input ?? {}) as Record<string, unknown>
  const patch: TodoPatch = {}
  if (typeof i.title === 'string' && i.title.trim()) patch.title = i.title.replace(/\s+/g, ' ').trim().slice(0, TODO_TITLE_MAX)
  if (i.notes === null || typeof i.notes === 'string') patch.notes = i.notes === null ? null : (i.notes as string).slice(0, TODO_NOTES_MAX)
  if (i.due === null) patch.due = null
  else if (isTodoDue(i.due)) patch.due = i.due
  if (typeof i.completed === 'boolean') patch.completed = i.completed
  const p = priorityOf(i.priority)
  if (p !== undefined) patch.priority = p
  return patch
}

export interface TodosService {
  state(): Promise<TodosState>
  requestAccess(): Promise<TodosState>
  setSettings(patch: unknown): Promise<TodosState>
  list(opts: { includeCompleted: boolean }): Promise<Todo[]>
  /** `fromSession`: the chat adding it (add_todo), remembered as the task's 'from' link */
  add(input: unknown, opts?: { fromSession?: string }): Promise<Todo>
  update(ref: { id: string; source: TodoSource }, patch: unknown): Promise<Todo>
  remove(ref: { id: string; source: TodoSource }): Promise<void>
  /** Ties a task to a chat started from it */
  link(ref: { id: string; source: TodoSource }, sessionId: string): Promise<void>
  /** Open tasks tied to a chat */
  forSession(sessionId: string): Promise<Todo[]>
}

/** Puts each task's chat links on it. */
function withChats(todos: Todo[]): Todo[] {
  const links = readTodoLinks()
  return todos.map(t => {
    const chats = links[todoKey(t)]
    return chats ? { ...t, chats } : t
  })
}

export function createTodosService(reminders: RemindersBridge | undefined, log?: { warn(...args: unknown[]): void }): TodosService {
  async function access(): Promise<RemindersAccess> {
    if (!reminders) return 'unsupported'
    try {
      return await reminders.access()
    } catch {
      return 'unsupported'
    }
  }

  /** Reminders is in use: chosen in Settings and allowed by macOS. */
  async function usingReminders(settings: TodosSettings): Promise<boolean> {
    return settings.source === 'reminders' && (await access()) === 'granted'
  }

  async function state(): Promise<TodosState> {
    const settings = getTodosSettings()
    const acc = await access()
    let lists: TodoList[] = [SMITH_INBOX]
    if (acc === 'granted' && reminders) {
      try {
        lists = (await reminders.lists()).map(l => ({ id: l.id, title: l.title, ...(l.color ? { color: l.color } : {}), source: 'reminders' as const }))
      } catch (err) {
        log?.warn('[todos] Reminders lists failed:', err)
      }
    }
    return { settings, access: acc, lists }
  }

  async function needReminders(): Promise<RemindersBridge> {
    if (!reminders || (await access()) !== 'granted') throw new Error('Smith can’t reach Reminders right now')
    return reminders
  }

  const service: TodosService = {
    state,

    async requestAccess() {
      if (!reminders) throw new Error('Reminders isn’t available on this computer')
      await reminders.requestAccess()
      return state()
    },

    async setSettings(patch) {
      const p = (patch ?? {}) as Record<string, unknown>
      const safe: Partial<TodosSettings> = {}
      if (p.source === 'reminders' || p.source === 'smith') safe.source = p.source
      if (Array.isArray(p.lists)) safe.lists = p.lists.filter((x): x is string => typeof x === 'string').slice(0, 100)
      if (p.defaultList === null || typeof p.defaultList === 'string') safe.defaultList = p.defaultList as string | null
      if (!setTodosSettings(safe)) throw new Error('Could not save the Tasks settings: config.json could not be loaded')
      return state()
    },

    async list({ includeCompleted }) {
      const settings = getTodosSettings()
      if (await usingReminders(settings)) {
        if (settings.lists.length === 0) return []
        return withChats((await reminders!.items(settings.lists, { includeCompleted })).map(fromReminder))
      }
      return withChats(listLocalTodos({ includeCompleted }))
    },

    async add(input, opts) {
      const added = await addTodo(input)
      if (!opts?.fromSession) return added
      const link = { sessionId: opts.fromSession, kind: 'from' as const, at: Date.now() }
      addTodoLink(todoKey(added), link)
      return { ...added, chats: [link] }
    },

    async update(ref, patch) {
      const clean = cleanTodoPatch(patch)
      const updated = ref.source === 'reminders'
        ? fromReminder(await (await needReminders()).update({ id: ref.id, ...clean }))
        : updateLocalTodo(ref.id, clean)
      return withChats([updated])[0]!
    },

    async remove(ref) {
      if (ref.source === 'reminders') await (await needReminders()).remove(ref.id)
      else deleteLocalTodo(ref.id)
      removeTodoLinks(todoKey(ref))
    },

    async link(ref, sessionId) {
      if (!ref.id || !sessionId) throw new Error('Which task and chat?')
      addTodoLink(todoKey(ref), { sessionId, kind: 'started', at: Date.now() })
    },

    async forSession(sessionId) {
      const keys = new Set(todoKeysForSession(sessionId))
      if (keys.size === 0) return []
      return (await service.list({ includeCompleted: false })).filter(t => keys.has(todoKey(t)))
    },
  }
  return service

  async function addTodo(input: unknown): Promise<Todo> {
    const todo = cleanNewTodo(input)
    const settings = getTodosSettings()
    if (await usingReminders(settings)) {
      const listId = [todo.listId, settings.defaultList, settings.lists[0]].find(id => id && settings.lists.includes(id))
      if (!listId) throw new Error('Pick a Reminders list in Settings › Tasks first')
      return fromReminder(await reminders!.add({
        listId,
        title: todo.title,
        ...(todo.notes ? { notes: todo.notes } : {}),
        ...(todo.due ? { due: todo.due } : {}),
        ...(todo.priority !== undefined ? { priority: todo.priority } : {}),
      }))
    }
    return addLocalTodo(todo)
  }
}
