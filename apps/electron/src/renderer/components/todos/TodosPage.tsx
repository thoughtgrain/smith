/**
 * Tasks: your own to-dos, from the Reminders lists picked in Settings › Tasks or Smith's own list.
 *
 * A calm single column: the date and how the day is going, the quick add, then the list. Today
 * sits on its own warm sheet so it reads first; overdue sits above it, upcoming tasks are grouped
 * by day, undated ones follow, and the last two weeks' done tasks are folded away at the end.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@smith/ui'
import { sortTodos, todoGroup, type Todo, type TodoGroup, type TodoList, type TodosState } from '@smith/shared/todos/types'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { AddTodoForm, TodoRow, useDueLabel } from './TodoParts'
import { todayKey, useTodos } from './useTodos'

/** The warm paper of Home's check-in, so Today reads as the same family */
const PAPER = 'color-mix(in oklab, var(--background) 92%, #e7c98f 8%)'

export function TodosPage() {
  const { t, i18n } = useTranslation()
  const { state, todos, loaded, error } = useTodos()
  const [showDone, setShowDone] = React.useState(false)
  const today = todayKey()
  const now = new Date()

  const groups = React.useMemo(() => {
    const by = new Map<TodoGroup, Todo[]>()
    for (const todo of sortTodos(todos, today)) {
      const g = todoGroup(todo, today)
      by.set(g, [...(by.get(g) ?? []), todo])
    }
    return by
  }, [todos, today])

  const lists = state?.lists.filter(l => state.settings.source === 'smith' ? l.source === 'smith' : state.settings.lists.includes(l.id)) ?? []
  const openCount = todos.filter(x => !x.completed).length
  const doneToday = todos.filter(x => x.completed && x.completedAt && todayKey(new Date(x.completedAt)) === today).length
  const todayOpen = (groups.get('today')?.length ?? 0) + (groups.get('overdue')?.length ?? 0)
  const ready = !!state && (state.settings.source === 'smith' || (state.access === 'granted' && state.settings.lists.length > 0))
  const done = groups.get('done') ?? []

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-6 pb-16 pt-14 sm:px-10">
        <header className="flex flex-col gap-3">
          <p className="text-label text-secondary">
            {new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'long', month: 'long', day: 'numeric' }).format(now)}
          </p>
          <h1 className="font-serif text-[clamp(2.25rem,4vw,3.25rem)] leading-none tracking-[-0.01em] text-foreground">{t('todos.title')}</h1>
          {loaded && (
            <DayProgress done={doneToday} left={todayOpen} />
          )}
          {state && <p className="text-label text-secondary">{sourceLine(state, t)}{loaded ? ` · ${t('todos.openCount', { count: openCount })}` : ''}</p>}
        </header>

        {state && <SetupNotice state={state} />}
        {ready && state && <AddTodoForm lists={lists} defaultList={state.settings.defaultList} />}
        {error && <p role="alert" className="rounded-lg bg-destructive-tint px-3 py-2 text-label text-destructive">{error}</p>}

        {loaded && ready && openCount === 0 && !error && (
          <div className="flex flex-col items-start gap-1 py-6">
            <p className="font-serif text-title text-foreground">{t('todos.emptyTitle')}</p>
            <p className="text-label text-secondary">{t('todos.empty')}</p>
          </div>
        )}

        {(groups.get('overdue')?.length ?? 0) > 0 && (
          <Section id="overdue" title={t('todos.group.overdue')} count={groups.get('overdue')!.length} tone="overdue">
            <ul className="flex flex-col">{groups.get('overdue')!.map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} />)}</ul>
          </Section>
        )}

        {(groups.get('today')?.length ?? 0) > 0 && (
          <section aria-labelledby="todos-today" className="rounded-2xl p-2 shadow-elev-1" style={{ background: PAPER }}>
            <h2 id="todos-today" className="flex items-baseline gap-2 px-3 pb-1 pt-2 font-serif text-title text-foreground">
              {t('todos.group.today')}
              <span className="font-sans text-label text-secondary">{groups.get('today')!.length}</span>
            </h2>
            <ul className="flex flex-col">{groups.get('today')!.map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} dateShown="today" />)}</ul>
          </section>
        )}

        {(groups.get('upcoming')?.length ?? 0) > 0 && (
          <Section id="upcoming" title={t('todos.group.upcoming')} count={groups.get('upcoming')!.length}>
            <UpcomingByDay todos={groups.get('upcoming')!} lists={lists} />
          </Section>
        )}

        {(groups.get('someday')?.length ?? 0) > 0 && (
          <Section id="someday" title={t('todos.group.someday')} count={groups.get('someday')!.length}>
            <ul className="flex flex-col">{groups.get('someday')!.map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} />)}</ul>
          </Section>
        )}

        {done.length > 0 && (
          <section aria-labelledby="todos-done" className="flex flex-col gap-1">
            <h2 id="todos-done">
              <button
                type="button"
                aria-expanded={showDone}
                aria-controls="todos-done-list"
                onClick={() => setShowDone(v => !v)}
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-label font-medium text-secondary outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
              >
                <Glyph name="chevron-right" className={cn('size-3.5 transition-transform', showDone && 'rotate-90')} />
                {t('todos.doneCount', { count: done.length })}
              </button>
            </h2>
            {showDone && <ul id="todos-done-list" className="flex flex-col">{done.map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} />)}</ul>}
          </section>
        )}
      </div>
    </div>
  )
}

