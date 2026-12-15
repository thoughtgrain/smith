/**
 * Home's Tasks panel: the next few open tasks (overdue and today first), a quick add, and a link
 * to the full list. Shares its store with the Tasks view (todos/useTodos.ts).
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { sortTodos } from '@smith/shared/todos/types'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { AddTodoForm, TodoRow } from '@/components/todos/TodoParts'
import { SetupNotice } from '@/components/todos/SetupNotice'
import { todayKey, useTodos } from '@/components/todos/useTodos'

const SHOWN = 5

export function TasksPanel({ className }: { className: string }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const { state, todos, loaded } = useTodos()
  const headingId = React.useId()
  const open = React.useMemo(() => sortTodos(todos.filter(x => !x.completed), todayKey()), [todos])
  if (!state) return null

  const lists = state.lists.filter(l => state.settings.source === 'smith' ? l.source === 'smith' : state.settings.lists.includes(l.id))
  const ready = state.settings.source === 'smith' || (state.access === 'granted' && state.settings.lists.length > 0)

  return (
    <section aria-labelledby={headingId} className={cn(className, 'flex flex-col gap-2 px-5 pb-4 pt-4')}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">
          {open.length ? t('home.tasks.title', { count: open.length }) : t('home.tasks.titleNone')}
        </h2>
        <a
          href={`#${routes.view.todos()}`}
          onClick={e => { e.preventDefault(); navigate(routes.view.todos()) }}
          className="rounded-sm text-label font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {t('home.tasks.all')}
        </a>
      </div>
      <SetupNotice state={state} compact />
      {ready && loaded && open.length > 0 && (
        <ul>{open.slice(0, SHOWN).map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} compact />)}</ul>
      )}
      {ready && <AddTodoForm lists={lists} defaultList={state.settings.defaultList} compact />}
    </section>
  )
}
