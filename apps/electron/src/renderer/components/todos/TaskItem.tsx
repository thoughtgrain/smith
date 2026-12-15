/**
 * One task in the Tasks view, the way Things shows it: a quiet row that opens in place into a
 * card. The row is a checkbox, the title and small marks for what's inside (checklist progress,
 * notes, tags, repeat, a chat, the deadline). The card holds the title, notes, a checklist and a
 * row of labelled buttons for When, Deadline, Repeat, Project and Tags.
 *
 * Ticking waits a moment before the task leaves the list, so a slip can be undone by ticking again.
 * The checkbox is a real input beside the row button, never inside it.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue } from 'jotai'
import { toast } from 'sonner'
import { Glyph } from '@smith/ui'
import { cleanTag, todoKey, type Todo, type TodoChecklistItem, type TodoPatch, type TodoRepeat } from '@smith/shared/todos/types'
import { addDays } from '@smith/shared/todos/schedule'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Input } from '@/components/ui/input'
import { projectsAtom } from '@/atoms/projects'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { getSessionTitle } from '@/utils/session'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { cn } from '@/lib/utils'
import { useDueLabel } from './TodoParts'
import { useStartChat } from './todo-hooks'
import { todayKey, useTodos } from './useTodos'

/** How long a ticked task stays in place before it moves to the Logbook */
const TICK_SETTLE_MS = 900

const chipButton = 'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-label-sm text-secondary outline-none transition-colors hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus data-[state=open]:bg-fill-hover data-[state=open]:text-foreground'
const menuButton = 'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-label text-foreground outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus'

export function useSave(todo: Todo) {
  const { t } = useTranslation()
  const { update } = useTodos()
  return React.useCallback(async (patch: TodoPatch) => {
    try { await update(todo, patch) }
    catch (err) { toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined }) }
  }, [todo, update, t])
}

/** "Every week", "Every 2 days" */
export function useRepeatLabel() {
  const { t } = useTranslation()
  return (r: TodoRepeat) => t(`todos.repeat.${r.unit}`, { count: r.every })
}

function Checkbox({ checked, onChange, label, priority, size = 'row' }: { checked: boolean; onChange: () => void; label: string; priority?: boolean; size?: 'row' | 'step' }) {
  return (
    <span className={cn('relative grid shrink-0 place-items-center', size === 'row' ? 'size-6' : 'size-6')}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        className={cn(
          'peer cursor-pointer appearance-none border-[1.5px] bg-background outline-none transition-colors duration-150',
          'focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1',
          'checked:border-accent-solid checked:bg-accent-solid',
          size === 'row' ? 'size-[18px] rounded-full' : 'size-4 rounded-full',
          priority && !checked ? 'border-destructive' : 'border-control hover:border-foreground',
        )}
      />
      <Glyph name="check" aria-hidden className={cn('pointer-events-none absolute text-on-accent opacity-0 peer-checked:opacity-100', size === 'row' ? 'size-3' : 'size-2.5')} />
    </span>
  )
}

export interface TaskItemProps {
  todo: Todo
  open: boolean
  onOpen: () => void
  onClose: () => void
  /** Hide the date mark: the section already says the day */
  dayShown?: boolean
  /** Show the project name (lists that aren't already grouped by project) */
  showProject?: boolean
  onMove?: (dir: -1 | 1) => void
  drag?: {
    onDragStart: (e: React.DragEvent) => void
    onDragOver: (e: React.DragEvent) => void
    onDrop: (e: React.DragEvent) => void
    onDragEnd: () => void
    dropBefore: boolean
    dropAfter: boolean
  }
  rowRef?: (el: HTMLButtonElement | null) => void
}

