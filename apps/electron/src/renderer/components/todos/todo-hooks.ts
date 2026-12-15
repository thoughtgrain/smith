/** Small hooks the Tasks view and its detail panel share. */

import * as React from 'react'
import { todoKey, type Todo, type TodoList } from '@smith/shared/todos/types'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { useTodos } from './useTodos'

/** The lists a task can be in: the picked Reminders lists, or Smith's own */
export function useShownLists(): TodoList[] {
  const { state } = useTodos()
  return React.useMemo(
    () => state?.lists.filter(l => (state.settings.source === 'smith' ? l.source === 'smith' : state.settings.lists.includes(l.id))) ?? [],
    [state],
  )
}

/** Opens a new chat about a task, tied to it (todos/links.ts) */
export function useStartChat() {
  const { navigate } = useNavigation()
  return React.useCallback((todo: Todo) => navigate(routes.action.newSession({
    input: todo.notes ? `${todo.title}\n\n${todo.notes}` : todo.title,
    name: todo.title,
    task: todoKey(todo),
  })), [navigate])
}
