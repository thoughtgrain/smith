/**
 * Tasks: your own to-dos, from the Reminders lists picked in Settings › Tasks or Smith's own list.
 * Grouped as overdue, today, upcoming and no date, with the last two weeks' done tasks folded away.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { TODO_GROUP_ORDER, sortTodos, todoGroup, type Todo, type TodoGroup, type TodosState } from '@smith/shared/todos/types'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { AddTodoForm, TodoRow } from './TodoParts'
import { todayKey, useTodos } from './useTodos'

export function TodosPage() {
  const { t } = useTranslation()
  const { state, todos, loaded, error } = useTodos()
  const [showDone, setShowDone] = React.useState(false)
  const today = todayKey()

  const groups = React.useMemo(() => {
    const by = new Map<TodoGroup, Todo[]>()
    for (const todo of sortTodos(todos, today)) {
      const g = todoGroup(todo, today)
      by.set(g, [...(by.get(g) ?? []), todo])
    }
    return by
  }, [todos, today])

  const lists = state?.lists.filter(l => state.settings.source === 'smith' ? l.source === 'smith' : state.settings.lists.includes(l.id)) ?? []
  const openCount = todos.filter(t => !t.completed).length

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pb-12 pt-12 sm:px-10">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-display text-foreground">{t('todos.title')}</h1>
            <p className="mt-1 text-label text-secondary">
              {loaded ? t('todos.openCount', { count: openCount }) : t('todos.loading')}
              {state ? ` · ${sourceLine(state, t)}` : ''}
            </p>
          </div>
        </header>

        {state && <SetupNotice state={state} />}

        {state && (state.settings.source === 'smith' || (state.access === 'granted' && state.settings.lists.length > 0)) && (
          <AddTodoForm lists={lists} defaultList={state.settings.defaultList} />
        )}

        {error && <p role="alert" className="text-label text-destructive">{error}</p>}

        {loaded && openCount === 0 && !error && (
          <p className="text-copy text-secondary">{t('todos.empty')}</p>
        )}

        {TODO_GROUP_ORDER.filter(g => g !== 'done').map(g => {
          const items = groups.get(g)
          if (!items?.length) return null
          return (
            <section key={g} aria-labelledby={`todos-${g}`}>
              <h2 id={`todos-${g}`} className={cn('mb-1 text-label-lg font-semibold', g === 'overdue' ? 'text-destructive' : 'text-foreground')}>
                {t(`todos.group.${g}`)} <span className="font-normal text-secondary">{items.length}</span>
              </h2>
              <ul>{items.map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} />)}</ul>
            </section>
          )
        })}

        {(groups.get('done')?.length ?? 0) > 0 && (
          <section aria-labelledby="todos-done">
            <h2 id="todos-done" className="mb-1">
              <button
                type="button"
                aria-expanded={showDone}
                onClick={() => setShowDone(v => !v)}
                className="rounded-sm text-label-lg font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                {t('todos.group.done')} <span className="font-normal text-secondary">{groups.get('done')!.length}</span>
              </button>
            </h2>
            {showDone && <ul>{groups.get('done')!.map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} />)}</ul>}
          </section>
        )}
      </div>
    </div>
  )
}

function sourceLine(state: TodosState, t: (k: string, o?: Record<string, unknown>) => string): string {
  if (state.settings.source === 'smith') return t('todos.source.smith')
  const names = state.lists.filter(l => state.settings.lists.includes(l.id)).map(l => l.title)
  return names.length ? t('todos.source.reminders', { lists: names.join(', ') }) : t('todos.source.remindersNone')
}

/** What's needed before Reminders tasks can show: access, then lists. */
export function SetupNotice({ state, compact = false }: { state: TodosState; compact?: boolean }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const { setState } = useTodos()
  const [asking, setAsking] = React.useState(false)
  if (state.settings.source !== 'reminders') return null

  const box = cn('flex flex-wrap items-center gap-3 rounded-lg bg-foreground/[0.04] text-label text-foreground', compact ? 'p-3' : 'p-4')
  const action = 'inline-flex h-9 items-center rounded-full bg-accent-solid px-3.5 text-label font-medium text-on-accent outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:opacity-60'
  const link = 'rounded-sm font-medium underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-focus'

  if (state.access === 'unsupported') {
    return <p className={box}>{t('todos.setup.unsupported')}</p>
  }
  if (state.access === 'notDetermined') {
    return (
      <div className={box}>
        <span className="flex-1">{t('todos.setup.ask')}</span>
        <button
          type="button"
          className={action}
          disabled={asking}
          onClick={async () => {
            setAsking(true)
            try { setState(await window.electronAPI.requestRemindersAccess()) }
            catch (err) { toast.error(t('todos.setup.askFailed'), { description: err instanceof Error ? err.message : undefined }) }
            finally { setAsking(false) }
          }}
        >
          {t('todos.setup.allow')}
        </button>
      </div>
    )
  }
  if (state.access !== 'granted') {
    return <p className={box}>{t('todos.setup.denied')}</p>
  }
  if (state.settings.lists.length === 0) {
    return (
      <p className={box}>
        <span>{t('todos.setup.pickLists')}</span>
        <a href={`#${routes.view.settings('todos')}`} onClick={e => { e.preventDefault(); navigate(routes.view.settings('todos')) }} className={link}>
          {t('todos.setup.openSettings')}
        </a>
      </p>
    )
  }
  return null
}