export function TaskItem({ todo, open, onOpen, onClose, dayShown, showProject, onMove, drag, rowRef }: TaskItemProps) {
  const { t } = useTranslation()
  const dueLabel = useDueLabel()
  const repeatLabel = useRepeatLabel()
  const save = useSave(todo)
  const projects = useAtomValue(projectsAtom)
  const [settling, setSettling] = React.useState<boolean | null>(null)
  const timer = React.useRef<number | undefined>(undefined)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const checked = settling ?? todo.completed
  const toggle = () => {
    window.clearTimeout(timer.current)
    if (settling !== null) { setSettling(null); return } // ticked again before it settled: nothing changes
    const next = !todo.completed
    setSettling(next)
    timer.current = window.setTimeout(() => { setSettling(null); void save({ completed: next }) }, TICK_SETTLE_MS)
  }

  const today = todayKey()
  const done = todo.checklist?.filter(c => c.done).length ?? 0
  const steps = todo.checklist?.length ?? 0
  const deadlineSoon = !!todo.deadline && !todo.completed && todo.deadline <= addDays(today, 1)
  const overdue = !todo.completed && !!todo.due && todo.due.date < today
  const project = showProject && todo.project ? projects.find(p => p.config.slug === todo.project)?.config.name : undefined
  const when = !todo.completed && todo.due && (!dayShown || overdue) ? dueLabel(todo) : null
  const time = dayShown && !overdue && todo.due?.time ? dueLabel({ due: todo.due })?.split(', ').pop() : null

  if (open) {
    return (
      <li className="relative py-2">
        <TaskCard todo={todo} checked={checked} onToggle={toggle} onClose={onClose} onMove={onMove} />
      </li>
    )
  }

  return (
    <li
      // A hairline between rows that starts at the text, like a native list
      className="group relative after:pointer-events-none after:absolute after:bottom-0 after:left-10 after:right-2 after:h-px after:bg-separator last:after:hidden"
      draggable={!!drag}
      onDragStart={drag?.onDragStart}
      onDragOver={drag?.onDragOver}
      onDrop={drag?.onDrop}
      onDragEnd={drag?.onDragEnd}
    >
      {drag?.dropBefore && <span aria-hidden className="absolute inset-x-2 -top-px h-0.5 rounded-full bg-accent-solid" />}
      <div className={cn('flex min-h-9 items-center gap-2 rounded-lg pl-1.5 pr-2 transition-colors hover:bg-fill-hover', settling !== null && 'opacity-70')}>
        <Checkbox
          checked={checked}
          onChange={toggle}
          label={t(checked ? 'todos.markOpenNamed' : 'todos.markDoneNamed', { title: todo.title })}
          priority={todo.priority === 1}
        />
        <button
          ref={rowRef}
          type="button"
          data-task-row={todoKey(todo)}
          onClick={onOpen}
          onKeyDown={e => {
            if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && onMove) { e.preventDefault(); onMove(e.key === 'ArrowUp' ? -1 : 1) }
          }}
          aria-describedby={undefined}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <span className={cn('min-w-0 truncate text-copy text-foreground', checked && 'text-tertiary line-through decoration-[color-mix(in_oklab,var(--foreground)_35%,transparent)]')}>
            {todo.title}
          </span>
          {/* Small marks for what's inside, each with words for screen readers */}
          <span className="flex shrink-0 items-center gap-1.5 text-tertiary">
            {todo.notes && <Glyph name="text" className="size-3.5" aria-label={t('todos.mark.notes')} />}
            {steps > 0 && (
              <span className="inline-flex items-center gap-0.5 text-label-sm tabular-nums">
                <Glyph name="checklist" aria-hidden className="size-3.5" />
                <span className="sr-only">{t('todos.mark.steps')}</span>{done}/{steps}
              </span>
            )}
            {todo.repeat && <Glyph name="loop" className="size-3.5" aria-label={repeatLabel(todo.repeat)} />}
            {todo.chats?.length ? <Glyph name="chat" className="size-3.5" aria-label={t('todos.hasChat')} /> : null}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {todo.tags?.slice(0, 3).map(tag => (
              <span key={tag} className="rounded-full bg-fill-hover px-2 py-0.5 text-label-sm text-secondary">{tag}</span>
            ))}
            {project && <span className="text-label-sm text-tertiary">{project}</span>}
            {todo.evening && !dayShown && <Glyph name="moon" className="size-3.5 text-tertiary" aria-label={t('todos.when.evening')} />}
            {time && <span className="text-label-sm text-tertiary tabular-nums">{time}</span>}
            {when && <span className={cn('text-label-sm tabular-nums', overdue ? 'font-medium text-destructive' : 'text-tertiary')}>{when}</span>}
            {todo.deadline && !todo.completed && (
              <span className={cn('inline-flex items-center gap-1 text-label-sm', deadlineSoon ? 'font-medium text-destructive' : 'text-tertiary')}>
                <Glyph name="flag" aria-hidden className="size-3.5" />
                {t('todos.deadlineShort', { when: dueLabel({ due: { date: todo.deadline } }) })}
              </span>
            )}
          </span>
        </button>
        {drag && <Glyph name="grip" aria-hidden className="size-3.5 shrink-0 text-tertiary opacity-0 group-hover:opacity-100" />}
      </div>
      {drag?.dropAfter && <span aria-hidden className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent-solid" />}
    </li>
  )
}

