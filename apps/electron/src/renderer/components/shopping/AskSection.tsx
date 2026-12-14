/**
 * Ask: what I'm looking for, in my own words. It starts a chat with the shopping-find skill, which
 * searches, keeps a short list and builds a picker; the picker then shows up under Pickers.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import type { ShoppingOverview } from '@craft-agent/shared/shopping/types'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { PickerCard } from './PickersSection'

export function AskSection({ overview }: { overview: ShoppingOverview | null }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [text, setText] = React.useState('')
  const hintId = React.useId()

  const ask = (e: React.FormEvent) => {
    e.preventDefault()
    const q = text.trim()
    if (!q) return
    navigate(routes.action.newSession({ input: `[skill:shopping-find] ${q}`, name: q.slice(0, 80), send: true }))
  }

  const recent = overview?.pickers.slice(0, 3) ?? []

  return (
    <div className="mx-auto w-full max-w-[880px] px-gutter pb-10 pt-6">
      <form onSubmit={ask} className="flex flex-col gap-3">
        <label htmlFor="shopping-ask" className="text-heading-sm font-semibold">{t('shopping.ask.label')}</label>
        <textarea
          id="shopping-ask"
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ask(e) }}
          rows={3}
          aria-describedby={hintId}
          placeholder={t('shopping.ask.placeholder')}
          className="field-surface w-full resize-y rounded-md px-3 py-2 text-base leading-relaxed md:text-label-lg"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id={hintId} className="max-w-[60ch] text-caption text-secondary">{t('shopping.ask.hint')}</p>
          <Button type="submit" disabled={!text.trim()}>
            <Glyph name="search" className="size-4" /> {t('shopping.ask.submit')}
          </Button>
        </div>
      </form>

      {recent.length > 0 && (
        <section aria-labelledby="shopping-recent" className="mt-10">
          <h2 id="shopping-recent" className="mb-3 text-label-lg font-semibold">{t('shopping.ask.recent')}</h2>
          <ul className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
            {recent.map(p => <PickerCard key={p.slug} picker={p} />)}
          </ul>
        </section>
      )}
    </div>
  )
}
