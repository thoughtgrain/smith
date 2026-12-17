/**
 * The Tasks map: every open task on one screen, placed by when (across) and how much it matters
 * (down), with the stacks beside it (TaskMapSide) and a New task bar that says where a task will
 * land before it's added. The rules for placing and moving are task-map.ts.
 *
 * Moving a task works three ways, all doing the same thing:
 * - drag it to another place;
 * - keyboard: Tab to it, Space to pick it up, the arrow keys to move it, Space to put it down
 *   (Esc puts it back where it was). A status line says where it is at each step;
 * - "Move to…" in Next up, one click (M on the map goes there).
 *
 * N goes to New task from anywhere on the page, and ? lists the keys. With "Picture behind
 * Tasks" on (Settings › Tasks), Home's picture sits behind it and every panel is frosted glass,
 * so text never sits on the picture itself.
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'
import { HomeBackdrop, useHomeBackground } from '../home/HomeBackground'
import { useDueLabel } from './TodoParts'
import { useShownLists } from './todo-hooks'
import { ChatsTile, DeadlinesTile, EveningTile, NextUp } from './TaskMapSide'
import { MAP_MATTERS, MAP_WHENS, cellKey, cellOf, landingCell, mapCells, movePatch, nextUp, stepCell, type MapCell } from './task-map'
import { todayKey, useTodos } from './useTodos'

export type AllTasksMode = 'map' | 'list'

/** Map or List on the page for all tasks, kept in the Tasks settings so it's the same next time */
export function useAllTasksMode(): [AllTasksMode, (m: AllTasksMode) => void] {
  const { state, setState } = useTodos()
  const [local, setLocal] = React.useState<AllTasksMode | null>(null)
  const mode = local ?? state?.settings.allTasksAs ?? 'map'
  const set = React.useCallback((m: AllTasksMode) => {
    setLocal(m)
    window.electronAPI.setTodosSettings({ allTasksAs: m })
      .then(next => { setState(next); setLocal(null) })
      .catch(err => console.warn('[Tasks] could not keep the Map/List choice:', err))
  }, [setState])
  return [mode, set]
}

export function MapListSwitch({ mode, onChange }: { mode: AllTasksMode; onChange: (m: AllTasksMode) => void }) {
  const { t } = useTranslation()
  const item = (m: AllTasksMode, glyph: 'grid' | 'list-bullet') => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => onChange(m)}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-label font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus',
        mode === m ? 'bg-background text-foreground shadow-elev-1' : 'text-secondary hover:text-foreground',
      )}
    >
      <Glyph name={glyph} aria-hidden className="size-4" />{t(`todos.map.mode.${m}`)}
    </button>
  )
  return (
    <div role="group" aria-label={t('todos.map.showAs')} className="flex rounded-lg bg-fill-hover p-0.5">
      {item('map', 'grid')}{item('list', 'list-bullet')}
    </div>
  )
}

export function TaskMap({ openKey, mode, onMode }: { openKey: string | null; mode: AllTasksMode; onMode: (m: AllTasksMode) => void }) {
  const { state } = useTodos()
  if (state?.settings.pictureBehind) return <TaskMapOnPicture openKey={openKey} mode={mode} onMode={onMode} />
  return <TaskMapBody openKey={openKey} mode={mode} onMode={onMode} picture={null} />
}

function TaskMapOnPicture(props: { openKey: string | null; mode: AllTasksMode; onMode: (m: AllTasksMode) => void }) {
  const bg = useHomeBackground({ stay: true })
  return <TaskMapBody {...props} picture={bg} />
}

/** Frosted glass on the picture (90% keeps text at AA, as on Home); the theme's raised panel without one */
const GLASS = 'bg-background/90 shadow-elev-2 backdrop-blur-2xl backdrop-saturate-150 ring-1 ring-inset ring-[color-mix(in_oklab,var(--background)_55%,transparent)]'
const PLAIN = 'bg-raised shadow-elev-1'

interface Held { key: string; from: MapCell; at: MapCell }