/** The open task: title, notes, checklist, and the buttons for everything else */
function TaskCard({ todo, checked, onToggle, onClose, onMove }: { todo: Todo; checked: boolean; onToggle: () => void; onClose: () => void; onMove?: (dir: -1 | 1) => void }) {
  const { t } = useTranslation()
  const save = useSave(todo)
  const { remove } = useTodos()
  const startChat = useStartChat()
  const card = React.useRef<HTMLDivElement>(null)
  const [title, setTitle] = React.useState(todo.title)
  const [notes, setNotes] = React.useState(todo.notes ?? '')
  const ids = { title: React.useId(), notes: React.useId(), steps: React.useId() }

  React.useEffect(() => { setTitle(todo.title) }, [todo.title])
  React.useEffect(() => { setNotes(todo.notes ?? '') }, [todo.notes])

  // Opening a task puts you in its title, like Things
  React.useEffect(() => {
    const el = document.getElementById(ids.title) as HTMLInputElement | null
    el?.focus()
    el?.select()
  }, [ids.title])

  // A click anywhere outside the card (and its popovers) closes it
  React.useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null
      if (!target || card.current?.contains(target) || target.closest('[data-radix-popper-content-wrapper]')) return
      onClose()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [onClose])

  const commitTitle = () => {
    const clean = title.trim()
    if (!clean) setTitle(todo.title)
    else if (clean !== todo.title) void save({ title: clean })
  }
  const commitNotes = () => {
    if (notes.trim() !== (todo.notes ?? '')) void save({ notes: notes.trim() || null })
  }

  return (
    <div
      ref={card}
      role="group"
      aria-labelledby={ids.title}
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); commitTitle(); commitNotes(); onClose() }
      }}
      className="rounded-xl bg-raised px-3 pb-2.5 pt-2 shadow-elev-2"
    >
      <div className="flex items-center gap-2">
        <Checkbox checked={checked} onChange={onToggle} label={t(checked ? 'todos.markOpenNamed' : 'todos.markDoneNamed', { title: todo.title })} priority={todo.priority === 1} />
        <label htmlFor={ids.title} className="sr-only">{t('todos.field.title')}</label>
        <input
          id={ids.title}
          value={title}
          onChange={e => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitTitle(); onClose() } }}
          className="h-9 min-w-0 flex-1 rounded-t-md border-b border-control bg-transparent px-1 text-copy-lg font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
      </div>

      <div className="ml-8 mt-1 flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.notes} className="text-label-sm font-medium text-secondary">{t('todos.field.notes')}</label>
          <textarea
            id={ids.notes}
            value={notes}
            rows={Math.min(8, Math.max(2, notes.split('\n').length))}
            placeholder={t('todos.notesPlaceholder')}
            onChange={e => setNotes(e.target.value)}
            onBlur={commitNotes}
            className="field-surface w-full resize-none rounded-md px-2.5 py-2 text-label leading-relaxed"
          />
        </div>

        <Checklist todo={todo} labelId={ids.steps} />

        <div className="flex flex-wrap items-center gap-1 border-t border-separator pt-2">
          <WhenButton todo={todo} />
          <DeadlineButton todo={todo} />
          <RepeatButton todo={todo} />
          <ProjectButton todo={todo} />
          <TagsButton todo={todo} />
          <span className="ml-auto flex items-center gap-1">
            {!todo.completed && (
              <button type="button" className={chipButton} onClick={() => startChat(todo)}>
                <Glyph name="chat" aria-hidden className="size-3.5" />{t('todos.chat.start')}
              </button>
            )}
            <MoreButton
              onMove={onMove}
              onDelete={async () => {
                try { await remove(todo); onClose() }
                catch (err) { toast.error(t('todos.deleteFailed'), { description: err instanceof Error ? err.message : undefined }) }
              }}
            />
          </span>
        </div>
        <LinkedChats todo={todo} />
      </div>
    </div>
  )
}

