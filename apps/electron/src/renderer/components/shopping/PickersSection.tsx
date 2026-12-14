/**
 * Pickers: the decision views the agent built (pages with a `shopping` value). Each card says what
 * it was for, how many products and their price range, and can be frozen into a price watch.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import type { ShoppingOverview, ShoppingPageSummary, WatchSchedule } from '@craft-agent/shared/shopping/types'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import { errorText, money } from './useShopping'

export function PickersSection({ workspaceId, overview }: { workspaceId: string; overview: ShoppingOverview | null }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  if (!overview) return <p role="status" className="px-gutter py-4 text-label text-tertiary">{t('shopping.loading')}</p>
  if (overview.pickers.length === 0) {
    return (
      <EntityListEmptyScreen icon={<Glyph name="tag" />} title={t('shopping.pickers.emptyTitle')} description={t('shopping.pickers.emptyDescription')}>
        <Button type="button" variant="secondary" onClick={() => navigate(routes.view.shopping())}>{t('shopping.pickers.ask')}</Button>
      </EntityListEmptyScreen>
    )
  }
  return (
    <ul className="mx-auto grid w-full max-w-[1440px] gap-4 px-gutter pb-8 pt-2 sm:grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
      {overview.pickers.map(p => <PickerCard key={p.slug} picker={p} workspaceId={workspaceId} />)}
    </ul>
  )
}

/** Lowest and highest price, in the first product's currency (a picker usually has one) */
function priceRange(p: ShoppingPageSummary, locale: string): string | null {
  const currency = p.data.products[0]?.currency ?? 'USD'
  const prices = p.data.products.filter(x => x.currency === currency && x.price !== null).map(x => x.price!)
  if (!prices.length) return null
  const lo = Math.min(...prices)
  const hi = Math.max(...prices)
  return lo === hi ? money(lo, currency, locale) : `${money(lo, currency, locale)} – ${money(hi, currency, locale)}`
}

/** Watch a picker's prices: how often, then Watch */
export function WatchControls({ workspaceId, picker }: { workspaceId: string; picker: ShoppingPageSummary }) {
  const { t } = useTranslation()
  const [schedule, setSchedule] = React.useState<WatchSchedule>('daily')
  const [busy, setBusy] = React.useState(false)
  const scheduleId = React.useId()

  const watch = async () => {
    setBusy(true)
    try {
      await window.electronAPI.freezeShoppingPicker(workspaceId, picker.slug, schedule)
      toast(t('shopping.pickers.watching', { name: picker.name }), { description: t(`shopping.schedule.${schedule}Hint`) })
    } catch (err) {
      toast.error(t('shopping.pickers.watchFailed'), { description: errorText(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={scheduleId} className="sr-only">{t('shopping.schedule.label')}</label>
      <select
        id={scheduleId}
        value={schedule}
        onChange={e => setSchedule(e.target.value as WatchSchedule)}
        className="field-surface h-8 rounded-md px-2 text-label"
      >
        <option value="daily">{t('shopping.schedule.daily')}</option>
        <option value="weekly">{t('shopping.schedule.weekly')}</option>
      </select>
      <Button type="button" size="sm" variant="secondary" onClick={watch} disabled={busy} aria-label={t('shopping.pickers.watchNamed', { name: picker.name })}>
        <Glyph name="eye" className="size-3.5" /> {t('shopping.pickers.watch')}
      </Button>
    </div>
  )
}

/** One picker; with `workspaceId` it also offers to watch its prices */
export function PickerCard({ picker, workspaceId }: { picker: ShoppingPageSummary; workspaceId?: string }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const open = () => navigate(routes.view.shopping({ type: 'page', slug: picker.slug }))
  const range = priceRange(picker, i18n.language)

  return (
    <li className="flex flex-col rounded-lg bg-raised p-4 shadow-elev-1">
      <h3 className="text-label-lg font-semibold">
        <a
          href={`#${routes.view.shopping({ type: 'page', slug: picker.slug })}`}
          onClick={e => { e.preventDefault(); open() }}
          className="inline-flex min-h-6 max-w-full items-center rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
        >
          {picker.name}
        </a>
      </h3>
      {picker.data.question && <p className="mt-1 line-clamp-2 text-label text-secondary">{picker.data.question}</p>}
      <p className="mt-2 text-caption text-secondary">
        {t('shopping.products', { count: picker.data.products.length })}
        {range ? ` · ${range}` : ''}
      </p>
      <ul className="mt-2 flex flex-col gap-0.5 text-caption text-tertiary" aria-label={t('shopping.pickers.stores')}>
        {[...new Set(picker.data.products.map(p => p.store))].slice(0, 4).map(s => <li key={s} className="truncate">{s}</li>)}
      </ul>
      {workspaceId && <div className="mt-auto pt-4"><WatchControls workspaceId={workspaceId} picker={picker} /></div>}
    </li>
  )
}
