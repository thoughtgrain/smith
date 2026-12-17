/**
 * The stacks beside the Tasks map: Next up (the picked task, or Smith's pick when nothing is), the
 * deadlines coming up, the tasks being worked on in a chat, and This Evening.
 *
 * Next up also holds "Move to…": the six places on the map as plain buttons. It's the
 * single-click way to do what a drag does (WCAG 2.5.7), and where M on the map sends the keyboard.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue } from 'jotai'
import { toast } from 'sonner'
import { Glyph } from '@smith/ui'
import { todoKey, type Todo } from '@smith/shared/todos/types'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { projectsAtom } from '@/atoms/projects'
import { getSessionTitle } from '@/utils/session'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { cn } from '@/lib/utils'
import { useDueLabel } from './TodoParts'
import { useStartChat } from './todo-hooks'
import { partOf } from './todo-groups'
import { MAP_MATTERS, MAP_WHENS, cellKey, cellOf, deadlinesSoon, mattersOf, type MapCell } from './task-map'
import { todayKey, useTodos } from './useTodos'

const button = 'inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-label font-semibold outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1'
const tileTitle = 'text-label font-semibold text-foreground'

function useSaveFailed() {
  const { t } = useTranslation()
  return (err: unknown) => toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined })
}

/** The chats tied to a task that still exist, newest first */
function useChats(todo: Todo | null): { sessionId: string; title: string }[] {
  const metas = useAtomValue(sessionMetaMapAtom)
  return React.useMemo(() => {
    if (!todo?.chats) return []
    return [...todo.chats].reverse().flatMap(link => {
      const meta = metas.get(link.sessionId)
      return meta ? [{ sessionId: link.sessionId, title: getSessionTitle(meta) }] : []
    })
  }, [todo?.chats, metas])
}

