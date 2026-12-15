/**
 * add_todo / list_todos for chats (session-tools-core handlers/todos.ts), on the same operations as
 * the Tasks view (todos/service.ts), so a task a chat adds lands where the view shows it: the
 * default Reminders list, or Smith's own list.
 */

import type { TodoToolCallbacks, TodoToolItem } from '@smith/session-tools-core'
import { sortTodos, type Todo, type TodoPriority } from '@smith/shared/todos/types'
import type { RemindersBridge } from '../runtime/platform'
import { createTodosService } from './service'

const PRIORITY_IN: Record<TodoToolItem['priority'], TodoPriority> = { none: 0, high: 1, medium: 5, low: 9 }
const PRIORITY_OUT: Record<TodoPriority, TodoToolItem['priority']> = { 0: 'none', 1: 'high', 5: 'medium', 9: 'low' }
const LIST_MAX = 100

function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** `sessionId`: the chat these tools run in; a task it adds remembers it (todos/links.ts). */
export function buildTodoToolCallbacks(reminders: RemindersBridge | undefined, sessionId?: string): TodoToolCallbacks {
  const todos = createTodosService(reminders)

  const toItem = (t: Todo, listName: (id: string) => string | undefined): TodoToolItem => ({
    id: t.id,
    title: t.title,
    ...(t.due ? { dueDate: t.due.date, ...(t.due.time ? { dueTime: t.due.time } : {}) } : {}),
    priority: PRIORITY_OUT[t.priority],
    done: t.completed,
    ...(listName(t.listId) ? { list: listName(t.listId) } : {}),
  })

  return {
    async add(input) {
      const added = await todos.add({
        title: input.title,
        ...(input.dueDate ? { due: { date: input.dueDate, ...(input.dueTime ? { time: input.dueTime } : {}) } } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.priority ? { priority: PRIORITY_IN[input.priority] } : {}),
      }, sessionId ? { fromSession: sessionId } : undefined)
      const state = await todos.state()
      const list = state.lists.find(l => l.id === added.listId)
      const where = added.source === 'reminders' ? `the "${list?.title ?? 'Reminders'}" list in Reminders` : 'Tasks in Smith'
      return { ...toItem(added, id => state.lists.find(l => l.id === id)?.title), where }
    },

    async list({ includeDone }) {
      const [items, state] = await Promise.all([todos.list({ includeCompleted: includeDone }), todos.state()])
      const name = (id: string) => state.lists.find(l => l.id === id)?.title
      return sortTodos(items, localDay()).slice(0, LIST_MAX).map(t => toItem(t, name))
    },
  }
}
