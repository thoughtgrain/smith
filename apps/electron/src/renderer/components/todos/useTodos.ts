/**
 * Tasks in the window: one shared store (state, the open tasks and recently done ones), used by the
 * Tasks view and Home's panel so a tick in one shows in the other at once.
 *
 * Changes apply on screen first and roll back if the server refuses. While anything shows tasks,
 * the store reloads every minute and when the window gets focus, so a reminder ticked on the
 * iPhone shows up without a restart.
 */

import * as React from 'react'
import { todoKey, type NewTodo, type Todo, type TodoPatch, type TodosState } from '@smith/shared/todos/types'

const RELOAD_MS = 60_000

interface Snapshot {
  state: TodosState | null
  todos: Todo[]
  loaded: boolean
  error: string | null
}

let snapshot: Snapshot = { state: null, todos: [], loaded: false, error: null }
const listeners = new Set<() => void>()
let users = 0
let timer: number | undefined
let loading: Promise<void> | null = null

function set(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next }
  for (const l of listeners) l()
}

export function reloadTodos(): Promise<void> {
  if (loading) return loading
  loading = (async () => {
    try {
      const [state, todos] = await Promise.all([
        window.electronAPI.getTodosState(),
        window.electronAPI.listTodos({ includeCompleted: true }),
      ])
      set({ state, todos, loaded: true, error: null })
    } catch (err) {
      set({ loaded: true, error: err instanceof Error ? err.message : String(err) })
    } finally {
      loading = null
    }
  })()
  return loading
}

function onFocus() { void reloadTodos() }

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (users++ === 0) {
    void reloadTodos()
    timer = window.setInterval(() => { void reloadTodos() }, RELOAD_MS)
    window.addEventListener('focus', onFocus)
  }
  return () => {
    listeners.delete(listener)
    if (--users === 0) {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }
}

export function useTodos() {
  const snap = React.useSyncExternalStore(subscribe, () => snapshot, () => snapshot)

  const add = React.useCallback(async (input: NewTodo) => {
    const todo = await window.electronAPI.addTodo(input)
    set({ todos: [...snapshot.todos, todo] })
    return todo
  }, [])

  const update = React.useCallback(async (todo: Todo, patch: TodoPatch) => {
    const before = snapshot.todos
    const optimistic = applyPatch(todo, patch)
    const key = todoKey(todo)
    set({ todos: before.map(t => (todoKey(t) === key ? optimistic : t)) })
    try {
      const saved = await window.electronAPI.updateTodo({ id: todo.id, source: todo.source }, patch)
      set({ todos: snapshot.todos.map(t => (todoKey(t) === key ? saved : t)) })
      // A repeating task done just now has a next one on the server
      if (patch.completed === true && todo.repeat) void reloadTodos()
    } catch (err) {
      set({ todos: before })
      throw err
    }
  }, [])

  const remove = React.useCallback(async (todo: Todo) => {
    const before = snapshot.todos
    set({ todos: before.filter(t => todoKey(t) !== todoKey(todo)) })
    try {
      await window.electronAPI.deleteTodo({ id: todo.id, source: todo.source })
    } catch (err) {
      set({ todos: before })
      throw err
    }
  }, [])

  /** A hand-made order for these tasks (drag to reorder), first to last */
  const reorder = React.useCallback(async (ordered: Todo[]) => {
    const before = snapshot.todos
    const rank = new Map(ordered.map((t, i) => [todoKey(t), i]))
    set({ todos: before.map(t => (rank.has(todoKey(t)) ? { ...t, rank: rank.get(todoKey(t)) } : t)) })
    try {
      await window.electronAPI.reorderTodos(ordered.map(todoKey))
    } catch (err) {
      set({ todos: before })
      throw err
    }
  }, [])

  const setState = React.useCallback((state: TodosState) => {
    set({ state })
    void reloadTodos()
  }, [])

  return { ...snap, add, update, remove, reorder, setState, reload: reloadTodos }
}

/** A patch applied on screen before the server answers, with the same When/Someday rules it uses */
export function applyPatch(todo: Todo, patch: TodoPatch): Todo {
  const next: Record<string, unknown> = { ...todo }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    if (v === null || v === false && k !== 'completed') delete next[k]
    else next[k] = v
  }
  if (patch.completed === true) next.completedAt = Date.now()
  if (patch.due) delete next.someday
  if (patch.someday === true) { delete next.due; delete next.evening }
  if (patch.due === null) delete next.evening
  return next as unknown as Todo
}

/** The local day as yyyy-mm-dd, for grouping by due date. */
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
