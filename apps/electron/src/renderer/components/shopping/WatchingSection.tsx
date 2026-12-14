/**
 * Watching: frozen pickers as a board, one card per watch, like Feed's topics. Each product is a
 * table row with its price now, the change since it was frozen (an arrow glyph and the amount,
 * never color alone), a sparkline of its history with the same history in words, and how the
 * last check went. Product names link to the store's own page, opened in the browser.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import { priceChange } from '@craft-agent/shared/shopping/data'
import type { ShoppingOverview, ShoppingPageSummary, ShoppingProduct, WatchedPrice } from '@craft-agent/shared/shopping/types'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import { cn } from '@/lib/utils'
import { errorText, money } from './useShopping'

export function WatchingSection({ workspaceId, overview }: { workspaceId: string; overview: ShoppingOverview | null }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  if (!overview) return <p role="status" className="px-gutter py-4 text-label text-tertiary">{t('shopping.loading')}</p>
  if (overview.watches.length === 0) {
    return (
      <EntityListEmptyScreen icon={<Glyph name="eye" />} title={t('shopping.watching.emptyTitle')} description={t('shopping.watching.emptyDescription')}>
        <Button type="button" variant="secondary" onClick={() => navigate(routes.view.shopping({ type: 'section', section: 'pickers' }))}>{t('shopping.watching.toPickers')}</Button>
      </EntityListEmptyScreen>
    )
  }
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-gutter pb-10 pt-2">
      {overview.watches.map(w => <WatchCard key={w.slug} workspaceId={workspaceId} watch={w} />)}
    </div>
  )
}

export function WatchActions({ workspaceId, watch }: { workspaceId: string; watch: ShoppingPageSummary }) {
  const { t } = useTranslation()
  const [checking, setChecking] = React.useState(false)
  const checkedAt = watch.data.watch?.lastCheckedAt

  // A check ends with pages:changed; when the last check time moves, it's done
  React.useEffect(() => { setChecking(false) }, [checkedAt])

  const recheck = async () => {
    setChecking(true)
    try {
      const r = await window.electronAPI.recheckShoppingWatch(workspaceId, watch.slug)
      if (r.started) toast(t('shopping.watching.checking', { name: watch.name }), { description: t('shopping.watching.checkingHint') })
    } catch (err) {
      setChecking(false)
      toast.error(t('shopping.watching.checkFailed'), { description: errorText(err) })
    }
  }
  const unfreeze = async () => {
    try {
      await window.electronAPI.unfreezeShoppingWatch(workspaceId, watch.slug)
      toast(t('shopping.watching.stopped', { name: watch.name }), { description: t('shopping.watching.stoppedHint') })
    } catch (err) {
      toast.error(t('shopping.watching.stopFailed'), { description: errorText(err) })
    }
  }
  return (
    <div className="flex flex-wrap gap-1">
      <Button type="button" size="sm" variant="secondary" onClick={recheck} disabled={checking} aria-label={t('shopping.watching.checkNamed', { name: watch.name })}>
        <Glyph name={checking ? 'spinner' : 'sync'} className={cn('size-3.5', checking && 'motion-safe:animate-spin')} />
        {checking ? t('shopping.watching.checkingShort') : t('shopping.watching.check')}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={unfreeze} aria-label={t('shopping.watching.stopNamed', { name: watch.name })}>
        <Glyph name="eye-off" className="size-3.5" /> {t('shopping.watching.stop')}
      </Button>
    </div>
  )
}

function WatchCard({ workspaceId, watch }: { workspaceId: string; watch: ShoppingPageSummary }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const w = watch.data.watch!
  const when = (iso?: string) => (iso ? new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : null)
  const headingId = `watch-${watch.slug}`
  const last = when(w.lastCheckedAt)

  return (
    <section aria-labelledby={headingId} className="rounded-lg bg-raised p-4 shadow-elev-1">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="text-label-lg font-semibold">
            <a
              href={`#${routes.view.shopping({ type: 'page', slug: watch.slug })}`}
              onClick={e => { e.preventDefault(); navigate(routes.view.shopping({ type: 'page', slug: watch.slug })) }}
              className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
            >
              {watch.name}
            </a>
          </h2>
          <p className="mt-0.5 text-caption text-secondary">
            {t(`shopping.schedule.${w.schedule}`)} · {t('shopping.watching.since', { when: when(w.frozenAt) })}
            {' · '}{last ? t('shopping.watching.lastChecked', { when: last }) : t('shopping.watching.notChecked')}
          </p>
        </div>
        <WatchActions workspaceId={workspaceId} watch={watch} />
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-label">
          <caption className="sr-only">{t('shopping.watching.tableCaption', { name: watch.name })}</caption>
          <thead>
            <tr className="text-left text-caption text-secondary">
              <th scope="col" className="py-1.5 pr-3 font-medium">{t('shopping.watching.col.product')}</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">{t('shopping.watching.col.now')}</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">{t('shopping.watching.col.change')}</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">{t('shopping.watching.col.history')}</th>
              <th scope="col" className="py-1.5 font-medium">{t('shopping.watching.col.check')}</th>
            </tr>
          </thead>
          <tbody>
            {watch.data.products.map(p => (
              <ProductRow key={p.id} product={p} price={w.prices[p.id]} history={watch.history[p.id] ?? []} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ProductRow({ product: p, price: w, history }: { product: ShoppingProduct; price?: WatchedPrice; history: { t: number; v: number }[] }) {
  const { t, i18n } = useTranslation()
  const now = money(w?.lastPrice ?? p.price, p.currency, i18n.language)
  const change = priceChange(w)
  const fmt = (n: number) => money(Math.abs(n), p.currency, i18n.language)

  return (
    <tr className="border-t border-separator align-top">
      <th scope="row" className="py-2 pr-3 text-left font-normal">
        <a
          href={p.url}
          onClick={e => { e.preventDefault(); void window.electronAPI.openUrl(p.url) }}
          className="font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
        >
          {p.title}
          <span className="sr-only"> {t('shopping.opensInBrowser')}</span>
        </a>
        <span className="block text-caption text-secondary">{p.store}</span>
      </th>
      <td className="py-2 pr-3 tabular-nums">{now ?? <span className="text-tertiary">{t('shopping.noPrice')}</span>}</td>
      <td className="py-2 pr-3 tabular-nums">
        {!change ? (
          <span className="text-tertiary">{t('shopping.watching.noChange')}</span>
        ) : change.amount === 0 ? (
          <span className="inline-flex items-center gap-1 text-secondary"><Glyph name="minus" className="size-3" />{t('shopping.watching.same')}</span>
        ) : (
          <span className={cn('inline-flex items-center gap-1 font-medium', change.amount < 0 ? 'text-success' : 'text-destructive')}>
            <Glyph name={change.amount < 0 ? 'arrow-down' : 'arrow-up'} className="size-3" />
            {change.amount < 0
              ? t('shopping.watching.down', { amount: fmt(change.amount), percent: Math.abs(change.percent) })
              : t('shopping.watching.up', { amount: fmt(change.amount), percent: Math.abs(change.percent) })}
          </span>
        )}
      </td>
      <td className="py-2 pr-3"><History points={history} currency={p.currency} /></td>
      <td className="py-2 text-caption">
        <CheckState state={w?.state ?? 'pending'} inStock={w?.inStock} />
      </td>
    </tr>
  )
}

/** A small line of the price over time, with the same facts in words beside it */
function History({ points, currency }: { points: { t: number; v: number }[]; currency: string }) {
  const { t, i18n } = useTranslation()
  if (points.length < 2) return <span className="text-caption text-tertiary">{t('shopping.watching.historyShort', { count: points.length })}</span>
  const vs = points.map(p => p.v)
  const lo = Math.min(...vs)
  const hi = Math.max(...vs)
  const W = 96
  const H = 24
  const x = (i: number) => (i / (points.length - 1)) * (W - 4) + 2
  const y = (v: number) => (hi === lo ? H / 2 : H - 3 - ((v - lo) / (hi - lo)) * (H - 6))
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('')
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="text-accent">
        <path d={d} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(points.length - 1)} cy={y(vs[vs.length - 1]!)} r={2} fill="currentColor" />
      </svg>
      <span className="text-caption text-secondary">
        {t('shopping.watching.historyRange', { count: points.length, low: money(lo, currency, i18n.language), high: money(hi, currency, i18n.language) })}
      </span>
    </span>
  )
}

function CheckState({ state, inStock }: { state: WatchedPrice['state']; inStock?: boolean }) {
  const { t } = useTranslation()
  const glyph = state === 'ok' ? 'check' : state === 'pending' ? 'waiting' : state === 'gone' ? 'x-circle' : 'warning'
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className={cn('inline-flex items-center gap-1', state === 'ok' ? 'text-secondary' : state === 'pending' ? 'text-tertiary' : 'text-info')}>
        <Glyph name={glyph} className="size-3" />
        {t(`shopping.state.${state}`)}
      </span>
      {inStock === false && <span className="text-info">{t('shopping.outOfStock')}</span>}
    </span>
  )
}
