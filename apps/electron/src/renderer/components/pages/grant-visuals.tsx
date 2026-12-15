/**
 * Shared helpers for grant rows (approval dialog + management surfaces):
 * kind icon, human-readable action label, lifecycle status, and the removal
 * hook. Keeping the phrasing in one place means "what was approved" reads
 * identically in the approval prompt, the Approved-actions list, and the
 * Share dialog's publish-blocked notice.
 */

import * as React from 'react'
import { Eye, Globe2, ShieldAlert, TerminalSquare, type LucideIcon } from 'lucide-react'
import { useAtomValue } from 'jotai'
import { projectsAtom } from '@/atoms/projects'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import type { PageActionDescriptor, PageActionGrant } from '@craft-agent/shared/pages/types'
import { isPageGrantUsable } from '@craft-agent/shared/pages/types'
import { formatShortAge } from '@/utils/session'

type Translate = (key: string, opts?: Record<string, unknown>) => string

export function grantKindIcon(kind: PageActionDescriptor['kind']): LucideIcon {
  if (kind === 'script') return ShieldAlert
  if (kind === 'mcp') return TerminalSquare
  if (kind === 'smith') return Eye
  return Globe2
}

const SMITH_ACTION_KEYS = {
  chats: 'pages.grants.smith.chats',
  transcripts: 'pages.grants.smith.transcripts',
  drafts: 'pages.grants.smith.drafts',
  drawings: 'pages.grants.smith.drawings',
  feed: 'pages.grants.smith.feed',
  projects: 'pages.grants.smith.projects',
} as const

/**
 * One phrasing for "what this approval allows", shared by every grant surface.
 * `projectName` turns a project id into its name for project-scoped Smith reads.
 */
export function describeGrantAction(action: PageActionDescriptor, t: Translate, projectName?: (id: string) => string | undefined): string {
  if (action.kind === 'smith') {
    const what = t(SMITH_ACTION_KEYS[action.dataset])
    if (!action.projectId) return what
    return t('pages.grants.smith.inProject', { what, project: projectName?.(action.projectId) ?? action.projectId })
  }
  if (action.kind === 'mcp') {
    return t('pages.grants.mcpAction', { tool: action.toolName, source: action.sourceSlug })
  }
  if (action.kind === 'script') {
    return t('pages.grants.scriptAction', { script: action.script })
  }
  return t('pages.grants.apiAction', {
    method: action.method,
    path: action.pathPattern,
    source: action.sourceSlug,
  })
}

/** describeGrantAction with project names from the loaded projects */
export function useDescribeGrant(): (action: PageActionDescriptor) => string {
  const { t } = useTranslation()
  const projects = useAtomValue(projectsAtom)
  return React.useCallback(
    (action: PageActionDescriptor) => describeGrantAction(action, t, id => projects.find(p => p.config.id === id)?.config.name),
    [t, projects],
  )
}

/** Lifecycle status of a persisted grant relative to the page's current content. */
export function describeGrantStatus(
  grant: Pick<PageActionGrant, 'contentDigest' | 'expiresAt'>,
  contentDigest: string | undefined,
  t: Translate,
): { label: string; usable: boolean } {
  const now = Date.now()
  if (isPageGrantUsable(grant, contentDigest, now)) {
    return { label: t('pages.grants.statusExpires', { when: formatShortAge(grant.expiresAt) }), usable: true }
  }
  if (grant.expiresAt <= now) {
    return { label: t('pages.grants.statusExpired'), usable: false }
  }
  return { label: t('pages.grants.statusStale'), usable: false }
}

/**
 * Grant removal with per-row busy state. The caller does NOT update any list
 * itself — revocation rewrites page.json, and the pages:changed broadcast
 * refreshes the pages atom, which flows back down as props.
 */
export function useGrantRemoval(workspaceId: string, pageSlug: string): {
  busyGrantId: string | null
  removeGrant: (grantId: string) => Promise<void>
} {
  const { t } = useTranslation()
  const [busyGrantId, setBusyGrantId] = React.useState<string | null>(null)

  const removeGrant = React.useCallback(async (grantId: string) => {
    setBusyGrantId(grantId)
    try {
      await window.electronAPI.revokePageGrant(workspaceId, pageSlug, grantId)
    } catch (err) {
      toast.error(t('toast.pageGrantRemoveFailed'), {
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBusyGrantId(null)
    }
  }, [workspaceId, pageSlug, t])

  return { busyGrantId, removeGrant }
}
