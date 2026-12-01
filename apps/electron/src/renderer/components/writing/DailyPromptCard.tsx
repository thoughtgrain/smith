/**
 * The daily prompt card, above a day's note (the Today board): one question to write about,
 * written by the local writing model from the last week of notes. It's in mark blue with a frame
 * and a label, so it never reads as part of the note, and it never goes into the file.
 *
 * Customize says what prompts should be about; Another asks for a new one; Hide puts it away for
 * the day (a small button brings it back). With no local model, the card says so and links to
 * Settings → AI: the notes are only ever read on this machine.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import type { DailyPromptResult } from '@craft-agent/shared/writing/types'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useNavigation } from '@/contexts/NavigationContext'
import { cn } from '@/lib/utils'
import { routes } from '../../../shared/routes'

type Loaded = DailyPromptResult | { state: 'loading'; day: string }

export interface DailyPromptCardProps {
  day: string
  /** For the playground: a fixed result instead of asking the model */
  fixed?: DailyPromptResult
  className?: string
}

const ICON_BUTTON = 'inline-flex size-control-sm items-center justify-center rounded-sm text-[var(--mark-text)] state-overlay disabled:opacity-50'

export function DailyPromptCard({ day, fixed, className }: DailyPromptCardProps) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [result, setResult] = React.useState<Loaded>(fixed ?? { state: 'loading', day })
  const [customizeOpen, setCustomizeOpen] = React.useState(false)
  const [instructions, setInstructions] = React.useState('')

  // Which load is current, so a slow answer for an older day or request is dropped
  const loadId = React.useRef(0)

  const load = React.useCallback(async (refresh = false) => {
    if (fixed) return
    const id = ++loadId.current
    setResult({ state: 'loading', day })
    try {
      const attempt = `${Date.now().toString(36)}-${id}`
      let next = await window.electronAPI.getDailyPrompt(day, { refresh, attempt })
      // 'pending': the model is still writing on the server. Asking again with the same attempt
      // joins that job, or gets its result once it's done.
      while (next.state === 'pending' && id === loadId.current) {
        next = await window.electronAPI.getDailyPrompt(day, { refresh, attempt })
      }
      if (id !== loadId.current) return
      setResult(next)
      setInstructions(next.instructions ?? '')
    } catch (err) {
      if (id !== loadId.current) return
      setResult({ state: 'error', day, message: err instanceof Error ? err.message : String(err) })
    }
  }, [day, fixed])

  React.useEffect(() => {
    if (fixed) setResult(fixed)
    else void load()
  }, [load, fixed])

  const hide = async (hidden: boolean) => {
    if (!fixed) await window.electronAPI.setDailyPrompt(day, { hidden })
    if (hidden) setResult({ state: 'hidden', day })
    else void load(true)
  }

  const saveInstructions = async (text: string | null) => {
    setCustomizeOpen(false)
    if (fixed) return
    await window.electronAPI.setDailyPrompt(day, { instructions: text })
    void load(true)
  }

  if (result.state === 'hidden') {
    return (
      <div className={cn('flex justify-end', className)}>
        <button type="button" onClick={() => void hide(false)} className="inline-flex h-control-sm items-center gap-1 rounded-sm px-1.5 text-caption text-tertiary state-overlay">
          <Glyph name="prompt" size={12} />
          {t('writing.prompt.show')}
        </button>
      </div>
    )
  }

  const busy = result.state === 'loading' || result.state === 'pending'

  return (
    <section
      aria-label={t('writing.prompt.title')}
      aria-busy={busy}
      className={cn(
        // Mark blue: a tint, a frame and a label, never colour alone
        'rounded-lg border border-[color-mix(in_srgb,var(--mark-raw)_35%,transparent)] bg-[color-mix(in_srgb,var(--mark-raw)_10%,transparent)] px-3.5 pb-3 pt-2',
        className,
      )}
    >
      <div className="flex items-center gap-1.5">
        <Glyph name="prompt" size={14} className="text-[var(--mark-text)]" />
        <h2 className="flex-1 text-label-sm font-semibold text-[var(--mark-text)]">{t('writing.prompt.title')}</h2>
        {result.state !== 'noLocalModel' && (
          <>
            <Popover open={customizeOpen} onOpenChange={setCustomizeOpen}>
              <PopoverTrigger asChild>
                <button type="button" className="inline-flex h-control-sm items-center gap-1 rounded-sm px-1.5 text-label-sm text-[var(--mark-text)] state-overlay">
                  <Glyph name="settings" size={12} />
                  {t('writing.prompt.customize')}
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-3">
                <CustomizeForm initial={instructions} onSave={text => { setInstructions(text ?? ''); void saveInstructions(text) }} onCancel={() => setCustomizeOpen(false)} />
              </PopoverContent>
            </Popover>
            <button type="button" aria-label={t('writing.prompt.another')} title={t('writing.prompt.another')} disabled={busy} onClick={() => void load(true)} className={ICON_BUTTON}>
              <Glyph name="reset" size={14} />
            </button>
          </>
        )}
        <button type="button" aria-label={t('writing.prompt.hide')} title={t('writing.prompt.hide')} onClick={() => void hide(true)} className={ICON_BUTTON}>
          <Glyph name="close" size={14} />
        </button>
      </div>

      <div aria-live="polite" className="mt-1.5">
        {busy && <p className="text-[15px] leading-snug text-[var(--mark-text)]">{t('writing.prompt.loading')}</p>}
        {result.state === 'ready' && <p className="text-[17px] leading-snug text-[var(--mark-text)]">{result.text}</p>}
        {result.state === 'error' && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-label text-foreground">{t('writing.prompt.error')}</p>
            <button type="button" onClick={() => void load(true)} className="h-control-sm rounded-sm px-2 text-label-sm font-medium text-[var(--mark-text)] state-overlay">
              {t('writing.prompt.tryAgain')}
            </button>
          </div>
        )}
        {result.state === 'noLocalModel' && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="flex-1 text-label text-foreground">{t('writing.prompt.noLocalModel')}</p>
            <button type="button" onClick={() => navigate(routes.view.settings('ai'))} className="h-control-sm rounded-sm px-2 text-label-sm font-medium text-[var(--mark-text)] state-overlay">
              {t('writing.prompt.openAiSettings')}
            </button>
          </div>
        )}
      </div>

      {result.state === 'ready' && (
        <p className="mt-2 text-caption text-tertiary">
          <span title={result.model || undefined}>{t('writing.prompt.footnote')}</span>
        </p>
      )}
      {result.state === 'error' && <p className="mt-1 text-caption text-tertiary">{result.message}</p>}
    </section>
  )
}

function CustomizeForm({ initial, onSave, onCancel }: { initial: string; onSave(text: string | null): void; onCancel(): void }) {
  const { t } = useTranslation()
  const [text, setText] = React.useState(initial)
  const id = React.useId()
  return (
    <form onSubmit={event => { event.preventDefault(); onSave(text.trim() || null) }} className="flex flex-col gap-2">
      <label htmlFor={id} className="text-label font-medium text-foreground">{t('writing.prompt.customizeLabel')}</label>
      <textarea
        id={id}
        autoFocus
        rows={3}
        maxLength={400}
        value={text}
        onChange={event => setText(event.target.value)}
        placeholder={t('writing.prompt.customizePlaceholder')}
        className="resize-none rounded-sm bg-[var(--fill-hover)] px-2.5 py-2 text-label text-foreground placeholder:text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      />
      <p className="text-caption text-tertiary">{t('writing.prompt.customizeHint')}</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-control rounded-md px-2.5 text-label state-overlay">{t('common.cancel')}</button>
        <button type="submit" className="h-control rounded-md bg-raised px-2.5 text-label font-medium shadow-elev-1 state-overlay">{t('writing.prompt.save')}</button>
      </div>
    </form>
  )
}
