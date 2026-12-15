/**
 * Smith's own task list, for when Reminders isn't used: `<config dir>/todos/todos.json`. Node-only,
 * written atomically. Completed tasks are kept for 90 days.
 */

import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { resolveConfigDir } from '../config/paths.ts'
import { loadStoredConfig, saveConfig } from '../config/storage.ts'
import {
  SMITH_INBOX_ID,
  TODO_NOTES_MAX,
  TODO_TITLE_MAX,
  normalizeTodosSettings,
  type NewTodo,
  type Todo,
  type TodoList,
  type TodoPatch,
  type TodosSettings,
} from './types.ts'

const KEEP_DONE_MS = 90 * 24 * 60 * 60 * 1000

export const SMITH_INBOX: TodoList = { id: SMITH_INBOX_ID, title: 'Tasks', source: 'smith' }

function file(): string {
  return join(resolveConfigDir(), 'todos', 'todos.json')
}

function read(): Todo[] {
  try {
    if (!existsSync(file())) return []
    const raw = JSON.parse(readFileSync(file(), 'utf-8')) as { todos?: unknown }
    return Array.isArray(raw.todos) ? (raw.todos as Todo[]).filter(t => t && typeof t.id === 'string' && typeof t.title === 'string') : []
  } catch {
    return []
  }
}

function write(todos: Todo[]): void {
  mkdirSync(join(resolveConfigDir(), 'todos'), { recursive: true })
  const now = Date.now()
  const kept = todos.filter(t => !t.completed || !t.completedAt || now - t.completedAt < KEEP_DONE_MS)
  const tmp = `${file()}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ todos: kept }, null, 2), 'utf-8')
  renameSync(tmp, file())
}

export function listLocalTodos(opts: { includeCompleted: boolean }): Todo[] {
  return read().filter(t => opts.includeCompleted || !t.completed)
}

export function addLocalTodo(input: NewTodo): Todo {
  const now = Date.now()
  const todo: Todo = {
    id: randomUUID(),
    listId: SMITH_INBOX_ID,
    title: input.title.trim().slice(0, TODO_TITLE_MAX),
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, TODO_NOTES_MAX) } : {}),
    ...(input.due ? { due: input.due } : {}),
    completed: false,
    priority: input.priority ?? 0,
    createdAt: now,
    modifiedAt: now,
    source: 'smith',
  }
  write([...read(), todo])
  return todo
}

export function updateLocalTodo(id: string, patch: TodoPatch): Todo {
  const todos = read()
  const i = todos.findIndex(t => t.id === id)
  if (i < 0) throw new Error('That task is gone')
  const cur = todos[i]!
  const next: Todo = { ...cur, modifiedAt: Date.now() }
  if (patch.title !== undefined) next.title = patch.title.trim().slice(0, TODO_TITLE_MAX) || cur.title
  if (patch.notes !== undefined) {
    if (patch.notes?.trim()) next.notes = patch.notes.trim().slice(0, TODO_NOTES_MAX)
    else delete next.notes
  }
  if (patch.due !== undefined) {
    if (patch.due) next.due = patch.due
    else delete next.due
  }
  if (patch.priority !== undefined) next.priority = patch.priority
  if (patch.completed !== undefined) {
    next.completed = patch.completed
    if (patch.completed) next.completedAt = Date.now()
    else delete next.completedAt
  }
  todos[i] = next
  write(todos)
  return next
}

export function deleteLocalTodo(id: string): void {
  write(read().filter(t => t.id !== id))
}

export function getTodosSettings(): TodosSettings {
  try {
    return normalizeTodosSettings(loadStoredConfig()?.todos)
  } catch {
    return normalizeTodosSettings(null)
  }
}

export function setTodosSettings(patch: Partial<TodosSettings>): TodosSettings | null {
  const config = loadStoredConfig()
  if (!config) return null
  const next = normalizeTodosSettings({ ...normalizeTodosSettings(config.todos), ...patch })
  config.todos = next
  saveConfig(config)
  return next
}