function TaskMapBody({ openKey, mode, onMode, picture }: {
  openKey: string | null
  mode: AllTasksMode
  onMode: (m: AllTasksMode) => void
  picture: ReturnType<typeof useHomeBackground> | null
}) {
  const { t } = useTranslation()
  const { todos, update } = useTodos()
  const { navigate } = useNavigation()
  const projects = useAtomValue(projectsAtom)
  const today = todayKey()
  const onPicture = !!picture?.hasPicture
  const panel = onPicture ? GLASS : PLAIN

  const [project, setProject] = React.useState<string | null>(null)
  const [held, setHeld] = React.useState<Held | null>(null)
  const [dragKey, setDragKey] = React.useState<string | null>(null)
  const [dropAt, setDropAt] = React.useState<string | null>(null)
  const [status, setStatus] = React.useState('')
  const [keysOpen, setKeysOpen] = React.useState(false)
  const [landing, setLanding] = React.useState<{ cell: MapCell; title: string } | null>(null)
  const chips = React.useRef(new Map<string, HTMLButtonElement>())
  const moveRef = React.useRef<HTMLDivElement>(null)
  const composerRef = React.useRef<HTMLInputElement>(null)
  const helpId = React.useId()

  const open = todos.filter(x => !x.completed)
  const cells = React.useMemo(() => mapCells(todos, today, project), [todos, today, project])
  const picked = openKey ? open.find(x => todoKey(x) === openKey) ?? null : null
  const next = picked ?? nextUp(cells)
  const projectsHere = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const x of open) if (x.project) counts.set(x.project, (counts.get(x.project) ?? 0) + 1)
    return [...counts].map(([slug, count]) => ({ slug, count, name: projects.find(p => p.config.slug === slug)?.config.name ?? slug }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [open, projects])
  React.useEffect(() => { if (project && !projectsHere.some(p => p.slug === project)) setProject(null) }, [project, projectsHere])

  const cellName = React.useCallback((c: MapCell) => t('todos.map.where', { when: t(`todos.map.when.${c.when}`), matters: t(`todos.map.matters.${c.matters}`) }), [t])

  const select = React.useCallback((todo: Todo) => navigate(routes.view.todos({ key: todoKey(todo) })), [navigate])

  const commit = React.useCallback(async (todo: Todo, to: MapCell) => {
    const patch = movePatch(todo, to, today)
    if (Object.keys(patch).length === 0) { setStatus(t('todos.map.stayed', { title: todo.title })); return }
    try {
      await update(todo, patch)
      setStatus(t('todos.map.moved', { title: todo.title, where: cellName(to) }))
    } catch (err) {
      toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined })
    }
  }, [today, update, t, cellName])

  // Keep the keyboard on a chip as it moves between places (it re-renders in its new cell)
  React.useEffect(() => {
    if (held) requestAnimationFrame(() => chips.current.get(held.key)?.focus())
  }, [held])

  // N: New task, from anywhere on the page that isn't a field; ?: the keys
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); composerRef.current?.focus() }
      else if (e.key === '?') { e.preventDefault(); setKeysOpen(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onChipKey = (e: React.KeyboardEvent<HTMLButtonElement>, todo: Todo) => {
    const key = todoKey(todo)
    const mine = held?.key === key
    if (e.key === ' ') {
      e.preventDefault()
      if (mine) {
        setHeld(null)
        void commit(todo, held!.at)
      } else {
        const here = cellOf(todo, today)
        setHeld({ key, from: here, at: here })
        setStatus(t('todos.map.pickedUp', { title: todo.title, where: cellName(here) }))
      }
    } else if (mine && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const at = stepCell(held!.at, e.key)
      setHeld({ ...held!, at })
      setStatus(cellName(at))
    } else if (mine && e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setHeld(null)
      setStatus(t('todos.map.putBack', { title: todo.title }))
    } else if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'm' || e.key === 'M')) {
      e.preventDefault()
      select(todo)
      requestAnimationFrame(() => requestAnimationFrame(() => moveRef.current?.focus()))
    }
  }

  // Where each chip shows: its own place, or where the keyboard is carrying it
  const shown = React.useMemo(() => {
    if (!held) return cells
    const out = new Map([...cells].map(([k, v]) => [k, v.filter(x => todoKey(x) !== held.key)]))
    const todo = open.find(x => todoKey(x) === held.key)
    if (todo) out.get(cellKey(held.at))!.push(todo)
    return out
  }, [cells, held, open])

  return (
    <div className="relative h-full min-h-0 overflow-hidden rounded-[inherit]">
      {picture && <HomeBackdrop background={picture.background} dim={picture.settings?.background.dim ?? 35} />}
      <div className="relative h-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-4 px-5 pb-20 pt-8 sm:px-8">
          <header className={cn('flex flex-wrap items-center gap-3', onPicture && cn('rounded-2xl px-5 py-3', panel))}>
            <div className="flex flex-col">
              <span className="text-label text-secondary">{t('todos.map.openCount', { count: open.length })}</span>
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.01em] text-foreground">{t('todos.map.title')}</h1>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {picture && <PictureNote picture={picture} />}
              <MapListSwitch mode={mode} onChange={onMode} />
              <button
                type="button"
                onClick={() => setKeysOpen(true)}
                aria-label={t('todos.map.keys')}
                aria-keyshortcuts="?"
                title={t('todos.map.keysTitle')}
                className="grid size-9 place-items-center rounded-lg bg-fill-hover text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <Glyph name="keyboard" aria-hidden className="size-[18px]" />
              </button>
            </div>
          </header>

          <Composer inputRef={composerRef} panel={panel} cellName={cellName} onLanding={setLanding} />

          {projectsHere.length > 0 && (
            <div role="group" aria-label={t('todos.map.showProject')} className={cn('flex flex-wrap items-center gap-1.5 self-start', onPicture && cn('rounded-full p-1', panel))}>
              <ProjectChip label={t('todos.allTags')} count={open.length} pressed={!project} onClick={() => setProject(null)} />
              {projectsHere.map(p => <ProjectChip key={p.slug} label={p.name} count={p.count} pressed={project === p.slug} onClick={() => setProject(project === p.slug ? null : p.slug)} />)}
            </div>
          )}

          <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
            <section aria-labelledby={`${helpId}-title`} className={cn('flex min-w-0 flex-1 flex-col gap-2 rounded-2xl p-3 sm:p-4', panel)}>
              <h2 id={`${helpId}-title`} className="sr-only">{t('todos.map.mapTitle')}</h2>
              <p id={helpId} className="sr-only">{t('todos.map.chipHelp')}</p>
              <div className="grid grid-cols-[24px_repeat(3,minmax(0,1fr))] gap-x-2 text-label-sm font-semibold text-secondary" aria-hidden>
                <span />
                {MAP_WHENS.map(w => <span key={w} className="px-2">{t(`todos.map.when.${w}`)}</span>)}
              </div>
              <div className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-2">
                <div aria-hidden className="flex flex-col items-center justify-between py-3 text-label-sm font-semibold text-secondary">
                  <span className="[writing-mode:vertical-rl] rotate-180">{t('todos.map.matters.more')}</span>
                  <span className="my-2 w-px flex-1 bg-[var(--border-control)]" />
                  <span className="[writing-mode:vertical-rl] rotate-180">{t('todos.map.matters.less')}</span>
                </div>
                <div className="grid grid-cols-3 overflow-hidden rounded-xl ring-1 ring-inset ring-[var(--border-control)]">
                  {MAP_MATTERS.flatMap(matters => MAP_WHENS.map(when => {
                    const cell = { when, matters }
                    const key = cellKey(cell)
                    const items = shown.get(key) ?? []
                    const doNow = key === 'today:more'
                    return (
                      <div
                        key={key}
                        role="group"
                        aria-label={t('todos.map.cellLabel', { name: t(`todos.map.cell.${when}.${matters}`), where: cellName(cell), count: items.length })}
                        onDragOver={e => { if (dragKey) { e.preventDefault(); if (dropAt !== key) setDropAt(key) } }}
                        onDragLeave={() => setDropAt(d => (d === key ? null : d))}
                        onDrop={e => {
                          e.preventDefault()
                          const todo = open.find(x => todoKey(x) === dragKey)
                          setDragKey(null); setDropAt(null)
                          if (todo) void commit(todo, cell)
                        }}
                        className={cn(
                          'flex min-h-[220px] flex-col gap-1.5 border-separator p-2.5',
                          when !== 'later' && 'border-r',
                          matters === 'more' && 'border-b',
                          doNow ? 'bg-accent-tint' : onPicture ? 'bg-background' : 'bg-background/60',
                          dropAt === key && 'outline-dashed outline-2 -outline-offset-4 outline-[var(--accent)]',
                        )}
                      >
                        <span className={cn('px-1 text-label-sm font-semibold', doNow ? 'text-accent' : 'text-secondary')}>{t(`todos.map.cell.${when}.${matters}`)}</span>
                        <ul className="flex flex-col gap-1.5">
                          {items.map(todo => (
                            <Chip
                              key={todoKey(todo)}
                              todo={todo}
                              selected={todoKey(todo) === openKey}
                              held={held?.key === todoKey(todo)}
                              helpId={helpId}
                              chipRef={el => { if (el) chips.current.set(todoKey(todo), el); else chips.current.delete(todoKey(todo)) }}
                              onSelect={() => select(todo)}
                              onKeyDown={e => onChipKey(e, todo)}
                              onDragStart={e => { setDragKey(todoKey(todo)); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', todo.title) }}
                              onDragEnd={() => { setDragKey(null); setDropAt(null) }}
                            />
                          ))}
                          {landing && cellKey(landing.cell) === key && (
                            <li aria-hidden className="flex min-h-9 items-center rounded-full border-[1.5px] border-dashed border-[var(--accent)] bg-accent-tint px-3 text-label-sm font-semibold text-accent">
                              <span className="truncate">{t('todos.map.landsHere', { title: landing.title })}</span>
                            </li>
                          )}
                        </ul>
                      </div>
                    )
                  }))}
                </div>
              </div>
            </section>

            <aside aria-label={t('todos.map.side')} className="flex w-full shrink-0 flex-col gap-4 lg:w-[340px]">
              <NextUp todo={next} picked={!!picked} panel={panel} moveRef={moveRef} onMoved={(todo, to) => void commit(todo, to)} />
              <DeadlinesTile todos={open} panel={panel} onPick={select} />
              <ChatsTile todos={open} panel={panel} />
              <EveningTile todos={open} />
            </aside>
          </div>

          <p role="status" className="sr-only">{status}</p>
        </div>
      </div>
      <KeysDialog open={keysOpen} onOpenChange={setKeysOpen} />
    </div>
  )
}

