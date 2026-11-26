/**
 * The style note for a draft (writing-focus.md, "Style notes"): a short voice note that goes with
 * every request on it, quick actions and the Margin alike. Without one, the library's default goes
 * (Settings → Writing), seeded from my own rules. Kept in the draft's sidecar, never in the file.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface StyleNoteButtonProps {
  /** This draft's own note, or null when it uses the default */
  note: string | null
  defaultNote: string | null
  onSave(note: string | null): void
}

export function StyleNoteButton({ note, defaultNote, onSave }: StyleNoteButtonProps) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  const [text, setText] = React.useState(note ?? '')
  const id = React.useId()
  React.useEffect(() => { if (open) setText(note ?? '') }, [open, note])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn('inline-flex h-control shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-transparent px-2 text-label text-foreground state-overlay', note && 'bg-foreground/[0.06]')}
        >
          <Glyph name="pen" size={14} />
          {t('writing.style.button')}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] p-3">
        <form onSubmit={e => { e.preventDefault(); onSave(text.trim() || null); setOpen(false) }} className="flex flex-col gap-2">
          <label htmlFor={id} className="text-label font-medium text-foreground">{t('writing.style.label')}</label>
          <textarea
            id={id}
            autoFocus
            rows={4}
            maxLength={1000}
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={defaultNote ?? ''}
            className="resize-none rounded-sm bg-[var(--fill-hover)] px-2.5 py-2 text-label text-foreground placeholder:text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          />
          <p className="text-caption text-tertiary">{note ? t('writing.style.ownHint') : t('writing.style.defaultHint')}</p>
          <div className="flex justify-end gap-2">
            {note && (
              <button type="button" onClick={() => { onSave(null); setOpen(false) }} className="mr-auto h-control rounded-md px-2.5 text-label state-overlay">
                {t('writing.style.useDefault')}
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)} className="h-control rounded-md px-2.5 text-label state-overlay">{t('common.cancel')}</button>
            <button type="submit" className="h-control rounded-md bg-raised px-2.5 text-label font-medium shadow-elev-1 state-overlay">{t('writing.prompt.save')}</button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