/** "2 done today · 3 to go", with a thin bar; nothing when the day has nothing in it. */
function DayProgress({ done, left }: { done: number; left: number }) {
  const { t } = useTranslation()
  const total = done + left
  if (total === 0) return null
  const pct = Math.round((done / total) * 100)
  return (
    <div className="flex max-w-sm flex-col gap-1.5">
      <p className="text-label text-foreground">{t('todos.progress', { done, left })}</p>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label={t('todos.progressLabel')}
        className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]"
      >
        <div className="h-full rounded-full bg-accent-solid transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

function Section({ id, title, count, tone, children }: { id: string; title: string; count: number; tone?: 'overdue'; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`todos-${id}`} className="flex flex-col gap-1">
      <h2 id={`todos-${id}`} className="flex items-baseline gap-2 border-b border-subtle px-3 pb-2 font-serif text-title text-foreground">
        {tone === 'overdue' && <span aria-hidden className="size-2 translate-y-[-2px] rounded-full bg-destructive" />}
        <span className={cn(tone === 'overdue' && 'text-destructive')}>{title}</span>
        <span className="font-sans text-label text-secondary">{count}</span>
      </h2>
      {children}
    </section>
  )
}

/** Upcoming tasks under a small label per day ("Tomorrow", "Thu, Dec 17"). */
function UpcomingByDay({ todos, lists }: { todos: Todo[]; lists: TodoList[] }) {
  const dueLabel = useDueLabel()
  const days: { date: string; items: Todo[] }[] = []
  for (const todo of todos) {
    const date = todo.due!.date
    const last = days[days.length - 1]
    if (last?.date === date) last.items.push(todo)
    else days.push({ date, items: [todo] })
  }
  return (
    <div className="flex flex-col gap-2">
      {days.map(day => (
        <div key={day.date} className="flex flex-col">
          <p className="px-3 pt-2 text-label-sm font-semibold text-secondary">{dueLabel({ due: { date: day.date } })}</p>
          <ul className="flex flex-col">{day.items.map(todo => <TodoRow key={todo.id} todo={todo} lists={lists} dateShown="day" />)}</ul>
        </div>
      ))}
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

  const box = cn('flex flex-wrap items-center gap-3 rounded-xl bg-foreground/[0.04] text-label text-foreground', compact ? 'p-3' : 'p-4')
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