function Chip({ todo, selected, held, helpId, chipRef, onSelect, onKeyDown, onDragStart, onDragEnd }: {
  todo: Todo
  selected: boolean
  held: boolean
  helpId: string
  chipRef: (el: HTMLButtonElement | null) => void
  onSelect: () => void
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void
  onDragStart: (e: React.DragEvent) => void
  onDragEnd: () => void
}) {
  const { t } = useTranslation()
  const dueLabel = useDueLabel()
  const today = todayKey()
  const overdue = !!todo.due && todo.due.date < today
  const meta = overdue ? t('todos.map.overdue') : todo.due && todo.due.date !== today ? dueLabel(todo) : todo.due?.time ? dueLabel(todo) : null
  return (
    <li>
      <button
        ref={chipRef}
        type="button"
        draggable
        aria-pressed={selected}
        aria-describedby={helpId}
        onClick={onSelect}
        onKeyDown={onKeyDown}
        // Space picks up and puts down; keep it from also clicking the chip
        onKeyUp={e => { if (e.key === ' ') e.preventDefault() }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className={cn(
          'flex w-full min-h-9 items-center gap-2 rounded-full px-3 py-1.5 text-left text-label outline-none transition-shadow',
          'focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1',
          selected ? 'bg-foreground font-semibold text-background' : 'bg-background text-foreground ring-1 ring-inset ring-[var(--border-control)] hover:shadow-elev-1',
          held && 'outline-dashed outline-2 outline-offset-2 outline-[var(--accent)] shadow-elev-2',
          'cursor-grab active:cursor-grabbing',
        )}
      >
        <span aria-hidden className={cn('size-3 shrink-0 rounded-full ring-[1.5px] ring-inset', selected ? 'ring-background' : 'ring-[var(--border-control)]')} />
        <span className="min-w-0 flex-1 leading-snug">{todo.title}</span>
        {meta && <span className={cn('shrink-0 text-label-sm', overdue ? (selected ? 'font-semibold' : 'font-semibold text-destructive') : selected ? '' : 'text-secondary')}>{meta}</span>}
        {(todo.chats?.length ?? 0) > 0 && <Glyph name="chat" aria-label={t('todos.map.hasChat')} className="size-3.5 shrink-0" />}
      </button>
    </li>
  )
}

function ProjectChip({ label, count, pressed, onClick }: { label: string; count: number; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 items-center gap-2 rounded-full px-3 text-label font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1',
        pressed ? 'bg-foreground text-background' : 'bg-background text-foreground ring-1 ring-inset ring-[var(--border-control)] hover:bg-fill-hover',
      )}
    >
      {label}<span className={cn('text-label-sm tabular-nums', pressed ? 'text-background' : 'text-secondary')}>{count}</span>
    </button>
  )
}

