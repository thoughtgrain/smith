/**
 * Shopping's pickers and watches for the open workspace. They're pages, so the list reloads on
 * `pages:changed` (a picker made, a freeze, a price check finishing) rather than a channel of its own.
 */

import * as React from 'react'
import type { ShoppingOverview, ShoppingJobEvent } from '@craft-agent/shared/shopping/types'

export function useShoppingOverview(workspaceId: string) {
  const [overview, setOverview] = React.useState<ShoppingOverview | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const reload = React.useCallback(() => {
    window.electronAPI.listShopping(workspaceId)
      .then(o => { setOverview(o); setError(null) })
      .catch(err => setError(err instanceof Error ? err.message : String(err)))
  }, [workspaceId])

  React.useEffect(() => {
    reload()
    return window.electronAPI.onPagesChanged(ws => { if (ws === workspaceId) reload() })
  }, [workspaceId, reload])

  return { overview, error, reload }
}

/** Calls back when one of this workspace's background jobs ends */
export function useShoppingJobs(workspaceId: string, onEnd: (event: ShoppingJobEvent) => void) {
  const latest = React.useRef(onEnd)
  latest.current = onEnd
  React.useEffect(() => window.electronAPI.onShoppingJob(e => { if (e.workspaceId === workspaceId) latest.current(e) }), [workspaceId])
}

/** Money in the reader's own format: $1,299.00, 1.299,00 €… */
export function money(amount: number | null, currency: string, locale: string): string | null {
  if (amount === null) return null
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))
