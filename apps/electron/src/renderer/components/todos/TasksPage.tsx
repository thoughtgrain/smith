/**
 * Tasks, laid out the way Things does it: one calm column per view (Today with This Evening,
 * Upcoming with the week ahead, Anytime and Someday by project, the Logbook), a quick add that
 * understands plain words, and tasks that open in place (TaskItem).
 *
 * The open task is part of the route (todos/<view>/task/<key>), so it survives a reload and can
 * be linked to. Drag a task to reorder it inside its section; Alt+↑/↓ on a task, or Move up/down
 * in its card, does the same from the keyboard (WCAG 2.5.7), and a status line says where it went.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue } from 'jotai'
import { toast } from 'sonner'
import { Glyph } from '@smith/ui'
import { todoKey, type Todo } from '@smith/shared/todos/types'
import { parseQuickAdd } from '@smith/shared/todos/quick-add'
import { projectsAtom } from '@/atoms/projects'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { cn } from '@/lib/utils'
import type { TodosView } from '../../../shared/types'
import { SetupNotice } from './SetupNotice'
import { TaskItem, useRepeatLabel } from './TaskItem'
import { useDueLabel } from './TodoParts'
import { useShownLists } from './todo-hooks'
import { defaultsForView, todoCounts, todoSections, weekStrip, type TodoSection } from './todo-groups'
import { todayKey, useTodos } from './useTodos'
import { MapListSwitch, TaskMap, useAllTasksMode } from './TaskMap'

const VIEW_ICON: Record<'all' | TodosView, { glyph: 'checklist' | 'today' | 'calendar' | 'layers' | 'archive' | 'check-circle'; tone: string }> = {
  all: { glyph: 'checklist', tone: 'text-accent' },
  today: { glyph: 'today', tone: 'text-info' },
  upcoming: { glyph: 'calendar', tone: 'text-destructive' },
  anytime: { glyph: 'layers', tone: 'text-success' },
  someday: { glyph: 'archive', tone: 'text-secondary' },
  done: { glyph: 'check-circle', tone: 'text-success' },
}

export function TasksPage({ view, openKey }: { view?: TodosView; openKey: string | null }) {
  const [mode, setMode] = useAllTasksMode()
  // All tasks opens on the map (TaskMap); the list is one switch away
  if (!view && mode === 'map') return <TaskMap openKey={openKey} mode={mode} onMode={setMode} />
  return <TasksList view={view} openKey={openKey} mode={mode} onMode={setMode} />
}

function TasksList({ view, openKey, mode, onMode }: { view?: TodosView; openKey: string | null; mode: 'map' | 'list'; onMode: (m: 'map' | 'list') => void }) {
  const { t } = useTranslation()
  const { state, todos, loaded, error, reorder } = useTodos()
  const { navigate } = useNavigation()
  const [tag, setTag] = React.useState<string | null>(null)
  const [addDate, setAddDate] = React.useState<string | null>(null)
  const [status, setStatus] = React.useState('')
  const rows = React.useRef(new Map<string, HTMLButtonElement>())
  const ready = !!state && (state.settings.source === 'smith' || (state.access === 'granted' && state.settings.lists.length > 0))

  const sections = React.useMemo(() => {
    const all = todoSections(todos, view)
    if (!tag) return all
    return all.map(s => ({ ...s, items: s.items.filter(x => x.tags?.includes(tag)) })).filter(s => s.kind === 'part' || s.items.length)
  }, [todos, view, tag])
  const tagsHere = React.useMemo(() => [...new Set(todoSections(todos, view).flatMap(s => s.items.flatMap(x => x.tags ?? [])))].sort(), [todos, view])
  React.useEffect(() => { if (tag && !tagsHere.includes(tag)) setTag(null) }, [tag, tagsHere])
  React.useEffect(() => { setAddDate(null) }, [view])

  const open = React.useCallback((key: string) => navigate(routes.view.todos({ view, key })), [navigate, view])
  const close = React.useCallback(() => {
    const key = openKey
    navigate(routes.view.todos({ view }))
    // Back to the task's row, so the keyboard picks up where it was
    if (key) requestAnimationFrame(() => rows.current.get(key)?.focus())
  }, [navigate, view, openKey])

  const move = async (section: TodoSection, todo: Todo, to: number) => {
    const items = section.items.filter(x => todoKey(x) !== todoKey(todo))
    const at = Math.max(0, Math.min(items.length, to))
    items.splice(at, 0, todo)
    try {
      await reorder(items)
      setStatus(t('todos.moved', { title: todo.title, n: at + 1, count: items.length }))
    } catch (err) {
      toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined })
    }
  }

  // The same number the sidebar shows (Logbook: what's listed)
  const counts = todoCounts(todos)
  const shownCount = tag ? sections.reduce((n, s) => n + s.items.length, 0) : view === 'done' ? sections.reduce((n, s) => n + s.items.length, 0) : counts[view ?? 'all']
  const empty = loaded && ready && !error && sections.every(s => s.kind === 'part' || s.items.length === 0)
  const icon = VIEW_ICON[view ?? 'all']

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-6 pb-24 pt-12 sm:px-12">
        <header className="flex items-center gap-3">
          <Glyph name={icon.glyph} aria-hidden className={cn('size-7', icon.tone)} />
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.01em] text-foreground">
            {view ? t(`todos.view.${view}`) : t('todos.view.all')}
          </h1>
          {/* The count, large and light, like Reminders */}
          <span className="ml-auto text-[28px] font-light tabular-nums text-tertiary" aria-label={t('todos.inView', { count: shownCount })}>{shownCount}</span>
          {!view && <MapListSwitch mode={mode} onChange={onMode} />}
        </header>

        {!view && loaded && <ViewTiles todos={todos} />}

        {state && <SetupNotice state={state} />}
        {error && <p role="alert" className="rounded-md bg-destructive-tint px-3 py-2 text-label text-destructive">{error}</p>}

        {view === 'upcoming' && <WeekStrip todos={todos} selected={addDate} onPick={setAddDate} />}

        {ready && view !== 'done' && <QuickAdd view={view} forDate={addDate} />}

        {tagsHere.length > 0 && (
          <div role="group" aria-label={t('todos.filterByTag')} className="flex flex-wrap items-center gap-1.5">
            <TagFilter label={t('todos.allTags')} pressed={!tag} onClick={() => setTag(null)} />
            {tagsHere.map(x => <TagFilter key={x} label={`#${x}`} pressed={tag === x} onClick={() => setTag(tag === x ? null : x)} />)}
          </div>
        )}

        {empty && (
          <div className="flex flex-col items-start gap-1 py-10">
            <p className="text-copy text-secondary">{t(view ? `todos.emptyView.${view}` : 'todos.emptyTitle')}</p>
            {view !== 'done' && <p className="text-label text-tertiary">{t('todos.emptyHint')}</p>}
          </div>
        )}

        <div className="flex flex-col gap-6">
          {sections.map(section => (
            <Section
              key={section.key}
              section={section}
              view={view}
              openKey={openKey}
              onOpen={open}
              onClose={close}
              onMove={move}
              rowRef={(key, el) => { if (el) rows.current.set(key, el); else rows.current.delete(key) }}
            />
          ))}
        </div>

        <p role="status" className="sr-only">{status}</p>
      </div>
    </div>
  )
}