export function NextUp({ todo, picked, panel, moveRef, onMoved }: {
  todo: Todo | null
  picked: boolean
  panel: string
  moveRef: React.RefObject<HTMLDivElement>
  onMoved: (todo: Todo, to: MapCell) => void
}) {
  const { t } = useTranslation()
  const { update } = useTodos()
  const { navigate } = useNavigation()
  const projects = useAtomValue(projectsAtom)
  const dueLabel = useDueLabel()
  const startChat = useStartChat()
  const saveFailed = useSaveFailed()
  const chats = useChats(todo)
  const today = todayKey()
  const headingId = React.useId()

  if (!todo) {
    return (
      <section aria-labelledby={headingId} className={cn('flex flex-col gap-2 rounded-2xl p-5', panel)}>
        <h2 id={headingId} className="text-label font-semibold text-accent">{t('todos.map.nextUp')}</h2>
        <p className="text-copy text-secondary">{t('todos.map.nothingNext')}</p>
      </section>
    )
  }

  const here = cellOf(todo, today)
  const why = mattersOf(todo, today).reason
  const overdue = !!todo.due && todo.due.date < today
  const project = todo.project ? projects.find(p => p.config.slug === todo.project)?.config.name ?? todo.project : null
  const when = [
    todo.due ? (overdue ? t('todos.overdueDue', { when: dueLabel(todo) }) : dueLabel(todo)) : null,
    todo.deadline ? t('todos.deadlineShort', { when: dueLabel({ due: { date: todo.deadline } }) }) : null,
    project,
  ].filter(Boolean).join(' · ')
  const steps = todo.checklist ?? []

  const save = (patch: Parameters<typeof update>[1]) => update(todo, patch).catch(saveFailed)

  return (
    <section aria-labelledby={headingId} className={cn('flex flex-col gap-3 rounded-2xl p-5', panel)}>
      <p className="text-label-sm font-semibold text-accent">{picked ? t('todos.map.nextUpPicked') : t('todos.map.nextUpSmith')}</p>
      <h2 id={headingId} className="text-[20px] font-semibold leading-snug text-foreground">{todo.title}</h2>
      {when && <p className={cn('text-label font-medium', overdue ? 'text-destructive' : 'text-secondary')}>{when}</p>}
      <p className="text-label-sm text-secondary">{t(`todos.map.why.${why}`)}</p>

      {steps.length > 0 && (
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-label-sm font-semibold text-secondary">{t('todos.map.steps', { done: steps.filter(s => s.done).length, count: steps.length })}</legend>
          {steps.map(step => (
            <label key={step.id} className="flex min-h-9 items-center gap-2.5 border-t border-separator text-copy">
              <input
                type="checkbox"
                checked={step.done}
                onChange={() => void save({ checklist: steps.map(s => (s.id === step.id ? { ...s, done: !s.done } : s)) })}
                className="size-[18px] shrink-0 cursor-pointer accent-[var(--accent)]"
              />
              <span className={cn(step.done && 'text-secondary line-through')}>{step.title}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="flex flex-wrap gap-2">
        {chats[0] ? (
          <button type="button" className={cn(button, 'bg-accent-solid text-on-accent')} onClick={() => navigate(routes.view.allSessions(chats[0]!.sessionId))}>
            <Glyph name="chat" aria-hidden className="size-4" />{t('todos.map.continueChat')}
          </button>
        ) : (
          <button type="button" className={cn(button, 'bg-accent-solid text-on-accent')} onClick={() => startChat(todo)}>
            <Glyph name="chat" aria-hidden className="size-4" />{t('todos.chat.start')}
          </button>
        )}
        <button type="button" className={cn(button, 'bg-fill-hover text-foreground')} onClick={() => void save({ completed: true })}>
          <Glyph name="check" aria-hidden className="size-4" />{t('todos.map.done')}
        </button>
        <button
          type="button"
          className={cn(button, 'text-foreground ring-1 ring-inset ring-[var(--border-control)]')}
          onClick={() => {
            const part = partOf(todo, today)
            navigate(routes.view.todos({ view: part === 'done' ? 'done' : part, key: todoKey(todo) }))
          }}
        >
          {t('todos.map.openDetails')}
        </button>
      </div>

      <div ref={moveRef} tabIndex={-1} role="group" aria-labelledby={`${headingId}-move`} className="flex flex-col gap-1.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <span id={`${headingId}-move`} className="text-label-sm font-semibold text-secondary">{t('todos.map.moveTo')}</span>
        <div className="grid grid-cols-3 gap-1">
          {MAP_MATTERS.flatMap(matters => MAP_WHENS.map(when => {
            const cell = { when, matters }
            const current = cellKey(cell) === cellKey(here)
            return (
              <button
                key={cellKey(cell)}
                type="button"
                aria-pressed={current}
                onClick={() => { if (!current) onMoved(todo, cell) }}
                className={cn(
                  'min-h-9 rounded-md px-1.5 py-1 text-center text-label-sm leading-tight outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  current ? 'bg-foreground font-semibold text-background' : 'text-foreground ring-1 ring-inset ring-[var(--border-control)] hover:bg-fill-hover',
                )}
              >
                {t(`todos.map.cell.${when}.${matters}`)}
              </button>
            )
          }))}
        </div>
      </div>
    </section>
  )
}

export function DeadlinesTile({ todos, panel, onPick }: { todos: Todo[]; panel: string; onPick: (todo: Todo) => void }) {
  const { t } = useTranslation()
  const soon = deadlinesSoon(todos, todayKey())
  const headingId = React.useId()
  if (soon.length === 0) return null
  return (
    <section aria-labelledby={headingId} className={cn('flex flex-col gap-2.5 rounded-2xl p-4', panel)}>
      <h2 id={headingId} className={tileTitle}>{t('todos.map.deadlines')}</h2>
      <ul className="grid grid-cols-2 gap-1.5">
        {soon.map(d => {
          const late = d.days < 0
          const first = d.days === 0
          return (
            <li key={todoKey(d.todo)}>
              <button
                type="button"
                onClick={() => onPick(d.todo)}
                className={cn(
                  'flex w-full flex-col gap-0.5 rounded-lg p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  late || first ? 'bg-destructive-tint text-destructive' : 'bg-fill-hover text-foreground',
                )}
              >
                <span className="text-label-sm font-semibold">
                  {late ? t('todos.map.daysLate', { count: -d.days }) : d.days === 0 ? t('todos.due.today') : d.days === 1 ? t('todos.due.tomorrow') : t('todos.map.inDays', { count: d.days })}
                </span>
                <span className="line-clamp-2 text-label-sm text-foreground">{d.todo.title}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function ChatsTile({ todos, panel }: { todos: Todo[]; panel: string }) {
  const { t } = useTranslation()
  const metas = useAtomValue(sessionMetaMapAtom)
  const { navigate } = useNavigation()
  const headingId = React.useId()
  const rows = todos
    .filter(x => !x.completed && x.chats?.length)
    .flatMap(x => {
      const link = [...x.chats!].reverse().find(l => metas.has(l.sessionId))
      return link ? [{ todo: x, sessionId: link.sessionId, title: getSessionTitle(metas.get(link.sessionId)!), at: link.at }] : []
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 3)
  if (rows.length === 0) return null
  return (
    <section aria-labelledby={headingId} className={cn('flex flex-col gap-1 rounded-2xl p-4', panel)}>
      <h2 id={headingId} className={cn(tileTitle, 'mb-1 flex items-center gap-1.5')}><Glyph name="chat" aria-hidden className="size-4" />{t('todos.map.inChat')}</h2>
      <ul className="flex flex-col">
        {rows.map(r => (
          <li key={todoKey(r.todo)} className="border-t border-separator">
            <a
              href={`#${r.sessionId}`}
              onClick={e => { e.preventDefault(); navigate(routes.view.allSessions(r.sessionId)) }}
              className="flex flex-col gap-0.5 rounded-md py-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
            >
              <span className="text-label font-semibold text-foreground">{r.todo.title}</span>
              <span className="text-label-sm text-secondary">{t('todos.chat.started', { name: r.title })}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function EveningTile({ todos }: { todos: Todo[] }) {
  const { t } = useTranslation()
  const { update } = useTodos()
  const saveFailed = useSaveFailed()
  const headingId = React.useId()
  const today = todayKey()
  const items = todos.filter(x => !x.completed && x.evening && partOf(x, today) === 'today')
  if (items.length === 0) return null
  return (
    // The evening tile is the one dark surface, on purpose: its own fixed colours, checked for AA
    // eslint-disable-next-line smith-styles/no-raw-palette-colors
    <section aria-labelledby={headingId} className="flex flex-col gap-1 rounded-2xl bg-[#16222e] p-4 text-white shadow-elev-1">
      <h2 id={headingId} className="mb-1 flex items-center gap-1.5 text-label font-semibold"><Glyph name="moon" aria-hidden className="size-4" />{t('todos.when.evening')}</h2>
      {items.map(item => (
        <label key={todoKey(item)} className="flex min-h-9 items-center gap-2.5 text-copy">
          <input type="checkbox" checked={false} onChange={() => void update(item, { completed: true }).catch(saveFailed)} className="size-[18px] shrink-0 cursor-pointer accent-[#7fd1a8]" />
          {item.title}
        </label>
      ))}
    </section>
  )
}
