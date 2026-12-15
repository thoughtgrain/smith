/**
 * Tasks' routes, in one place so the route parser, the route builders and the navigation-state
 * keys all agree. Tasks is a list and details view like Sessions:
 *
 *   todos                                  every open task, by when it's due
 *   todos/<view>                           one part: today | upcoming | anytime | someday | done (Logbook)
 *   todos/task/<key>                       a task open on the right
 *   todos/<view>/task/<key>                the same inside one part
 *
 * The key is the task's `todoKey` (`<source>:<id>`, todos/types.ts), URL-encoded as one segment:
 * Reminders ids carry characters of their own. Pure and dependency-free (types only).
 */

import type { TodosNavigationState, TodosView } from './types'

export const TODOS_VIEWS = ['today', 'upcoming', 'anytime', 'someday', 'done'] as const satisfies readonly TodosView[]

type State = Pick<TodosNavigationState, 'view' | 'details'>

function isView(v: string | undefined): v is TodosView {
  return !!v && (TODOS_VIEWS as readonly string[]).includes(v)
}

/** A task key as Tasks keeps it: `<smith|reminders>:<id>` */
export function isTodoRouteKey(key: string): boolean {
  return /^(smith|reminders):.{1,512}$/s.test(key)
}

export function buildTodosRoute(state: Partial<State> = {}): string {
  const base = state.view ? `todos/${state.view}` : 'todos'
  return state.details ? `${base}/task/${encodeURIComponent(state.details.key)}` : base
}

/** Parses the segments after `todos` (split on `/`, still encoded); null for anything malformed. */
export function parseTodosSegments(rest: string[]): State | null {
  let i = 0
  let view: TodosView | undefined
  if (isView(rest[0])) {
    view = rest[0]
    i = 1
  }
  if (rest.length === i) return { view, details: null }
  if (rest[i] !== 'task' || rest[i + 1] === undefined || rest.length !== i + 2) return null
  let key: string
  try {
    key = decodeURIComponent(rest[i + 1]!)
  } catch {
    return null
  }
  if (!isTodoRouteKey(key)) return null
  return { view, details: { type: 'todo', key } }
}

export function parseTodosRoute(route: string): State | null {
  const segments = route.split('?')[0]!.split('/').filter(Boolean)
  if (segments[0] !== 'todos') return null
  return parseTodosSegments(segments.slice(1))
}