function newStepId(): string {
  return Math.random().toString(36).slice(2, 10)
}

/** Steps inside a task: Return adds the next one, Backspace in an empty one removes it */
function Checklist({ todo, labelId }: { todo: Todo; labelId: string }) {
  const { t } = useTranslation()
  const save = useSave(todo)
  const [items, setItems] = React.useState<TodoChecklistItem[]>(todo.checklist ?? [])
  const focusId = React.useRef<string | null>(null)
  // Follow saved changes, keeping any empty step still being typed into where it was
  React.useEffect(() => {
    setItems(prev => {
      const next = [...(todo.checklist ?? [])]
      prev.forEach((item, i) => { if (!item.title.trim()) next.splice(Math.min(i, next.length), 0, item) })
      return next
    })
  }, [todo.checklist])
  React.useEffect(() => {
    if (!focusId.current) return
    document.getElementById(`step-${focusId.current}`)?.focus()
    focusId.current = null
  })

  const commit = (next: TodoChecklistItem[]) => {
    setItems(next)
    // Empty steps stay on screen while you type and are left out of what's saved
    const kept = next.filter(i => i.title.trim())
    const before = (todo.checklist ?? []).map(i => `${i.id}:${i.title}:${i.done}`).join('|')
    if (kept.map(i => `${i.id}:${i.title}:${i.done}`).join('|') !== before) void save({ checklist: kept.length ? kept : null })
  }
  const addAfter = (index: number) => {
    const step = { id: newStepId(), title: '', done: false }
    focusId.current = step.id
    setItems(prev => [...prev.slice(0, index + 1), step, ...prev.slice(index + 1)])
  }

  return (
    <div className="flex flex-col gap-1" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="text-label-sm font-medium text-secondary">{t('todos.field.checklist')}</span>
      {items.length > 0 && (
        <ul className="flex flex-col">
          {items.map((item, i) => (
            <li key={item.id} className="flex items-center gap-1.5 border-b border-separator last:border-b-0">
              <Checkbox
                size="step"
                checked={item.done}
                label={t(item.done ? 'todos.markOpenNamed' : 'todos.markDoneNamed', { title: item.title || t('todos.stepN', { n: i + 1 }) })}
                onChange={() => commit(items.map(x => (x.id === item.id ? { ...x, done: !x.done } : x)))}
              />
              <input
                id={`step-${item.id}`}
                aria-label={t('todos.stepN', { n: i + 1 })}
                value={item.title}
                onChange={e => setItems(items.map(x => (x.id === item.id ? { ...x, title: e.target.value } : x)))}
                onBlur={() => commit(items)}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); commit(items); addAfter(i) }
                  if (e.key === 'Backspace' && !item.title) {
                    e.preventDefault()
                    const prev = items[i - 1]
                    if (prev) focusId.current = prev.id
                    commit(items.filter(x => x.id !== item.id))
                  }
                }}
                className={cn('h-8 min-w-0 flex-1 rounded-sm bg-transparent px-1 text-label text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus', item.done && 'text-tertiary line-through')}
              />
            </li>
          ))}
        </ul>
      )}
      <button type="button" className={cn(chipButton, 'w-fit')} onClick={() => addAfter(items.length - 1)}>
        <Glyph name="plus" aria-hidden className="size-3.5" />{t('todos.addStep')}
      </button>
    </div>
  )
}

