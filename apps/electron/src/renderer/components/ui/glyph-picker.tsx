/**
 * GlyphPicker: chooses an entity's icon from the Lookout glyph library, so sources, skills and
 * statuses get line glyphs that match the rest of the app instead of emoji. It writes
 * `glyph:<name>` (or clears the icon) through the caller's onChange; icons:set does the saving.
 *
 * Keyboard: the trigger is a button (Enter or Space opens). Focus goes to the search field and
 * stays there; the arrow keys move through the grid (left/right by one, up/down by a row,
 * Home/End to the ends), Enter picks, Escape closes and focus returns to the trigger (Radix).
 * The grid is a listbox the field points at with aria-activedescendant, so VoiceOver reads each
 * glyph's name as it moves, and a polite live region says how many match.
 *
 * Glyph names are English words from the library (`check-circle` reads "Check circle"). They're
 * searched and announced as they are; translating 220 names is its own piece of work.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph, GLYPH_NAMES, type GlyphName } from '@craft-agent/ui'
import { glyphNameFromIcon } from '@craft-agent/shared/utils/icon-constants'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/** Glyphs that aren't entity icons: keyboard keys, the app marks, the animated spinner */
const EXCLUDED = /^(key-|lookout$|newt$|spinner$)/
const PICKABLE: readonly GlyphName[] = GLYPH_NAMES.filter(name => !EXCLUDED.test(name))
const COLUMNS = 8

export function glyphDisplayName(name: string): string {
  const words = name.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export interface GlyphPickerProps {
  /** The entity's current icon value (glyph:<name>, emoji, URL or undefined) */
  value: string | undefined
  /** Called with glyph:<name>, or null to go back to the default icon */
  onChange: (icon: string | null) => void | Promise<void>
  /** Accessible name for the trigger, e.g. "Change icon for Linear" */
  label: string
  disabled?: boolean
  /** What the trigger shows: usually the entity's avatar. Leave out to open from elsewhere */
  children?: React.ReactNode
  className?: string
  /** Controlled open state, for a picker opened from a menu (with `anchor`, no children) */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Element the popover is placed against when there's no trigger */
  anchor?: React.ReactNode
}

export function GlyphPicker({ value, onChange, label, disabled, children, className, open: openProp, onOpenChange, anchor }: GlyphPickerProps) {
  const { t } = useTranslation()
  const [openState, setOpenState] = React.useState(false)
  const open = openProp ?? openState
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }
  const [query, setQuery] = React.useState('')
  const [active, setActive] = React.useState(0)
  const [saving, setSaving] = React.useState(false)
  const listId = React.useId()
  const current = glyphNameFromIcon(value)

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, '-')
    return q ? PICKABLE.filter(name => name.includes(q)) : PICKABLE
  }, [query])

  // Opening starts on the current glyph; a new search starts at the first match
  React.useEffect(() => {
    if (!open) return
    setQuery('')
    const at = current ? PICKABLE.indexOf(current as GlyphName) : -1
    setActive(at >= 0 ? at : 0)
  }, [open, current])
  React.useEffect(() => { setActive(0) }, [query])

  // Keep the active cell in view as the arrows move it
  React.useEffect(() => {
    if (!open) return
    const name = matches[active]
    if (name) document.getElementById(`${listId}-${name}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, matches, open, listId])

  const pick = async (icon: string | null) => {
    if (saving) return
    setSaving(true)
    try {
      await onChange(icon)
      setOpen(false)
    } catch {
      // The caller reports the failure (a toast); the picker stays open so another try is one key away
    } finally {
      setSaving(false)
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const last = matches.length - 1
    const move = (to: number) => {
      event.preventDefault()
      setActive(Math.max(0, Math.min(last, to)))
    }
    switch (event.key) {
      case 'ArrowRight': return move(active + 1)
      case 'ArrowLeft': return move(active - 1)
      case 'ArrowDown': return move(active + COLUMNS)
      case 'ArrowUp': return move(active - COLUMNS)
      case 'Home': if (event.ctrlKey || event.metaKey) return move(0); return
      case 'End': if (event.ctrlKey || event.metaKey) return move(last); return
      case 'Enter': {
        event.preventDefault()
        const name = matches[active]
        if (name) void pick(`glyph:${name}`)
        return
      }
    }
  }

  const activeName = matches[active]

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {children === undefined ? (
        <PopoverAnchor asChild>{anchor}</PopoverAnchor>
      ) : (
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={label}
          className={cn(
            'block size-full cursor-pointer rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:cursor-default',
            className,
          )}
        >
          {children}
        </button>
      </PopoverTrigger>
      )}
      <PopoverContent
        align="start"
        className="w-[316px] p-2"
        aria-label={children === undefined ? label : t('glyphPicker.title')}
      >
        <input
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeName ? `${listId}-${activeName}` : undefined}
          aria-label={t('glyphPicker.searchPlaceholder')}
          placeholder={t('glyphPicker.searchPlaceholder')}
          value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          autoFocus
          className="h-control w-full rounded-sm bg-[var(--fill-hover)] px-2.5 text-label text-foreground placeholder:text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        />
        <p aria-live="polite" className="sr-only">
          {matches.length === 0 ? t('glyphPicker.noResults') : t('glyphPicker.resultCount', { count: matches.length })}
        </p>
        {matches.length === 0 ? (
          <p className="px-1 py-6 text-center text-label-sm text-secondary">{t('glyphPicker.noResults')}</p>
        ) : (
          <div
            id={listId}
            role="listbox"
            aria-label={t('glyphPicker.gridLabel')}
            className="mt-2 grid max-h-64 grid-cols-8 gap-0.5 overflow-y-auto"
          >
            {matches.map((name, index) => {
              const isActive = index === active
              const isCurrent = name === current
              return (
                <div
                  key={name}
                  id={`${listId}-${name}`}
                  role="option"
                  aria-selected={isCurrent}
                  aria-label={glyphDisplayName(name)}
                  title={glyphDisplayName(name)}
                  onMouseEnter={() => setActive(index)}
                  // Keep focus in the search field; the click still picks
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => void pick(`glyph:${name}`)}
                  className={cn(
                    'flex size-9 cursor-pointer items-center justify-center rounded-sm text-foreground',
                    isActive && 'bg-[var(--fill-hover)] ring-2 ring-inset ring-[var(--accent)]',
                    // The current glyph is marked by a frame as well as the fill, never by colour alone
                    isCurrent && 'bg-[var(--fill-pressed)] outline outline-1 outline-[var(--border-strong)]',
                  )}
                >
                  <Glyph name={name} size={20} />
                </div>
              )
            })}
          </div>
        )}
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-subtle pt-2">
          <span className="truncate text-label-sm text-secondary" aria-hidden="true">
            {activeName ? glyphDisplayName(activeName) : ''}
          </span>
          <button
            type="button"
            disabled={saving || value === undefined}
            onClick={() => void pick(null)}
            className="shrink-0 rounded-sm px-2 py-1 text-label-sm text-foreground hover:bg-[var(--fill-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:text-tertiary disabled:hover:bg-transparent"
          >
            {t('glyphPicker.useDefault')}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
