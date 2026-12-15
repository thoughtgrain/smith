/**
 * Home's task pieces: a task row, its edit panel, and the quick add. The Tasks view itself is
 * TodosListPanel (the list) and TodoDetail (one task).
 *
 * The tick is a real checkbox (keyboard and screen readers get it for free) drawn as a ring that
 * fills with a check. A row's details sit in small chips: when it's due (overdue says so in words,
 * not only in colour), its priority and its list. Editing opens in place under the row.
 *
 * Tasks and chats lead to each other: a chat that added a task, or one started from it with
 * "Work on this", shows on the row as a link back to it (todos/links.ts keeps the ties).
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useAtomValue } from 'jotai'
import { Glyph } from '@smith/ui'
import { todoKey, type Todo, type TodoList, type TodoPriority } from '@smith/shared/todos/types'
import { cn } from '@/lib/utils'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { getSessionTitle } from '@/utils/session'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { todayKey, useTodos } from './useTodos'

const field = 'h-9 rounded-lg border border-control bg-background px-2.5 text-label text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus'
const smallButton = 'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-label font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50'
const chip = 'inline-flex h-6 items-center gap-1 rounded-full px-2 text-label-sm'

export function addDays(day: string, n: number): string {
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

export function useTimeLabel() {
  const { i18n } = useTranslation()
  return (date: string, time: string): string => {
    const [y, m, d] = date.split('-').map(Number)
    const [h, min] = time.split(':').map(Number)
    return new Intl.DateTimeFormat(i18n.resolvedLanguage, { hour: 'numeric', minute: '2-digit' }).format(new Date(y!, m! - 1, d!, h, min))
  }
}

/** A real checkbox drawn as a ring; the check appears when it's ticked. */
function Tick({ checked, onChange, labelledBy, priority }: { checked: boolean; onChange: () => void; labelledBy: string; priority: TodoPriority }) {
  return (
    <span className="relative mt-0.5 grid size-5 shrink-0 place-items-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-labelledby={labelledBy}
        className={cn(
          'peer size-5 cursor-pointer appearance-none rounded-full border-[1.5px] bg-background outline-none transition-colors duration-150',
          'focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
          'checked:border-accent-solid checked:bg-accent-solid',
          priority === 1 ? 'border-destructive' : 'border-control hover:border-foreground',
        )}
      />
      <Glyph name="check" aria-hidden className="pointer-events-none absolute size-3 text-on-accent opacity-0 transition-opacity duration-150 peer-checked:opacity-100" />
    </span>
  )
}

/**
 * `dateShown`: the section already says the day ('today' or 'day', for Today and a day under Coming
 * up), so the row's chip only gives the time, if there is one.
 */
/** The chats tied to a task that still exist, newest first, with their titles. */
function useLinkedChats(todo: Todo): { sessionId: string; kind: 'from' | 'started'; title: string }[] {
  const metas = useAtomValue(sessionMetaMapAtom)
  return React.useMemo(() => {
    const out: { sessionId: string; kind: 'from' | 'started'; title: string }[] = []
    for (const link of [...(todo.chats ?? [])].reverse()) {
      const meta = metas.get(link.sessionId)
      if (meta) out.push({ sessionId: link.sessionId, kind: link.kind, title: getSessionTitle(meta) })
      if (out.length === 2) break
    }
    return out
  }, [todo.chats, metas])
}