/**
 * New task, full width: type in plain words, and the line under it says where the task will land
 * on the map (a dashed spot marks it there too) before Return adds it.
 */
function Composer({ inputRef, panel, cellName, onLanding }: {
  inputRef: React.RefObject<HTMLInputElement>
  panel: string
  cellName: (c: MapCell) => string
  onLanding: (l: { cell: MapCell; title: string } | null) => void
}) {
  const { t } = useTranslation()
  const { add, state } = useTodos()
  const lists = useShownLists()
  const projects = useAtomValue(projectsAtom)
  const dueLabel = useDueLabel()
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const ids = { field: React.useId(), lands: React.useId() }
  const today = todayKey()

  const parsed = React.useMemo(
    () => parseQuickAdd(text, { today, projects: projects.map(p => ({ slug: p.config.slug, name: p.config.name })) }),
    [text, today, projects],
  )
  const cell = landingCell(parsed, today)
  const typed = !!text.trim()
  React.useEffect(() => { onLanding(typed ? { cell, title: parsed.title } : null) }, [typed, cell.when, cell.matters, parsed.title]) // eslint-disable-line react-hooks/exhaustive-deps

  const extras = [
    parsed.due ? (parsed.evening ? t('todos.when.evening') : dueLabel({ due: parsed.due })) : parsed.someday ? t('todos.when.someday') : null,
    parsed.deadline ? t('todos.deadlineShort', { when: dueLabel({ due: { date: parsed.deadline } }) }) : null,
    parsed.project ? projects.find(p => p.config.slug === parsed.project)?.config.name : null,
    ...parsed.tags.map(x => `#${x}`),
  ].filter((x): x is string => !!x)

  const listId = state?.settings.defaultList && lists.some(l => l.id === state.settings.defaultList) ? state.settings.defaultList : lists[0]?.id

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title.trim() || busy) return
    setBusy(true)
    try {
      await add({
        title: parsed.title,
        ...(listId ? { listId } : {}),
        ...(parsed.due && !parsed.someday ? { due: parsed.due } : {}),
        ...(parsed.someday ? { someday: true } : {}),
        ...(parsed.evening ? { evening: true } : {}),
        ...(parsed.deadline ? { deadline: parsed.deadline } : {}),
        ...(parsed.repeat ? { repeat: parsed.repeat } : {}),
        ...(parsed.project ? { project: parsed.project } : {}),
        ...(parsed.tags.length ? { tags: parsed.tags } : {}),
        ...(parsed.important ? { priority: 1 as const } : {}),
      })
      setText('')
    } catch (err) {
      toast.error(t('todos.addFailed'), { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBusy(false)
    }
  }

  const pill = 'inline-flex h-6 items-center rounded-full px-2.5 text-label-sm font-semibold'
  return (
    <form onSubmit={submit} className={cn('flex flex-col gap-2 rounded-2xl p-3.5 outline outline-2 -outline-offset-2 outline-[var(--accent)]', panel)}>
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-solid"><Glyph name="plus" className="size-4 text-on-accent" /></span>
        <label htmlFor={ids.field} className="shrink-0 text-copy font-semibold text-foreground">{t('todos.newTask')}</label>
        <input
          ref={inputRef}
          id={ids.field}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={t('todos.map.placeholder')}
          aria-describedby={ids.lands}
          aria-keyshortcuts="N"
          autoComplete="off"
          className="h-10 min-w-0 flex-1 rounded-md border-b-[1.5px] border-control bg-transparent px-1 text-[17px] text-foreground placeholder:text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        <button type="submit" disabled={busy || !parsed.title.trim()} className="inline-flex h-9 shrink-0 items-center rounded-lg bg-accent-solid px-4 text-label font-semibold text-on-accent outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1 disabled:opacity-60">
          {t('todos.add')}
        </button>
      </div>
      <div id={ids.lands} aria-live="polite" className="flex flex-wrap items-center gap-1.5 pl-10 text-label-sm text-secondary">
        {typed ? (
          <>
            <span>{t('todos.map.landsIn')}</span>
            <span className={cn(pill, 'bg-accent-tint text-accent')}>{t(`todos.map.cell.${cell.when}.${cell.matters}`)}</span>
            <span className="sr-only">{cellName(cell)}</span>
            {extras.map(x => <span key={x} className={cn(pill, 'bg-fill-hover text-foreground')}>{x}</span>)}
          </>
        ) : (
          <span>{t('todos.map.hint')}</span>
        )}
        <span className="ml-auto hidden items-center gap-1.5 sm:flex" aria-hidden><Kbd>N</Kbd>{t('todos.map.fromAnywhere')}</span>
      </div>
    </form>
  )
}

