/**
 * Shopping (docs/shopping/plan.md): Ask for something, the pickers the agent built, the watch
 * board, and the Quince outfit maker. One full-width view with its sections as a nav of links (so
 * each has its own route, and Back works), and a picker or watch opens here at full size.
 *
 * Buying is never part of it: every product links out to the store's own page.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { useAppShellContext } from '@/context/AppShellContext'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { cn } from '@/lib/utils'
import type { ShoppingNavigationState, ShoppingSection } from '../../../shared/types'
import { AskSection } from './AskSection'
import { PickersSection } from './PickersSection'
import { WatchingSection } from './WatchingSection'
import { QuinceSection } from './QuinceSection'
import { ShoppingPageDetail } from './ShoppingPageDetail'
import { useShoppingOverview } from './useShopping'

type Tab = 'ask' | ShoppingSection

export function ShoppingPage({ navState }: { navState: ShoppingNavigationState }) {
  const { activeWorkspaceId } = useAppShellContext()
  if (!activeWorkspaceId) return null
  return <Shopping workspaceId={activeWorkspaceId} navState={navState} />
}

function Shopping({ workspaceId, navState }: { workspaceId: string; navState: ShoppingNavigationState }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const data = useShoppingOverview(workspaceId)
  const details = navState.details

  if (details?.type === 'page') return <ShoppingPageDetail workspaceId={workspaceId} slug={details.slug} data={data} />

  const tab: Tab = details?.type === 'section' ? details.section : 'ask'
  const tabs: { id: Tab; label: string; glyph: 'search' | 'tag' | 'eye' | 'bag'; count?: number }[] = [
    { id: 'ask', label: t('shopping.tab.ask'), glyph: 'search' },
    { id: 'pickers', label: t('shopping.tab.pickers'), glyph: 'tag', count: data.overview?.pickers.length },
    { id: 'watching', label: t('shopping.tab.watching'), glyph: 'eye', count: data.overview?.watches.length },
    { id: 'quince', label: t('shopping.tab.quince'), glyph: 'bag' },
  ]
  const go = (id: Tab) => navigate(routes.view.shopping(id === 'ask' ? null : { type: 'section', section: id }))

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-2 px-gutter pb-2 pt-3">
        <h1 className="text-heading-sm font-semibold">{t('sidebar.shopping')}</h1>
        <nav aria-label={t('shopping.sections')}>
          <ul className="flex flex-wrap gap-1">
            {tabs.map(x => (
              <li key={x.id}>
                <a
                  href={`#${routes.view.shopping(x.id === 'ask' ? null : { type: 'section', section: x.id })}`}
                  aria-current={tab === x.id ? 'page' : undefined}
                  onClick={e => { e.preventDefault(); go(x.id) }}
                  className={cn(
                    'inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-label outline-none focus-visible:ring-2 focus-visible:ring-focus',
                    // The current section is marked by weight and an underline as well as the fill
                    tab === x.id ? 'bg-fill-selected font-semibold underline decoration-2 underline-offset-[6px]' : 'text-secondary hover:bg-fill-hover hover:text-foreground',
                  )}
                >
                  <Glyph name={x.glyph} className="size-3.5" />
                  {x.label}
                  {x.count ? <span className="text-caption tabular-nums text-tertiary">{x.count}</span> : null}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <section className="min-h-0 flex-1 overflow-y-auto" aria-label={tabs.find(x => x.id === tab)!.label}>
        {data.error && <p role="alert" className="px-gutter py-2 text-label text-destructive">{data.error}</p>}
        {tab === 'ask' && <AskSection overview={data.overview} />}
        {tab === 'pickers' && <PickersSection workspaceId={workspaceId} overview={data.overview} />}
        {tab === 'watching' && <WatchingSection workspaceId={workspaceId} overview={data.overview} />}
        {tab === 'quince' && <QuinceSection workspaceId={workspaceId} />}
      </section>
    </div>
  )
}