export function TodoRow({ todo, lists, compact = false, dateShown }: { todo: Todo; lists: TodoList[]; compact?: boolean; dateShown?: 'today' | 'day' }) {
  const { t } = useTranslation()
  const { update, remove } = useTodos()
  const dueLabel = useDueLabel()
  const timeLabel = useTimeLabel()
  const [editing, setEditing] = React.useState(false)
  const titleId = React.useId()
  const editorId = React.useId()
  const today = todayKey()
  const overdue = !todo.completed && !!todo.due && todo.due.date < today
  const dueToday = !todo.completed && todo.due?.date === today
  const list = lists.find(l => l.id === todo.listId)
  const timeOnly = !!dateShown && !!todo.due && !overdue
  const due = timeOnly ? (todo.due!.time ? timeLabel(todo.due!.date, todo.due!.time) : null) : dueLabel(todo)

  const toggle = async () => {
    try {
      await update(todo, { completed: !todo.completed })
    } catch (err) {
      toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined })
    }
  }

  const chats = useLinkedChats(todo)
  const { navigate } = useNavigation()
  const startChat = () => navigate(routes.action.newSession({
    input: todo.notes ? `${todo.title}\n\n${todo.notes}` : todo.title,
    name: todo.title,
    task: todoKey(todo),
  }))

  const showChips = !!due || todo.priority !== 0 || (!!list && lists.length > 1)

  return (
    <li className={cn(
      'group rounded-xl transition-colors',
      // Open for editing: no tint, so the fields' edges keep 3:1 against what's around them
      !editing && !compact && 'hover:bg-foreground/[0.03]',
    )}>
      <div className={cn('flex items-start gap-3 py-2.5', compact ? 'px-1' : 'px-3')}>
        <Tick checked={todo.completed} onChange={() => void toggle()} labelledBy={titleId} priority={todo.priority} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span id={titleId} className={cn('text-copy text-foreground transition-colors', todo.completed && 'text-secondary line-through decoration-[color-mix(in_oklab,var(--foreground)_35%,transparent)]')}>
            {todo.title}
          </span>
          {showChips && !todo.completed && (
            <span className="flex flex-wrap items-center gap-1.5">
              {due && (
                <span className={cn(chip, overdue ? 'bg-destructive-tint font-medium text-destructive' : dueToday ? 'bg-accent-tint text-foreground' : 'bg-foreground/[0.05] text-secondary')}>
                  <Glyph name={timeOnly ? 'clock' : 'calendar'} aria-hidden className="size-3" />
                  {overdue ? t('todos.overdueDue', { when: due }) : due}
                </span>
              )}
              {todo.priority !== 0 && (
                <span className={cn(chip, todo.priority === 1 ? 'bg-destructive-tint text-destructive' : 'bg-foreground/[0.05] text-secondary')}>
                  <Glyph name="flag" aria-hidden className="size-3" />
                  {t(`todos.priority.${todo.priority}`)}
                </span>
              )}
              {list && lists.length > 1 && (
                <span className={cn(chip, 'bg-foreground/[0.05] text-secondary')}>
                  <span aria-hidden className="size-2 rounded-full" style={{ background: list.color ?? 'var(--accent-solid)' }} />
                  {list.title}
                </span>
              )}
            </span>
          )}
          {todo.notes && !compact && !todo.completed && <span className="line-clamp-2 text-label text-secondary">{todo.notes}</span>}
          {chats.length > 0 && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {chats.map(c => (
                <a
                  key={c.sessionId}
                  href={`#${c.sessionId}`}
                  onClick={e => { e.preventDefault(); navigate(routes.view.allSessions(c.sessionId)) }}
                  className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-sm text-label text-secondary underline decoration-[color-mix(in_oklab,var(--foreground)_30%,transparent)] underline-offset-2 outline-none hover:text-foreground hover:decoration-current focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <Glyph name="chat" aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">{c.kind === 'from' ? t('todos.chat.from', { name: c.title }) : c.title === todo.title ? t('todos.chat.open') : t('todos.chat.started', { name: c.title })}</span>
                </a>
              ))}
            </span>
          )}
        </div>
        {!compact && !todo.completed && (
          <button
            type="button"
            className={cn(
              'grid size-8 shrink-0 place-items-center rounded-full text-secondary outline-none transition-opacity hover:bg-foreground/5 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus',
              editing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
            aria-label={t('todos.chat.startNamed', { title: todo.title })}
            title={t('todos.chat.start')}
            onClick={startChat}
          >
            <Glyph name="chat" className="size-4" />
          </button>
        )}
        {!compact && (
          <button
            type="button"
            className={cn(
              'grid size-8 shrink-0 place-items-center rounded-full text-secondary outline-none transition-opacity hover:bg-foreground/5 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus',
              editing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
            aria-expanded={editing}
            aria-controls={editorId}
            aria-label={t('todos.editNamed', { title: todo.title })}
            title={t('todos.edit')}
            onClick={() => setEditing(v => !v)}
          >
            <Glyph name="more" className="size-4" />
          </button>
        )}
      </div>
      {editing && (
        <div id={editorId}>
          <TodoEditor
            todo={todo}
            onDone={() => setEditing(false)}
            onStartChat={startChat}
            onDelete={async () => {
              try { await remove(todo) } catch (err) { toast.error(t('todos.deleteFailed'), { description: err instanceof Error ? err.message : undefined }) }
            }}
            onSave={async patch => {
              try { await update(todo, patch); setEditing(false) } catch (err) { toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined }) }
            }}
          />
        </div>
      )}
    </li>
  )
}