/** The picture's name in the header, like Home's corner pill: another picture, or its settings */
function PictureNote({ picture }: { picture: ReturnType<typeof useHomeBackground> }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const bg = picture.background
  if (!bg || bg.source === 'none' || 'problem' in bg) return null
  const name = bg.source === 'unsplash' ? t('home.background.fromUnsplash') : bg.name
  const icon = 'grid size-8 place-items-center rounded-full text-foreground outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60'
  return (
    <div className="flex items-center gap-0.5 rounded-full bg-fill-hover p-0.5">
      <p className="max-w-[14rem] truncate px-2.5 text-label-sm text-secondary" title={name}>{name}</p>
      <button type="button" onClick={picture.showAnother} disabled={picture.busy} className={icon} aria-label={t('home.background.showAnother')} title={t('home.background.showAnother')}>
        <Glyph name="image" aria-hidden className="size-4" />
      </button>
      <button type="button" onClick={() => navigate(routes.view.settings('todos'))} className={icon} aria-label={t('todos.map.pictureSettings')} title={t('todos.map.pictureSettings')}>
        <Glyph name="settings" aria-hidden className="size-4" />
      </button>
    </div>
  )
}

function KeysDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const rows: [string[], string][] = [
    [['N'], t('todos.map.key.new')],
    [['Tab'], t('todos.map.key.tab')],
    [['Return'], t('todos.map.key.open')],
    [['Space'], t('todos.map.key.space')],
    [['←', '→'], t('todos.map.key.when')],
    [['↑', '↓'], t('todos.map.key.matters')],
    [['Esc'], t('todos.map.key.esc')],
    [['M'], t('todos.map.key.move')],
    [['?'], t('todos.map.key.help')],
  ]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('todos.map.keys')}</DialogTitle>
          <DialogDescription>{t('todos.map.keysIntro')}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5">
          {rows.map(([keys, what]) => (
            <React.Fragment key={what}>
              <dt className="flex gap-1">{keys.map(k => <Kbd key={k}>{k}</Kbd>)}</dt>
              <dd className="text-label text-foreground">{what}</dd>
            </React.Fragment>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
