/**
 * The font picker: a combobox over the fonts installed on this Mac, each shown in itself.
 *
 * The list comes from Chromium's Local Font Access API (`queryLocalFonts`), which reads the
 * system's fonts on the device; nothing is fetched. It needs a user gesture the first time, so
 * the list loads when the field is first focused or opened, and falls back to a short built-in
 * list where the API isn't there (the web UI in another browser, or a refusal).
 *
 * Keyboard: type to filter, arrows move through the matches, Enter picks, Escape closes and keeps
 * what was there. Typing a family that isn't installed and pressing Enter still sets it, the way
 * the old free-text field did, so a drawing made elsewhere keeps its font name.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export const FALLBACK_FONTS = ['Helvetica Neue', 'Avenir Next', 'Georgia', 'Iowan Old Style', 'Charter', 'Menlo', 'SF Pro Text', 'Gill Sans', 'Futura', 'Baskerville', 'Palatino', 'Optima']

type FontData = { family: string }
declare global {
  interface Window { queryLocalFonts?: () => Promise<FontData[]> }
}

let installed: string[] | null = null
let loading: Promise<string[]> | null = null

/** The installed families, sorted, once per app run; the fallback list if they can't be read */
function loadFonts(): Promise<string[]> {
  if (installed) return Promise.resolve(installed)
  if (!loading) {
    loading = (async () => {
      try {
        if (!window.queryLocalFonts) throw new Error('unavailable')
        const fonts = await window.queryLocalFonts()
        // Hidden system families start with a dot; they're not for picking
        const families = [...new Set(fonts.map(f => f.family).filter(f => f && !f.startsWith('.')))].sort((a, b) => a.localeCompare(b))
        installed = families.length ? families : FALLBACK_FONTS
      } catch {
        installed = [...FALLBACK_FONTS].sort((a, b) => a.localeCompare(b))
      }
      return installed
    })()
  }
  return loading
}

const MAX_SHOWN = 200

export function FontPicker({ value, onChange, label }: { value: string; onChange: (family: string) => void; label: string }) {
  const { t } = useTranslation()
  const [fonts, setFonts] = React.useState<string[]>(installed ?? FALLBACK_FONTS)
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState(value)
  const [active, setActive] = React.useState(0)
  const listId = React.useId()
  const listRef = React.useRef<HTMLUListElement>(null)
  React.useEffect(() => { if (!open) setQuery(value) }, [value, open])

  const filter = query.trim().toLowerCase()
  // While the field still shows the current font, list everything; once typing starts, filter
  const matches = React.useMemo(() => {
    const all = filter && query !== value ? fonts.filter(f => f.toLowerCase().includes(filter)) : fonts
    // Names that start with what was typed come first
    return filter && query !== value ? [...all.filter(f => f.toLowerCase().startsWith(filter)), ...all.filter(f => !f.toLowerCase().startsWith(filter))] : all
  }, [fonts, filter, query, value])
  const shown = matches.slice(0, MAX_SHOWN)

  const openList = () => {
    setOpen(true)
    void loadFonts().then(setFonts)
    const at = fonts.indexOf(value)
    setActive(at >= 0 ? at : 0)
  }
  const pick = (family: string) => {
    const f = family.trim().slice(0, 200)
    setOpen(false)
    if (f && f !== value) onChange(f)
    else setQuery(value)
  }
  React.useEffect(() => {
    if (open) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  return (
    <div className="relative min-w-0">
      <Input
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        value={query}
        onFocus={openList}
        onClick={() => { if (!open) openList() }}
        onChange={e => { setQuery(e.target.value); setActive(0); if (!open) setOpen(true) }}
        onBlur={() => { if (open) pick(query) }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); else setActive(a => Math.min(shown.length - 1, a + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)) }
          else if (e.key === 'Enter') { e.preventDefault(); pick(open && shown[active] && query !== value ? shown[active]! : query) }
          else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); setQuery(value) }
        }}
        style={{ fontFamily: `"${value}", sans-serif` }}
        className="h-control text-label-sm"
      />
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={t('draw.font.list')}
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-md border border-subtle bg-background py-1 shadow-elev-3"
        >
          {shown.length === 0 && <li role="presentation" className="px-2 py-1.5 text-caption text-tertiary">{t('draw.font.noMatch')}</li>}
          {shown.map((f, i) => (
            <li
              key={f}
              id={`${listId}-${i}`}
              data-index={i}
              role="option"
              aria-selected={f === value}
              // Keep focus in the field so typing carries on
              onMouseDown={e => { e.preventDefault(); pick(f) }}
              onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-default items-center justify-between gap-2 px-2 py-1.5 text-label-sm', i === active && 'bg-fill-hover', f === value && 'font-semibold')}
            >
              <span className="truncate" style={{ fontFamily: `"${f}", sans-serif` }}>{f}</span>
              {f === value && <Glyph name="check" className="size-3.5 shrink-0 text-tertiary" />}
            </li>
          ))}
          {matches.length > MAX_SHOWN && (
            <li role="presentation" className="px-2 py-1.5 text-caption text-tertiary">{t('draw.font.more', { count: matches.length - MAX_SHOWN })}</li>
          )}
        </ul>
      )}
    </div>
  )
}
