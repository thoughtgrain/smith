/**
 * The style note for a draft (writing-focus.md, "Style notes"): a short voice note that goes with
 * every request on it, quick actions and the Margin alike. Without one, the library's default goes
 * (Settings → Writing), seeded from my own rules. Kept in the draft's sidecar, never in the file.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'

export interface StyleNotePopoverProps {
  /** This draft's own note, or null when it uses the default */
  note: string | null
  defaultNote: string | null
  onSave(note: string | null): void
  /** Opened from Writing's More menu, so the caller holds the open state */
  open: boolean
  onOpenChange(open: boolean): void
  /** What the popover hangs from (the More button) */
  children: React.ReactNode
  /** Where focus goes back to when it closes (the More button), since an anchor isn't a trigger */
  returnFocusRef?: React.RefObject<HTMLElement | null>
}

export function StyleNotePopover({ note, defaultNote, onSave, open, onOpenChange: setOpen, children, returnFocusRef }: StyleNotePopoverProps) {
  const { t } = useTranslation()
  const [text, setText] = React.useState(note ?? '')
  const id = React.useId()
  React.useEffect(() => { if (open) setText(note ?? '') }, [open, note])
  // Opened from a menu: the menu closing moves focus once, which isn't the person leaving the
  // note. Ignore focus-outside for that first moment; Escape, Cancel and clicks outside still close.
  const openedAt = React.useRef(0)
  React.useEffect(() => { if (open) openedAt.current = Date.now() }, [open])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent
        align="end"
        className="w-[340px] p-3"
        onFocusOutside={e => { if (Date.now() - openedAt.current < 400) e.preventDefault() }}
        onOpenAutoFocus={e => { e.preventDefault(); document.getElementById(id)?.focus() }}
        onCloseAutoFocus={e => { if (returnFocusRef?.current) { e.preventDefault(); returnFocusRef.current.focus() } }}
      >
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
