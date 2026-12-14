/**
 * One picker or watch at full size: Shopping's own bar (back, and watch or stop watching) over the
 * page itself, rendered by Pages' own view so leases, grants and live data work the usual way.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { PageView } from '../pages/PageView'
import { WatchControls } from './PickersSection'
import { WatchActions } from './WatchingSection'
import type { useShoppingOverview } from './useShopping'

export function ShoppingPageDetail({ workspaceId, slug, data }: { workspaceId: string; slug: string; data: ReturnType<typeof useShoppingOverview> }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const watch = data.overview?.watches.find(w => w.slug === slug)
  const picker = data.overview?.pickers.find(p => p.slug === slug)
  const section = watch ? 'watching' : 'pickers'

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-separator px-gutter py-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => navigate(routes.view.shopping({ type: 'section', section }))}>
          <Glyph name="arrow-left" className="size-3.5" /> {watch ? t('shopping.tab.watching') : t('shopping.tab.pickers')}
        </Button>
        {watch && <WatchActions workspaceId={workspaceId} watch={watch} />}
        {picker && <WatchControls workspaceId={workspaceId} picker={picker} />}
      </div>
      <div className="min-h-0 flex-1">
        <PageView pageSlug={slug} />
      </div>
    </div>
  )
}
