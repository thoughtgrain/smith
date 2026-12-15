import { RPC_CHANNELS } from '@smith/shared/protocol'
import type { Todo, TodoSource, TodosState } from '@smith/shared/todos/types'
import { createTodosService } from '../../todos/service'
import type { RpcServer } from '@smith/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

/** Tasks (todos/types.ts) over RPC; the operations live in todos/service.ts. */
export const HANDLED_CHANNELS = [
  RPC_CHANNELS.todos.STATE,
  RPC_CHANNELS.todos.SET_SETTINGS,
  RPC_CHANNELS.todos.REQUEST_ACCESS,
  RPC_CHANNELS.todos.LIST,
  RPC_CHANNELS.todos.ADD,
  RPC_CHANNELS.todos.UPDATE,
  RPC_CHANNELS.todos.DELETE,
  RPC_CHANNELS.todos.LINK,
  RPC_CHANNELS.todos.FOR_SESSION,
  RPC_CHANNELS.todos.REORDER,
] as const

function ref(value: unknown): { id: string; source: TodoSource } {
  const r = (value ?? {}) as { id?: unknown; source?: unknown }
  const id = typeof r.id === 'string' ? r.id : ''
  if (!id) throw new Error('Which task?')
  return { id, source: r.source === 'reminders' ? 'reminders' : 'smith' }
}

export function registerTodosHandlers(server: RpcServer, deps: HandlerDeps): void {
  const todos = createTodosService(deps.platform.reminders, deps.platform.logger)
  server.handle(RPC_CHANNELS.todos.STATE, async (): Promise<TodosState> => todos.state())
  server.handle(RPC_CHANNELS.todos.REQUEST_ACCESS, async (): Promise<TodosState> => todos.requestAccess())
  server.handle(RPC_CHANNELS.todos.SET_SETTINGS, async (_ctx, patch: unknown): Promise<TodosState> => todos.setSettings(patch))
  server.handle(RPC_CHANNELS.todos.LIST, async (_ctx, opts?: { includeCompleted?: boolean }): Promise<Todo[]> =>
    todos.list({ includeCompleted: opts?.includeCompleted === true }))
  server.handle(RPC_CHANNELS.todos.ADD, async (_ctx, input: unknown): Promise<Todo> => todos.add(input))
  server.handle(RPC_CHANNELS.todos.UPDATE, async (_ctx, r: unknown, patch: unknown): Promise<Todo> => todos.update(ref(r), patch))
  server.handle(RPC_CHANNELS.todos.DELETE, async (_ctx, r: unknown): Promise<void> => todos.remove(ref(r)))
  server.handle(RPC_CHANNELS.todos.LINK, async (_ctx, r: unknown, sessionId: unknown): Promise<void> =>
    todos.link(ref(r), typeof sessionId === 'string' ? sessionId : ''))
  server.handle(RPC_CHANNELS.todos.REORDER, async (_ctx, keys: unknown): Promise<void> => {
    if (!Array.isArray(keys)) return
    todos.reorder(keys.filter((k): k is string => typeof k === 'string' && /^(smith|reminders):.{1,512}$/s.test(k)).slice(0, 1000))
  })
  server.handle(RPC_CHANNELS.todos.FOR_SESSION, async (_ctx, sessionId: unknown): Promise<Todo[]> =>
    typeof sessionId === 'string' && sessionId ? todos.forSession(sessionId) : [])
}
