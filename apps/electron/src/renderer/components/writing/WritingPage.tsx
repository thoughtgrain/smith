/**
 * Newt's detail column: the open draft or a day's note. The writing column itself arrives in
 * step 3 (docs/newt/view-plan.md); until then, an empty state that says what to pick.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { DetailEmptyState } from '../app-shell/DetailEmptyState'
import type { WritingNavigationState } from '../../../shared/types'

export interface WritingPageProps {
  navState: WritingNavigationState
}

export function WritingPage({ navState }: WritingPageProps) {
  const { t } = useTranslation()
  const details = navState.details
  if (!details) {
    return <DetailEmptyState message={t(navState.section === 'today' || navState.section === 'daily' ? 'writing.emptyDay' : 'writing.emptyDraft')} />
  }
  // Step 3 replaces this with the writing column; for now the selection is shown as plain text
  const name = details.type === 'draft' ? details.path.split('/').pop() ?? details.path : details.date
  return (
    <div className="flex h-full items-center justify-center p-6 text-center">
      <h1 className="text-display text-foreground text-balance">{name}</h1>
    </div>
  )
}
