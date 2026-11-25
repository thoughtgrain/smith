/**
 * Newt's middle column: the month on Today, a list of drafts everywhere else
 * (docs/newt/view-plan.md, steps 3 and 4). Until the writing library is connected (step 2) it
 * says so, in the same empty screen the other lists use.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { cn } from '@/lib/utils'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import type { WritingNavigationState } from '../../../shared/types'
import { writingSectionInfo } from './sections'

export interface WritingNavigatorProps {
  navState: WritingNavigationState
  className?: string
}

export function WritingNavigator({ navState, className }: WritingNavigatorProps) {
  const { t } = useTranslation()
  const info = writingSectionInfo(navState.section)
  return (
    <div className={cn('flex flex-col flex-1 min-h-0', className)}>
      <EntityListEmptyScreen
        icon={<Glyph name={info.glyph} size={20} />}
        title={t(info.labelKey)}
        description={t('writing.libraryPending')}
      />
    </div>
  )
}
