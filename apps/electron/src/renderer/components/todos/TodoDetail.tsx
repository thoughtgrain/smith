/**
 * One task, open on the right of the task list. Built from the same Info_Page pieces as a
 * project or an automation: a header, a hero with the title and when it's due, then sections.
 *
 * Every field saves on its own (the title and notes when you leave them, the rest as you pick),
 * so there's no Save button to miss. Each field has a visible label tied to it. The chats tied to
 * the task (todos/links.ts) are listed with a way to start another.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue } from 'jotai'
import { toast } from 'sonner'
import { CheckCircle2, Circle, MessageSquare, Trash2 } from 'lucide-react'
import { todoKey, type Todo, type TodoPatch, type TodoPriority } from '@smith/shared/todos/types'
import { Info_Page, Info_Section } from '@/components/info'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { getSessionTitle } from '@/utils/session'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { cn } from '@/lib/utils'
import type { TodosView } from '../../../shared/types'
import { useDueLabel } from './TodoParts'
import { useShownLists, useStartChat } from './TodosListPanel'
import { todayKey, useTodos } from './useTodos'

export function TodoDetail({ todoKey: key, view }: { todoKey: string; view?: TodosView }) {
  const { t } = useTranslation()
  const { todos, loaded, error } = useTodos()
  const todo = todos.find(x => todoKey(x) === key)
  return (
    <Info_Page
      loading={!loaded}
      error={error ?? undefined}
      empty={loaded && !error && !todo ? t('todos.notFound') : undefined}
    >
      <Info_Page.Header />
      {todo && <TodoDetailBody key={key} todo={todo} view={view} />}
    </Info_Page>
  )
}

function TodoDetailBody({ todo, view }: { todo: Todo; view?: TodosView }) {
  const { t } = useTranslation()
  const { update, remove } = useTodos()
  const { navigate } = useNavigation()
  const startChat = useStartChat()
  const dueLabel = useDueLabel()
  const lists = useShownLists()
  const list = lists.find(l => l.id === todo.listId)
  const overdue = !todo.completed && !!todo.due && todo.due.date < todayKey()

  const save = React.useCallback(async (patch: TodoPatch) => {
    try { await update(todo, patch) }
    catch (err) { toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined }) }
  }, [todo, update, t])

  const due = dueLabel(todo)
  const meta = [
    todo.completed ? t('todos.state.done') : due ? (overdue ? t('todos.overdueDue', { when: due }) : t('todos.dueWhen', { when: due })) : t('todos.when.none'),
    list && lists.length > 1 ? list.title : null,
  ].filter(Boolean).join(' · ')

  return (
    <Info_Page.Content>
      <Info_Page.Hero
        avatar={
          <div className="grid size-full place-items-center bg-fill-hover">
            {todo.completed
              ? <CheckCircle2 className="size-5 text-accent" aria-hidden />
              : <Circle className={cn('size-5', todo.priority === 1 ? 'text-destructive' : 'text-secondary')} aria-hidden />}
          </div>
        }
        title={todo.title}
        meta={<span className={cn(overdue && 'font-medium text-destructive')}>{meta}</span>}
        actions={
          <>
            <Button variant="secondary" onClick={() => void save({ completed: !todo.completed })}>
              {todo.completed ? <Circle className="size-3.5" aria-hidden /> : <CheckCircle2 className="size-3.5" aria-hidden />}
              {t(todo.completed ? 'todos.markOpen' : 'todos.markDone')}
            </Button>
            {!todo.completed && (
              <Button onClick={() => startChat(todo)}>
                <MessageSquare className="size-3.5" aria-hidden />
                {t('todos.chat.start')}
              </Button>
            )}
          </>
        }
      />

      <Info_Section title={t('todos.details')}>
        <Fields todo={todo} save={save} />
      </Info_Section>

      <ChatsSection todo={todo} onStart={() => startChat(todo)} />

      <div className="flex justify-end">
        <Button
          variant="danger"
          onClick={async () => {
            try {
              await remove(todo)
              navigate(routes.view.todos({ view }))
            } catch (err) {
              toast.error(t('todos.deleteFailed'), { description: err instanceof Error ? err.message : undefined })
            }
          }}
        >
          <Trash2 className="size-3.5" aria-hidden />
          {t('todos.deleteTask')}
        </Button>
      </div>
    </Info_Page.Content>
  )
}

/** A labelled row, laid out like Info_Table's but with a real <label> for its field */
function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 text-label">
      {htmlFor
        ? <label htmlFor={htmlFor} className="w-[120px] shrink-0 text-secondary">{label}</label>
        : <span className="w-[120px] shrink-0 text-secondary">{label}</span>}
      <div className="min-w-[12rem] flex-1">{children}</div>
    </div>
  )
}