function TodoEditor({ todo, onSave, onDelete, onDone, onStartChat }: {
  todo: Todo
  onSave: (patch: { title: string; notes: string | null; due: { date: string; time?: string } | null; priority: TodoPriority }) => Promise<void>
  onDelete: () => Promise<void>
  onDone: () => void
  onStartChat: () => void
}) {
  const { t } = useTranslation()
  const [title, setTitle] = React.useState(todo.title)
  const [notes, setNotes] = React.useState(todo.notes ?? '')
  const [date, setDate] = React.useState(todo.due?.date ?? '')
  const [time, setTime] = React.useState(todo.due?.time ?? '')
  const [priority, setPriority] = React.useState<TodoPriority>(todo.priority)
  const ids = { title: React.useId(), notes: React.useId(), date: React.useId(), time: React.useId(), priority: React.useId() }

  return (
    <form
      className="mx-3 mb-3 ml-11 flex flex-col gap-3 border-t border-subtle pt-3"
      onSubmit={e => {
        e.preventDefault()
        void onSave({ title: title.trim() || todo.title, notes: notes.trim() || null, due: date ? { date, ...(time ? { time } : {}) } : null, priority })
      }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onDone() } }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.title} className="text-label font-medium text-foreground">{t('todos.field.title')}</label>
        <input id={ids.title} value={title} onChange={e => setTitle(e.target.value)} className={field} autoFocus />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.notes} className="text-label font-medium text-foreground">{t('todos.field.notes')}</label>
        <textarea id={ids.notes} value={notes} onChange={e => setNotes(e.target.value)} rows={2} className={cn(field, 'h-auto resize-none py-2')} />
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
        <button type="button" className={cn(smallButton, 'text-foreground hover:bg-foreground/5')} onClick={onStartChat}>
          <Glyph name="chat" aria-hidden className="size-3.5" />
          {t('todos.chat.start')}
        </button>
        <button type="button" className={cn(smallButton, 'ml-auto text-destructive hover:bg-destructive-tint')} onClick={() => void onDelete()}>
          <Glyph name="trash" aria-hidden className="size-3.5" />{t('todos.delete')}
        </button>
      </div>
    </form>
  )
}

type DuePreset = 'none' | 'today' | 'tomorrow' | 'pick'

/**
 * Quick add: one line to type into, with when-chips (no date, today, tomorrow, pick a day) and
 * the list when there's more than one. Enter adds it and keeps the field ready for the next.
 */