function WhenButton({ todo }: { todo: Todo }) {
  const { t } = useTranslation()
  const save = useSave(todo)
  const dueLabel = useDueLabel()
  const [open, setOpen] = React.useState(false)
  const today = todayKey()
  const ids = { date: React.useId(), time: React.useId() }
  const label = todo.someday ? t('todos.when.someday')
    : todo.evening && todo.due?.date === today ? t('todos.when.evening')
    : todo.due ? dueLabel(todo)! : t('todos.when.label')
  const set = (patch: TodoPatch) => { void save(patch); setOpen(false) }
  const nextMonday = (() => {
    const d = new Date(); const ahead = ((1 - d.getDay() + 7) % 7) || 7
    return addDays(today, ahead)
  })()

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(chipButton, (todo.due || todo.someday) && 'text-foreground')}>
        <Glyph name={todo.someday ? 'archive' : todo.evening ? 'moon' : 'calendar'} aria-hidden className="size-3.5" />
        <span><span className="sr-only">{t('todos.when.label')}: </span>{label}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        <div className="flex flex-col">
          <button type="button" className={menuButton} onClick={() => set({ due: { date: today }, evening: null })}><Glyph name="today" aria-hidden className="size-4 text-info" />{t('todos.due.today')}</button>
          <button type="button" className={menuButton} onClick={() => set({ due: { date: today }, evening: true })}><Glyph name="moon" aria-hidden className="size-4 text-accent" />{t('todos.when.evening')}</button>
          <button type="button" className={menuButton} onClick={() => set({ due: { date: addDays(today, 1) }, evening: null })}><Glyph name="calendar" aria-hidden className="size-4" />{t('todos.due.tomorrow')}</button>
          <button type="button" className={menuButton} onClick={() => set({ due: { date: nextMonday }, evening: null })}><Glyph name="calendar" aria-hidden className="size-4" />{t('todos.when.nextWeek')}</button>
          <button type="button" className={menuButton} onClick={() => set({ someday: true })}><Glyph name="archive" aria-hidden className="size-4" />{t('todos.when.someday')}</button>
        </div>
        <div className="mt-2 flex flex-col gap-2 border-t border-separator px-1 pt-2">
          <label htmlFor={ids.date} className="text-label-sm font-medium text-secondary">{t('todos.when.pickDay')}</label>
          <Input id={ids.date} type="date" value={todo.due?.date ?? ''} onChange={e => void save(e.target.value ? { due: { date: e.target.value, ...(todo.due?.time ? { time: todo.due.time } : {}) } } : { due: null })} />
          <label htmlFor={ids.time} className="text-label-sm font-medium text-secondary">{t('todos.field.time')}</label>
          <Input id={ids.time} type="time" disabled={!todo.due} value={todo.due?.time ?? ''} onChange={e => todo.due && void save({ due: { date: todo.due.date, ...(e.target.value ? { time: e.target.value } : {}) } })} />
          {(todo.due || todo.someday) && (
            <button type="button" className={cn(menuButton, 'text-destructive')} onClick={() => set({ due: null, someday: null })}>{t('todos.clearDate')}</button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function DeadlineButton({ todo }: { todo: Todo }) {
  const { t } = useTranslation()
  const save = useSave(todo)
  const dueLabel = useDueLabel()
  const id = React.useId()
  return (
    <Popover>
      <PopoverTrigger className={cn(chipButton, todo.deadline && 'text-foreground')}>
        <Glyph name="flag" aria-hidden className="size-3.5" />
        {todo.deadline ? t('todos.deadlineShort', { when: dueLabel({ due: { date: todo.deadline } }) }) : t('todos.field.deadline')}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-3">
        <div className="flex flex-col gap-2">
          <label htmlFor={id} className="text-label-sm font-medium text-secondary">{t('todos.field.deadline')}</label>
          <Input id={id} type="date" value={todo.deadline ?? ''} onChange={e => void save({ deadline: e.target.value || null })} />
          <p className="text-label-sm text-tertiary">{t('todos.deadlineHint')}</p>
          {todo.deadline && <button type="button" className={cn(menuButton, 'text-destructive')} onClick={() => void save({ deadline: null })}>{t('todos.clearDeadline')}</button>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function RepeatButton({ todo }: { todo: Todo }) {
  const { t } = useTranslation()
  const save = useSave(todo)
  const repeatLabel = useRepeatLabel()
  const ids = { every: React.useId(), unit: React.useId() }
  const [every, setEvery] = React.useState(todo.repeat?.every ?? 1)
  const [unit, setUnit] = React.useState<TodoRepeat['unit']>(todo.repeat?.unit ?? 'week')
  return (
    <Popover>
      <PopoverTrigger className={cn(chipButton, todo.repeat && 'text-foreground')}>
        <Glyph name="loop" aria-hidden className="size-3.5" />
        {todo.repeat ? repeatLabel(todo.repeat) : t('todos.field.repeat')}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <form
          className="flex flex-col gap-2"
          onSubmit={e => { e.preventDefault(); void save({ repeat: { every: Math.max(1, Math.min(365, every)), unit } }) }}
        >
          <div className="flex items-end gap-2">
            <div className="flex w-20 flex-col gap-1">
              <label htmlFor={ids.every} className="text-label-sm font-medium text-secondary">{t('todos.repeat.every')}</label>
              <Input id={ids.every} type="number" min={1} max={365} value={every} onChange={e => setEvery(Number(e.target.value) || 1)} />
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <label htmlFor={ids.unit} className="text-label-sm font-medium text-secondary">{t('todos.repeat.unit')}</label>
              <select id={ids.unit} value={unit} onChange={e => setUnit(e.target.value as TodoRepeat['unit'])} className="field-surface h-control-lg rounded-md px-2 text-label">
                {(['day', 'week', 'month', 'year'] as const).map(u => <option key={u} value={u}>{t(`todos.repeat.units.${u}`, { count: every })}</option>)}
              </select>
            </div>
          </div>
          <p className="text-label-sm text-tertiary">{t('todos.repeatHint')}</p>
          <div className="flex gap-2">
            <button type="submit" className="inline-flex h-8 items-center rounded-md bg-accent-solid px-3 text-label font-medium text-on-accent outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2">{t('todos.repeat.set')}</button>
            {todo.repeat && <button type="button" className={cn(menuButton, 'w-auto text-destructive')} onClick={() => void save({ repeat: null })}>{t('todos.repeat.off')}</button>}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}

function ProjectButton({ todo }: { todo: Todo }) {
  const { t } = useTranslation()
  const save = useSave(todo)
  const projects = useAtomValue(projectsAtom)
  const [open, setOpen] = React.useState(false)
  const current = projects.find(p => p.config.slug === todo.project)
  if (projects.length === 0 && !todo.project) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(chipButton, todo.project && 'text-foreground')}>
        <Glyph name="folder" aria-hidden className="size-3.5" />
        {current?.config.name ?? (todo.project ? todo.project : t('todos.field.project'))}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-2">
        <div role="radiogroup" aria-label={t('todos.field.project')} className="flex flex-col">
          {[{ slug: '', name: t('todos.noProject') }, ...projects.map(p => ({ slug: p.config.slug, name: p.config.name }))].map(p => (
            <button
              key={p.slug || 'none'}
              type="button"
              role="radio"
              aria-checked={(todo.project ?? '') === p.slug}
              className={menuButton}
              onClick={() => { void save({ project: p.slug || null }); setOpen(false) }}
            >
              <Glyph name={(todo.project ?? '') === p.slug ? 'check' : 'folder'} aria-hidden className="size-4" />
              {p.name}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function TagsButton({ todo }: { todo: Todo }) {
  const { t } = useTranslation()
  const save = useSave(todo)
  const { todos } = useTodos()
  const [draft, setDraft] = React.useState('')
  const id = React.useId()
  const tags = todo.tags ?? []
  const known = React.useMemo(() => [...new Set(todos.flatMap(x => x.tags ?? []))].filter(x => !tags.includes(x)).sort(), [todos, tags])
  const add = (raw: string) => {
    const tag = cleanTag(raw)
    if (tag && !tags.includes(tag)) void save({ tags: [...tags, tag] })
    setDraft('')
  }
  return (
    <Popover>
      <PopoverTrigger className={cn(chipButton, tags.length > 0 && 'text-foreground')}>
        <Glyph name="tag" aria-hidden className="size-3.5" />
        {tags.length ? tags.map(x => `#${x}`).join(' ') : t('todos.field.tags')}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <form className="flex flex-col gap-2" onSubmit={e => { e.preventDefault(); add(draft) }}>
          <label htmlFor={id} className="text-label-sm font-medium text-secondary">{t('todos.addTag')}</label>
          <Input id={id} value={draft} onChange={e => setDraft(e.target.value)} placeholder={t('todos.tagPlaceholder')} autoComplete="off" />
          {tags.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label={t('todos.field.tags')}>
              {tags.map(tag => (
                <li key={tag}>
                  <button
                    type="button"
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-fill-hover px-2.5 text-label-sm text-foreground outline-none hover:bg-fill-pressed focus-visible:ring-2 focus-visible:ring-focus"
                    aria-label={t('todos.removeTag', { tag })}
                    onClick={() => void save({ tags: tags.filter(x => x !== tag) })}
                  >
                    #{tag}<Glyph name="close" aria-hidden className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {known.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-label-sm text-tertiary">{t('todos.usedTags')}</span>
              <div className="flex flex-wrap gap-1.5">
                {known.slice(0, 12).map(tag => (
                  <button key={tag} type="button" onClick={() => add(tag)} className="inline-flex h-7 items-center rounded-full px-2.5 text-label-sm text-secondary ring-1 ring-inset ring-[var(--border-control)] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus">
                    #{tag}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      </PopoverContent>
    </Popover>
  )
}

function MoreButton({ onMove, onDelete }: { onMove?: (dir: -1 | 1) => void; onDelete: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(chipButton, 'px-1.5')} aria-label={t('todos.more')}>
        <Glyph name="more" aria-hidden className="size-4" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-1.5">
        {onMove && (
          <>
            <button type="button" className={menuButton} onClick={() => { onMove(-1); setOpen(false) }}><Glyph name="arrow-up" aria-hidden className="size-4" />{t('todos.moveUp')}</button>
            <button type="button" className={menuButton} onClick={() => { onMove(1); setOpen(false) }}><Glyph name="arrow-down" aria-hidden className="size-4" />{t('todos.moveDown')}</button>
          </>
        )}
        <button type="button" className={cn(menuButton, 'text-destructive')} onClick={() => { setOpen(false); onDelete() }}><Glyph name="trash" aria-hidden className="size-4" />{t('todos.deleteTask')}</button>
      </PopoverContent>
    </Popover>
  )
}

function LinkedChats({ todo }: { todo: Todo }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const metas = useAtomValue(sessionMetaMapAtom)
  const chats = [...(todo.chats ?? [])].reverse().flatMap(link => {
    const meta = metas.get(link.sessionId)
    return meta ? [{ ...link, title: getSessionTitle(meta) }] : []
  })
  if (!chats.length) return null
  return (
    <ul className="flex flex-col gap-0.5" aria-label={t('todos.chats')}>
      {chats.map(c => (
        <li key={c.sessionId}>
          <a
            href={`#${c.sessionId}`}
            onClick={e => { e.preventDefault(); navigate(routes.view.allSessions(c.sessionId)) }}
            className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-sm text-label-sm text-secondary underline decoration-[color-mix(in_oklab,var(--foreground)_30%,transparent)] underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
          >
            <Glyph name="chat" aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{c.kind === 'from' ? t('todos.chat.from', { name: c.title }) : t('todos.chat.started', { name: c.title })}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}
