/**
 * The task list: the navigator column of Tasks, built like the session and automation lists
 * (EntityList groups, EntityRow rows) so Tasks reads as part of the same app.
 *
 * A row is the task's title with when it's due on the right and its priority, list and notes on
 * a quiet second line. The tick sits where other rows have their glyph: it's a real checkbox and a
 * sibling of the row button (never inside it), so ticking never opens the task and both keep their
 * own keyboard focus. Clicking the row opens the task on the right.
 *
 * The add field at the top dates a new task by the view: Today adds for today, Coming up for
 * tomorrow, the rest leave it undated. AppShell's + button focuses it (TODOS_FOCUS_ADD_EVENT).
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { CheckCircle2, Circle, MessageSquare, Trash2 } from 'lucide-react'
import { Glyph } from '@smith/ui'
import { todoKey, type Todo, type TodoList } from '@smith/shared/todos/types'
import { EntityList } from '@/components/ui/entity-list'
import { EntityRow } from '@/components/ui/entity-row'
import { Input } from '@/components/ui/input'
import { useMenuComponents } from '@/components/ui/menu-context'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import type { TodosView } from '../../../shared/types'
import { SetupNotice } from './SetupNotice'
import { addDays, useDueLabel, useTimeLabel } from './TodoParts'
import { dueForNewTask, groupTodos, type TodoListGroup } from './todo-groups'
import { todayKey, useTodos } from './useTodos'

/** AppShell's + button asks the list to focus its add field */
export const TODOS_FOCUS_ADD_EVENT = 'smith:todos-focus-add'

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

export function TodosListPanel({ view, selectedKey }: { view?: TodosView; selectedKey: string | null }) {
  const { t } = useTranslation()
  const { state, todos, loaded, error } = useTodos()
  const lists = useShownLists()
  const dueLabel = useDueLabel()
  const { navigate } = useNavigation()
  const [openDone, setOpenDone] = React.useState(false)
  const groups = React.useMemo(() => groupTodos(todos, view), [todos, view])
  const ready = !!state && (state.settings.source === 'smith' || (state.access === 'granted' && state.settings.lists.length > 0))

  const label = (g: TodoListGroup) => ('day' in g.label ? dueLabel({ due: { date: g.label.day } }) ?? g.label.day : t(g.label.key))

  const listGroups = groups.map(g => {
    const folded = !!g.collapsible && !openDone
    return { key: g.key, label: label(g), items: folded ? [] : g.items, collapsible: g.collapsible, collapsedCount: folded ? g.items.length : undefined }
  })
  const collapsed = React.useMemo(() => new Set(openDone ? [] : ['done']), [openDone])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {state && <div className="px-gutter pt-1 empty:hidden"><SetupNotice state={state} compact /></div>}
      {ready && state && <QuickAdd view={view} lists={lists} defaultList={state.settings.defaultList} />}
      {error && <p role="alert" className="mx-gutter mb-2 rounded-md bg-destructive-tint px-3 py-2 text-label-sm text-destructive">{error}</p>}
      <EntityList<Todo>
        groups={listGroups}
        getKey={todoKey}
        collapsedGroups={collapsed}
        onToggleCollapse={key => { if (key === 'done') setOpenDone(v => !v) }}
        onCollapseAll={() => setOpenDone(false)}
        onExpandAll={() => setOpenDone(true)}
        containerProps={{ 'data-list-role': 'todos', 'aria-label': t('todos.title') }}
        renderItem={(todo, _i, isFirst) => (
          <TodoListRow
            todo={todo}
            lists={lists}
            isFirst={isFirst}
            isSelected={todoKey(todo) === selectedKey}
            timeOnly={groups.some(g => g.key !== 'overdue' && g.key !== 'someday' && g.key !== 'done' && g.items.includes(todo))}
            onOpen={() => navigate(routes.view.todos({ view, key: todoKey(todo) }))}
          />
        )}
        emptyState={loaded && ready && !error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 px-gutter text-center">
            <p className="text-label text-secondary">{t(view ? `todos.emptyView.${view}` : 'todos.emptyTitle')}</p>
            {view !== 'done' && <p className="text-label-sm text-tertiary">{t('todos.empty')}</p>}
          </div>
        ) : undefined}
      />
    </div>
  )
}