function Fields({ todo, save }: { todo: Todo; save: (patch: TodoPatch) => Promise<void> }) {
  const { t } = useTranslation()
  const [title, setTitle] = React.useState(todo.title)
  const [notes, setNotes] = React.useState(todo.notes ?? '')
  const ids = { title: React.useId(), notes: React.useId(), date: React.useId(), time: React.useId(), priority: React.useId() }

  // Another window or Reminders changed it: follow, unless the field is being typed in
  const titleFocused = React.useRef(false)
  const notesFocused = React.useRef(false)
  React.useEffect(() => { if (!titleFocused.current) setTitle(todo.title) }, [todo.title])
  React.useEffect(() => { if (!notesFocused.current) setNotes(todo.notes ?? '') }, [todo.notes])

  const commitTitle = () => {
    titleFocused.current = false
    const clean = title.trim()
    if (!clean) { setTitle(todo.title); return }
    if (clean !== todo.title) void save({ title: clean })
  }
  const commitNotes = () => {
    notesFocused.current = false
    const clean = notes.trim()
    if (clean !== (todo.notes ?? '')) void save({ notes: clean || null })
  }

  return (
    <div className="divide-y divide-separator">
      <Row label={t('todos.field.title')} htmlFor={ids.title}>
        <Input
          id={ids.title}
          value={title}
          onFocus={() => { titleFocused.current = true }}
          onChange={e => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTitle(todo.title); e.currentTarget.blur() } }}
        />
      </Row>
      <Row label={t('todos.field.notes')} htmlFor={ids.notes}>
        <Textarea
          id={ids.notes}
          value={notes}
          rows={3}
          placeholder={t('todos.notesPlaceholder')}
          onFocus={() => { notesFocused.current = true }}
          onChange={e => setNotes(e.target.value)}
          onBlur={commitNotes}
        />
      </Row>
      <Row label={t('todos.field.due')} htmlFor={ids.date}>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={ids.date}
            type="date"
            className="w-auto"
            value={todo.due?.date ?? ''}
            onChange={e => void save({ due: e.target.value ? { date: e.target.value, ...(todo.due?.time ? { time: todo.due.time } : {}) } : null })}
          />
          <label htmlFor={ids.time} className="text-secondary">{t('todos.field.time')}</label>
          <Input
            id={ids.time}
            type="time"
            className="w-auto"
            disabled={!todo.due}
            value={todo.due?.time ?? ''}
            onChange={e => todo.due && void save({ due: { date: todo.due.date, ...(e.target.value ? { time: e.target.value } : {}) } })}
          />
          {todo.due && (
            <Button variant="ghost" size="sm" onClick={() => void save({ due: null })}>{t('todos.clearDate')}</Button>
          )}
        </div>
      </Row>
      <Row label={t('todos.field.priority')} htmlFor={ids.priority}>
        <select
          id={ids.priority}
          value={todo.priority}
          onChange={e => void save({ priority: Number(e.target.value) as TodoPriority })}
          className="field-surface h-control-lg w-auto rounded-md px-2.5 text-label text-foreground"
        >
          <option value={0}>{t('todos.priority.0')}</option>
          <option value={1}>{t('todos.priority.1')}</option>
          <option value={5}>{t('todos.priority.5')}</option>
          <option value={9}>{t('todos.priority.9')}</option>
        </select>
      </Row>
    </div>
  )
}

function ChatsSection({ todo, onStart }: { todo: Todo; onStart: () => void }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const metas = useAtomValue(sessionMetaMapAtom)
  const chats = React.useMemo(
    () => [...(todo.chats ?? [])].reverse().flatMap(link => {
      const meta = metas.get(link.sessionId)
      return meta ? [{ ...link, title: getSessionTitle(meta) }] : []
    }),
    [todo.chats, metas],
  )

  return (
    <Info_Section
      title={t('todos.chats')}
      count={chats.length || undefined}
      actions={!todo.completed && chats.length > 0 ? (
        <Button size="md" variant="secondary" onClick={onStart}>
          <MessageSquare className="size-3.5" aria-hidden />
          {t('todos.chat.another')}
        </Button>
      ) : undefined}
    >
      {chats.length === 0 ? (
        <p className="px-3.5 py-4 text-label text-tertiary">{t('todos.noChats')}</p>
      ) : (
        <ul className="divide-y divide-separator">
          {chats.map(c => (
            <li key={c.sessionId}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left text-label text-foreground -outline-offset-2 transition-colors duration-micro ease-out-subtle hover:bg-fill-hover hover:duration-instant"
                onClick={() => navigate(routes.view.allSessions(c.sessionId))}
              >
                <MessageSquare className="size-4 shrink-0 text-secondary" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-label-sm text-tertiary">{t(c.kind === 'from' ? 'todos.chatKind.from' : 'todos.chatKind.started')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Info_Section>
  )
}