export function AddTodoForm({ lists, defaultList, compact = false, onAdded }: { lists: TodoList[]; defaultList: string | null; compact?: boolean; onAdded?: () => void }) {
  const { t } = useTranslation()
  const { add } = useTodos()
  const [title, setTitle] = React.useState('')
  const [preset, setPreset] = React.useState<DuePreset>('none')
  const [date, setDate] = React.useState('')
  const [listId, setListId] = React.useState<string>(defaultList ?? lists[0]?.id ?? '')
  const [busy, setBusy] = React.useState(false)
  const ids = { title: React.useId(), date: React.useId(), list: React.useId(), when: React.useId() }

  React.useEffect(() => {
    if (!lists.some(l => l.id === listId)) setListId(defaultList ?? lists[0]?.id ?? '')
  }, [lists, defaultList, listId])

  const dueDate = preset === 'today' ? todayKey() : preset === 'tomorrow' ? addDays(todayKey(), 1) : preset === 'pick' ? date : ''

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = title.trim()
    if (!clean) return
    setBusy(true)
    try {
      await add({ title: clean, ...(listId ? { listId } : {}), ...(dueDate ? { due: { date: dueDate } } : {}) })
      setTitle('')
      onAdded?.()
    } catch (err) {
      toast.error(t('todos.addFailed'), { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBusy(false)
    }
  }

  if (compact) {
    return (
      <form onSubmit={submit} className="flex flex-col gap-1">
        <label htmlFor={ids.title} className="text-label font-semibold text-foreground">{t('todos.newTask')}</label>
        <div className="flex items-center gap-2">
        <input id={ids.title} value={title} onChange={e => setTitle(e.target.value)} placeholder={t('todos.newTaskPlaceholder')} autoComplete="off" className={cn(field, 'flex-1 rounded-full px-3.5 placeholder:text-secondary')} />
        <button type="submit" disabled={busy || !title.trim()} className={cn(smallButton, 'h-9 bg-accent-solid text-on-accent')}>{t('todos.add')}</button>
        </div>
      </form>
    )
  }

  const presetChip = (value: DuePreset, label: string) => (
    <label className={cn(
      'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-label transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus',
      preset === value ? 'border-transparent bg-foreground text-background' : 'border-control text-foreground hover:bg-foreground/5',
    )}>
      <input type="radio" name={ids.when} value={value} checked={preset === value} onChange={() => setPreset(value)} className="sr-only" />
      {label}
    </label>
  )

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-2xl border border-subtle bg-background p-3 shadow-elev-1 focus-within:border-[color-mix(in_oklab,var(--foreground)_30%,transparent)]">
      <label htmlFor={ids.title} className="px-1 text-label font-semibold text-foreground">{t('todos.newTask')}</label>
      <div className="flex items-center gap-2.5 px-1">
        <Glyph name="plus" aria-hidden className="size-4 text-secondary" />
        <input
          id={ids.title}
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder={t('todos.newTaskPlaceholder')}
          autoComplete="off"
          className="h-9 min-w-0 flex-1 rounded-t-md border-b border-control bg-transparent text-copy-lg text-foreground placeholder:text-secondary outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-1">
        <fieldset className="flex flex-wrap items-center gap-1.5">
          <legend className="sr-only">{t('todos.field.due')}</legend>
          {presetChip('none', t('todos.when.none'))}
          {presetChip('today', t('todos.due.today'))}
          {presetChip('tomorrow', t('todos.due.tomorrow'))}
          {presetChip('pick', t('todos.when.pick'))}
        </fieldset>
        {preset === 'pick' && (
          <>
            <label htmlFor={ids.date} className="sr-only">{t('todos.field.due')}</label>
            <input id={ids.date} type="date" value={date} onChange={e => setDate(e.target.value)} className={cn(field, 'h-8 rounded-full')} />
          </>
        )}
        {lists.length > 1 && (
          <>
            <label htmlFor={ids.list} className="sr-only">{t('todos.field.list')}</label>
            <select id={ids.list} value={listId} onChange={e => setListId(e.target.value)} className={cn(field, 'h-8 rounded-full')}>
              {lists.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
            </select>
          </>
        )}
        <button type="submit" disabled={busy || !title.trim() || (preset === 'pick' && !date)} className={cn(smallButton, 'ml-auto h-9 bg-accent-solid px-4 text-on-accent')}>
          {t('todos.add')}
        </button>
      </div>
    </form>
  )
}