function QuickAdd({ view, lists, defaultList }: { view?: TodosView; lists: TodoList[]; defaultList: string | null }) {
  const { t } = useTranslation()
  const { add } = useTodos()
  const [title, setTitle] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const input = React.useRef<HTMLInputElement>(null)
  const ids = { field: React.useId(), hint: React.useId() }
  const due = dueForNewTask(view)
  const listId = defaultList && lists.some(l => l.id === defaultList) ? defaultList : lists[0]?.id

  React.useEffect(() => {
    const focus = () => input.current?.focus()
    window.addEventListener(TODOS_FOCUS_ADD_EVENT, focus)
    return () => window.removeEventListener(TODOS_FOCUS_ADD_EVENT, focus)
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = title.trim()
    if (!clean || busy) return
    setBusy(true)
    try {
      await add({ title: clean, ...(listId ? { listId } : {}), ...(due ? { due: { date: due } } : {}) })
      setTitle('')
    } catch (err) {
      toast.error(t('todos.addFailed'), { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBusy(false)
    }
  }

  const hint = due === todayKey() ? t('todos.addHint.today') : due === addDays(todayKey(), 1) ? t('todos.addHint.tomorrow') : t('todos.addHint.none')

  return (
    <form onSubmit={submit} className="flex flex-col gap-1 px-gutter pb-2 pt-1">
      <label htmlFor={ids.field} className="text-label-sm font-medium text-secondary">{t('todos.newTask')}</label>
      <Input
        ref={input}
        id={ids.field}
        value={title}
        onChange={e => setTitle(e.target.value)}
        placeholder={t('todos.newTaskPlaceholder')}
        aria-describedby={ids.hint}
        autoComplete="off"
        enterKeyHint="done"
      />
      <p id={ids.hint} className="text-label-sm text-tertiary">{hint}</p>
    </form>
  )
}

/** The tick, drawn over the row's glyph column: a 24px target around a 16px ring */
function Tick({ todo, label }: { todo: Todo; label: string }) {
  const { t } = useTranslation()
  const { update } = useTodos()
  return (
    <span className="absolute top-[6px] z-10 grid size-6 place-items-center" style={{ left: 'calc(var(--gutter) - 4px)' }}>
      <input
        type="checkbox"
        checked={todo.completed}
        aria-label={label}
        onChange={async () => {
          try { await update(todo, { completed: !todo.completed }) }
          catch (err) { toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined }) }
        }}
        className={cn(
          'peer size-4 cursor-pointer appearance-none rounded-full border-[1.5px] bg-background outline-none transition-colors duration-150',
          'focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1',
          'checked:border-accent-solid checked:bg-accent-solid',
          todo.priority === 1 && !todo.completed ? 'border-destructive' : 'border-control hover:border-foreground',
        )}
      />
      <Glyph name="check" aria-hidden className="pointer-events-none absolute size-2.5 text-on-accent opacity-0 peer-checked:opacity-100" />
    </span>
  )
}

function TodoListRow({ todo, lists, isFirst, isSelected, timeOnly, onOpen }: {
  todo: Todo
  lists: TodoList[]
  isFirst: boolean
  isSelected: boolean
  /** The group already names the day, so the row shows only the time */
  timeOnly: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const dueLabel = useDueLabel()
  const timeLabel = useTimeLabel()
  const startChat = useStartChat()
  const { update, remove } = useTodos()
  const overdue = !todo.completed && !!todo.due && todo.due.date < todayKey()
  const list = lists.find(l => l.id === todo.listId)
  const due = todo.completed || !todo.due ? null : timeOnly ? (todo.due.time ? timeLabel(todo.due.date, todo.due.time) : null) : dueLabel(todo)

  const subtitle = [
    todo.priority !== 0 && !todo.completed ? t(`todos.priority.${todo.priority}`) : null,
    list && lists.length > 1 ? list.title : null,
    todo.notes ? todo.notes.split('\n')[0] : null,
  ].filter(Boolean).join(' · ')

  return (
    <EntityRow
      className="todo-item"
      showSeparator={!isFirst}
      isSelected={isSelected}
      onClick={onOpen}
      icon={<span aria-hidden />}
      overlay={<Tick todo={todo} label={t(todo.completed ? 'todos.markOpenNamed' : 'todos.markDoneNamed', { title: todo.title })} />}
      title={todo.title}
      titleClassName={todo.completed ? 'text-tertiary line-through decoration-[color-mix(in_oklab,var(--foreground)_35%,transparent)]' : undefined}
      titleTrailing={due ? <span className={cn(overdue && 'font-medium text-destructive')}>{due}</span> : todo.chats?.length ? <MessageSquare className="size-3.5" aria-label={t('todos.hasChat')} /> : undefined}
      subtitle={subtitle || undefined}
      moreButtonLabel={t('todos.actionsFor', { title: todo.title })}
      buttonProps={{ 'aria-current': isSelected ? 'true' : undefined }}
      menuContent={
        <TodoMenu
          todo={todo}
          onStartChat={() => startChat(todo)}
          onToggle={() => void update(todo, { completed: !todo.completed }).catch(err => toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined }))}
          onDelete={() => void remove(todo).catch(err => toast.error(t('todos.deleteFailed'), { description: err instanceof Error ? err.message : undefined }))}
        />
      }
    />
  )
}

function TodoMenu({ todo, onStartChat, onToggle, onDelete }: { todo: Todo; onStartChat: () => void; onToggle: () => void; onDelete: () => void }) {
  const { MenuItem, Separator } = useMenuComponents()
  const { t } = useTranslation()
  return (
    <>
      {!todo.completed && (
        <MenuItem onClick={onStartChat}>
          <MessageSquare className="h-3.5 w-3.5" />
          <span className="flex-1">{t('todos.chat.start')}</span>
        </MenuItem>
      )}
      <MenuItem onClick={onToggle}>
        {todo.completed ? <Circle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
        <span className="flex-1">{t(todo.completed ? 'todos.markOpen' : 'todos.markDone')}</span>
      </MenuItem>
      <Separator />
      <MenuItem onClick={onDelete} variant="destructive">
        <Trash2 className="h-3.5 w-3.5" />
        <span className="flex-1">{t('todos.delete')}</span>
      </MenuItem>
    </>
  )
}
