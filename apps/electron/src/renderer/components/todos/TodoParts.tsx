/**
 * The pieces Tasks and Home share: a task row (tick, title, due date, list, and an edit panel) and
 * the add form. Plain form controls throughout, so every part works from the keyboard and reads
 * well to a screen reader; overdue is said in words, not only in colour.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { Todo, TodoList, TodoPriority } from '@smith/shared/todos/types'
import { cn } from '@/lib/utils'
import { todayKey, useTodos } from './useTodos'

const field = 'h-9 rounded-md border border-subtle bg-background px-2.5 text-label text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus'
const smallButton = 'inline-flex h-8 items-center rounded-md px-2.5 text-label font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60'

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return todayKey(new Date(y!, m! - 1, d! + n))
}

export function useDueLabel() {
  const { t, i18n } = useTranslation()
  return (todo: Pick<Todo, 'due'>): string | null => {
    if (!todo.due) return null
    const today = todayKey()
    const [y, m, d] = todo.due.date.split('-').map(Number)
    const date = new Date(y!, m! - 1, d!)
    let day: string
    if (todo.due.date === today) day = t('todos.due.today')
    else if (todo.due.date === addDays(today, 1)) day = t('todos.due.tomorrow')
    else if (todo.due.date === addDays(today, -1)) day = t('todos.due.yesterday')
    else {
      const sameYear = y === new Date().getFullYear()
      day = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(date)
    }
    if (!todo.due.time) return day
    const [h, min] = todo.due.time.split(':').map(Number)
    const time = new Intl.DateTimeFormat(i18n.resolvedLanguage, { hour: 'numeric', minute: '2-digit' }).format(new Date(y!, m! - 1, d!, h, min))
    return `${day}, ${time}`
  }
}

export function TodoRow({ todo, lists, compact = false }: { todo: Todo; lists: TodoList[]; compact?: boolean }) {
  const { t } = useTranslation()
  const { update, remove } = useTodos()
  const dueLabel = useDueLabel()
  const [editing, setEditing] = React.useState(false)
  const titleId = React.useId()
  const overdue = !todo.completed && !!todo.due && todo.due.date < todayKey()
  const list = lists.find(l => l.id === todo.listId)
  const due = dueLabel(todo)

  const toggle = async () => {
    try {
      await update(todo, { completed: !todo.completed })
    } catch (err) {
      toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined })
    }
  }

  return (
    <li className="border-t border-subtle first:border-t-0">
      <div className={cn('flex items-start gap-3 py-2', compact ? 'px-1' : 'px-2')}>
        <input
          type="checkbox"
          checked={todo.completed}
          onChange={() => void toggle()}
          aria-labelledby={titleId}
          className="mt-0.5 size-5 shrink-0 cursor-pointer rounded-full accent-[var(--accent-solid)]"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span id={titleId} className={cn('text-copy text-foreground', todo.completed && 'text-secondary line-through')}>{todo.title}</span>
          {(due || (list && lists.length > 1) || todo.priority !== 0) && (
            <span className="flex flex-wrap items-center gap-x-2 text-label text-secondary">
              {due && (
                <span className={cn(overdue && 'font-medium text-destructive')}>
                  {overdue ? t('todos.overdueDue', { when: due }) : due}
                </span>
              )}
              {todo.priority !== 0 && <span>{t(`todos.priority.${todo.priority}`)}</span>}
              {list && lists.length > 1 && (
                <span className="inline-flex items-center gap-1">
                  {list.color && <span aria-hidden className="size-2 rounded-full" style={{ background: list.color }} />}
                  {list.title}
                </span>
              )}
            </span>
          )}
        </div>
        {!compact && (
          <button
            type="button"
            className={cn(smallButton, 'text-secondary hover:bg-foreground/5 hover:text-foreground')}
            aria-expanded={editing}
            aria-label={t('todos.editNamed', { title: todo.title })}
            onClick={() => setEditing(v => !v)}
          >
            {t('todos.edit')}
          </button>
        )}
      </div>
      {editing && <TodoEditor todo={todo} onDone={() => setEditing(false)} onDelete={async () => {
        try { await remove(todo) } catch (err) { toast.error(t('todos.deleteFailed'), { description: err instanceof Error ? err.message : undefined }) }
      }} onSave={async patch => {
        try { await update(todo, patch); setEditing(false) } catch (err) { toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined }) }
      }} />}
    </li>
  )
}

function TodoEditor({ todo, onSave, onDelete, onDone }: {
  todo: Todo
  onSave: (patch: { title: string; due: { date: string; time?: string } | null; priority: TodoPriority }) => Promise<void>
  onDelete: () => Promise<void>
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [title, setTitle] = React.useState(todo.title)
  const [date, setDate] = React.useState(todo.due?.date ?? '')
  const [time, setTime] = React.useState(todo.due?.time ?? '')
  const [priority, setPriority] = React.useState<TodoPriority>(todo.priority)
  const ids = { title: React.useId(), date: React.useId(), time: React.useId(), priority: React.useId() }

  return (
    <form
      className="mb-2 ml-10 mr-2 flex flex-col gap-3 rounded-lg bg-foreground/[0.03] p-3"
      onSubmit={e => {
        e.preventDefault()
        void onSave({ title: title.trim() || todo.title, due: date ? { date, ...(time ? { time } : {}) } : null, priority })
      }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onDone() } }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.title} className="text-label font-medium text-foreground">{t('todos.field.title')}</label>
        <input id={ids.title} value={title} onChange={e => setTitle(e.target.value)} className={field} autoFocus />
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.date} className="text-label font-medium text-foreground">{t('todos.field.due')}</label>
          <input id={ids.date} type="date" value={date} onChange={e => setDate(e.target.value)} className={field} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.time} className="text-label font-medium text-foreground">{t('todos.field.time')}</label>
          <input id={ids.time} type="time" value={time} disabled={!date} onChange={e => setTime(e.target.value)} className={field} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.priority} className="text-label font-medium text-foreground">{t('todos.field.priority')}</label>
          <select id={ids.priority} value={priority} onChange={e => setPriority(Number(e.target.value) as TodoPriority)} className={field}>
            <option value={0}>{t('todos.priority.0')}</option>
            <option value={1}>{t('todos.priority.1')}</option>
            <option value={5}>{t('todos.priority.5')}</option>
            <option value={9}>{t('todos.priority.9')}</option>
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={cn(smallButton, 'bg-accent-solid text-on-accent')}>{t('todos.save')}</button>
        <button type="button" className={cn(smallButton, 'text-foreground hover:bg-foreground/5')} onClick={onDone}>{t('todos.cancel')}</button>
        <button type="button" className={cn(smallButton, 'ml-auto text-destructive hover:bg-foreground/5')} onClick={() => void onDelete()}>{t('todos.delete')}</button>
      </div>
    </form>
  )
}

export function AddTodoForm({ lists, defaultList, compact = false, onAdded }: { lists: TodoList[]; defaultList: string | null; compact?: boolean; onAdded?: () => void }) {
  const { t } = useTranslation()
  const { add } = useTodos()
  const [title, setTitle] = React.useState('')
  const [date, setDate] = React.useState('')
  const [listId, setListId] = React.useState<string>(defaultList ?? lists[0]?.id ?? '')
  const [busy, setBusy] = React.useState(false)
  const ids = { title: React.useId(), date: React.useId(), list: React.useId() }

  React.useEffect(() => {
    if (!lists.some(l => l.id === listId)) setListId(defaultList ?? lists[0]?.id ?? '')
  }, [lists, defaultList, listId])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = title.trim()
    if (!clean) return
    setBusy(true)
    try {
      await add({ title: clean, ...(listId ? { listId } : {}), ...(date ? { due: { date } } : {}) })
      setTitle('')
      setDate('')
      onAdded?.()
    } catch (err) {
      toast.error(t('todos.addFailed'), { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
        <label htmlFor={ids.title} className="text-label font-medium text-foreground">{t('todos.newTask')}</label>
        <input id={ids.title} value={title} onChange={e => setTitle(e.target.value)} placeholder={t('todos.newTaskPlaceholder')} autoComplete="off" className={cn(field, 'placeholder:text-secondary')} />
      </div>
      {!compact && (
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.date} className="text-label font-medium text-foreground">{t('todos.field.due')}</label>
          <input id={ids.date} type="date" value={date} onChange={e => setDate(e.target.value)} className={field} />
        </div>
      )}
      {!compact && lists.length > 1 && (
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.list} className="text-label font-medium text-foreground">{t('todos.field.list')}</label>
          <select id={ids.list} value={listId} onChange={e => setListId(e.target.value)} className={field}>
            {lists.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select>
        </div>
      )}
      <button type="submit" disabled={busy || !title.trim()} className={cn(smallButton, 'h-9 bg-accent-solid px-3.5 text-on-accent')}>{t('todos.add')}</button>
    </form>
  )
}