/** The views as tiles with their counts, like Reminders' smart lists, on the page for every task */
function ViewTiles({ todos }: { todos: Todo[] }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const counts = todoCounts(todos)
  return (
    <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
      {(['today', 'upcoming', 'anytime', 'someday', 'done'] as const).map(view => {
        const icon = VIEW_ICON[view]
        return (
          <li key={view}>
            <button
              type="button"
              onClick={() => navigate(routes.view.todos({ view }))}
              className="flex w-full flex-col gap-2 rounded-xl bg-raised p-3 text-left shadow-elev-1 outline-none transition-shadow hover:shadow-elev-2 focus-visible:ring-2 focus-visible:ring-focus"
            >
              <span className="flex items-center justify-between">
                <span className="grid size-7 place-items-center rounded-full bg-fill-hover"><Glyph name={icon.glyph} aria-hidden className={cn('size-4', icon.tone)} /></span>
                <span className="text-title font-semibold tabular-nums text-foreground">{counts[view]}</span>
              </span>
              <span className="text-label font-medium text-secondary">{t(`todos.view.${view}`)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function TagFilter({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center rounded-full px-3 text-label-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1',
        pressed ? 'bg-foreground text-background' : 'text-secondary ring-1 ring-inset ring-[var(--border-control)] hover:text-foreground',
      )}
    >
      {label}
    </button>
  )
}

function SectionHeading({ section }: { section: TodoSection }) {
  const { t, i18n } = useTranslation()
  const projects = useAtomValue(projectsAtom)
  const dueLabel = useDueLabel()
  const today = todayKey()
  switch (section.kind) {
    case 'part': {
      const icon = VIEW_ICON[section.value as TodosView]
      return (
        <h2 className="flex items-center gap-2 pt-2 text-title font-semibold text-foreground">
          <Glyph name={icon.glyph} aria-hidden className={cn('size-5', icon.tone)} />
          {t(`todos.view.${section.value}`)}
        </h2>
      )
    }
    case 'evening':
      return (
        <h3 className="flex items-center gap-2 border-b border-separator pb-1.5 text-copy font-semibold text-foreground">
          <Glyph name="moon" aria-hidden className="size-4 text-accent" />{t('todos.when.evening')}
        </h3>
      )
    case 'day': {
      const [y, m, d] = section.value!.split('-').map(Number)
      const date = new Date(y!, m! - 1, d!)
      const near = dueLabel({ due: { date: section.value! } })
      const weekday = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'long' }).format(date)
      return (
        <h3 className="flex items-baseline gap-2.5 border-b border-separator pb-1.5" id={`day-${section.value}`} tabIndex={-1}>
          <span className="text-[26px] font-semibold leading-none tabular-nums text-foreground">{d}</span>
          <span className="text-copy font-medium text-secondary">{section.value === today ? near : near?.startsWith(weekday.slice(0, 3)) ? weekday : `${weekday}, ${near}`}</span>
        </h3>
      )
    }
    case 'doneDay':
      return <h3 className="border-b border-separator pb-1.5 text-copy font-semibold text-foreground">{section.value ? dueLabel({ due: { date: section.value } }) : t('todos.group.done')}</h3>
    case 'project': {
      const name = projects.find(p => p.config.slug === section.value)?.config.name ?? section.value
      return (
        <h3 className="flex items-center gap-2 border-b border-separator pb-1.5 text-copy font-semibold text-foreground">
          <Glyph name="folder" aria-hidden className="size-4 text-secondary" />{name}
        </h3>
      )
    }
    default:
      return null
  }
}

function Section({ section, view, openKey, onOpen, onClose, onMove, rowRef }: {
  section: TodoSection
  view?: TodosView
  openKey: string | null
  onOpen: (key: string) => void
  onClose: () => void
  onMove: (section: TodoSection, todo: Todo, to: number) => void
  rowRef: (key: string, el: HTMLButtonElement | null) => void
}) {
  const [dragKey, setDragKey] = React.useState<string | null>(null)
  const [drop, setDrop] = React.useState<{ key: string; after: boolean } | null>(null)
  const heading = <SectionHeading section={section} />
  if (section.kind === 'part') return heading
  const canReorder = view !== 'done' && section.kind !== 'doneDay'
  // The heading already says the day: Upcoming's days, and Today (overdue tasks still say when)
  const dayShown = section.kind === 'day' || ['today', 'evening', 'all:today', 'all:evening'].includes(section.key)

  return (
    <section className="flex flex-col gap-1">
      {heading}
      <ul className="flex flex-col">
        {section.items.map((todo, i) => {
          const key = todoKey(todo)
          return (
            <TaskItem
              key={key}
              todo={todo}
              open={openKey === key}
              onOpen={() => onOpen(key)}
              onClose={onClose}
              dayShown={dayShown}
              showProject={section.kind !== 'project'}
              rowRef={el => rowRef(key, el)}
              onMove={canReorder ? dir => onMove(section, todo, i + dir) : undefined}
              drag={canReorder ? {
                onDragStart: e => { setDragKey(key); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', todo.title) },
                onDragOver: e => {
                  if (!dragKey || dragKey === key) return
                  e.preventDefault()
                  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
                  const after = e.clientY > box.top + box.height / 2
                  if (drop?.key !== key || drop.after !== after) setDrop({ key, after })
                },
                onDrop: e => {
                  e.preventDefault()
                  const moving = section.items.find(x => todoKey(x) === dragKey)
                  if (moving && drop) {
                    const rest = section.items.filter(x => todoKey(x) !== dragKey)
                    const at = rest.findIndex(x => todoKey(x) === drop.key) + (drop.after ? 1 : 0)
                    onMove(section, moving, at)
                  }
                  setDragKey(null); setDrop(null)
                },
                onDragEnd: () => { setDragKey(null); setDrop(null) },
                dropBefore: drop?.key === key && !drop.after,
                dropAfter: drop?.key === key && drop.after,
              } : undefined}
            />
          )
        })}
      </ul>
    </section>
  )
}

/** The week ahead in Upcoming: each day with how many tasks it has; picking a day dates new tasks for it */
function WeekStrip({ todos, selected, onPick }: { todos: Todo[]; selected: string | null; onPick: (date: string | null) => void }) {
  const { t, i18n } = useTranslation()
  const days = weekStrip(todos)
  return (
    <div role="group" aria-label={t('todos.weekAhead')} className="grid grid-cols-7 gap-1.5">
      {days.map(day => {
        const [y, m, d] = day.date.split('-').map(Number)
        const date = new Date(y!, m! - 1, d!)
        const weekday = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'short' }).format(date)
        const full = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'long', month: 'long', day: 'numeric' }).format(date)
        const pressed = selected === day.date
        return (
          <button
            key={day.date}
            type="button"
            aria-pressed={pressed}
            aria-label={t('todos.weekDay', { day: full, count: day.count })}
            onClick={() => {
              onPick(pressed ? null : day.date)
              const heading = document.getElementById(`day-${day.date}`)
              if (heading) { heading.scrollIntoView({ block: 'start', behavior: 'smooth' }); heading.focus({ preventScroll: true }) }
            }}
            className={cn(
              'flex flex-col items-center gap-0.5 rounded-lg py-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus',
              pressed ? 'bg-foreground text-background' : 'hover:bg-fill-hover',
            )}
          >
            <span className={cn('text-label-sm', pressed ? 'text-background' : 'text-secondary')}>{weekday}</span>
            <span className="text-copy-lg font-semibold tabular-nums">{d}</span>
            <span aria-hidden className="flex h-1.5 gap-0.5">
              {Array.from({ length: Math.min(day.count, 4) }, (_, i) => <span key={i} className={cn('size-1.5 rounded-full', pressed ? 'bg-background' : 'bg-accent-solid')} />)}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * Quick add: type in plain words ("call Mom tomorrow 5pm #home") and see what it understood
 * underneath before pressing Return. The view gives the starting date: Today adds for today,
 * Upcoming for tomorrow (or the day picked in the week strip), Someday puts it away.
 */
function QuickAdd({ view, forDate }: { view?: TodosView; forDate: string | null }) {
  const { t } = useTranslation()
  const { add, state } = useTodos()
  const lists = useShownLists()
  const projects = useAtomValue(projectsAtom)
  const dueLabel = useDueLabel()
  const repeatLabel = useRepeatLabel()
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const ids = { field: React.useId(), hint: React.useId() }

  const parsed = React.useMemo(
    () => parseQuickAdd(text, { today: todayKey(), projects: projects.map(p => ({ slug: p.config.slug, name: p.config.name })) }),
    [text, projects],
  )
  const base = forDate ? { due: { date: forDate } } : defaultsForView(view)
  const result = {
    ...base,
    ...(parsed.due ? { due: parsed.due } : {}),
    ...(parsed.someday ? { someday: true, due: undefined } : {}),
  }

  const understood = [
    result.someday ? t('todos.when.someday') : parsed.evening ? t('todos.when.evening') : result.due ? dueLabel({ due: result.due }) : null,
    parsed.deadline ? t('todos.deadlineShort', { when: dueLabel({ due: { date: parsed.deadline } }) }) : null,
    parsed.repeat ? repeatLabel(parsed.repeat) : null,
    parsed.project ? projects.find(p => p.config.slug === parsed.project)?.config.name : null,
    ...parsed.tags.map(x => `#${x}`),
  ].filter(Boolean).join(' · ')

  const listId = state?.settings.defaultList && lists.some(l => l.id === state.settings.defaultList) ? state.settings.defaultList : lists[0]?.id

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title.trim() || busy) return
    setBusy(true)
    try {
      await add({
        title: parsed.title,
        ...(listId ? { listId } : {}),
        ...(result.due && !result.someday ? { due: result.due } : {}),
        ...(result.someday ? { someday: true } : {}),
        ...(parsed.evening ? { evening: true } : {}),
        ...(parsed.deadline ? { deadline: parsed.deadline } : {}),
        ...(parsed.repeat ? { repeat: parsed.repeat } : {}),
        ...(parsed.project ? { project: parsed.project } : {}),
        ...(parsed.tags.length ? { tags: parsed.tags } : {}),
      })
      setText('')
    } catch (err) {
      toast.error(t('todos.addFailed'), { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <div className="flex items-center gap-2 rounded-lg pl-1.5 pr-2 focus-within:bg-fill-hover">
        <span aria-hidden className="grid size-6 place-items-center"><Glyph name="plus" className="size-4 text-accent" /></span>
        <label htmlFor={ids.field} className="shrink-0 text-label font-semibold text-foreground">{t('todos.newTask')}</label>
        <input
          id={ids.field}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={t('todos.quickAddPlaceholder')}
          aria-describedby={ids.hint}
          autoComplete="off"
          className="h-9 min-w-0 flex-1 rounded-md border-b border-control bg-transparent px-1 text-copy text-foreground placeholder:text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
      </div>
      <p id={ids.hint} aria-live="polite" className="pl-9 text-label-sm text-tertiary">
        {text.trim() ? (understood ? t('todos.understood', { what: understood }) : t('todos.understoodNothing')) : t('todos.quickAddHint')}
      </p>
    </form>
  )
}
