/**
 * Everything Home shows, from the stores the other views already keep: chats (session atoms and
 * pending approvals), Feed's overview, the Writing library, drawings, pages and automations.
 * Nothing here asks a model; Writing and Draw are only read while their module is on.
 */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import type { WritingEntry, WritingLibrary } from '@smith/shared/writing/types'
import type { DrawingSummary } from '@smith/shared/drawings/types'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { pagesAtom } from '@/atoms/pages'
import { automationsAtom } from '@/atoms/automations'
import { useAppShellContext } from '@/context/AppShellContext'
import { useSmithModules } from '@/hooks/useSmithModules'
import { useFeedOverview } from '@/components/feed/useFeed'
import { computeNextRuns } from '@/components/automations/utils'
import { getSessionTitle } from '@/utils/session'
import { collectAttention, wordsToday, type AttentionItem } from './home-attention'
import type { StartEvent } from './start-suggestions'

export type RecentKind = 'chat' | 'draft' | 'drawing' | 'page'

export interface RecentItem {
  kind: RecentKind
  /** Session id, library path, drawing slug or page slug */
  id: string
  title: string
  at: number
  /** Words in a draft */
  words?: number
  excerpt?: string
}

export interface AttentionRow extends AttentionItem {
  title: string
}

export interface HomeData {
  attention: AttentionRow[]
  feedUnread: number | null
  wordsToday: number | null
  nextAutomation: { name: string; at: Date } | null
  recent: RecentItem[]
  /** What you've started and when, for the suggestions under the chat box (start-suggestions.ts) */
  starts: StartEvent[]
}

const RECENT_COUNT = 4

function useWriting(enabled: boolean): WritingLibrary | null {
  const [library, setLibrary] = React.useState<WritingLibrary | null>(null)
  React.useEffect(() => {
    if (!enabled) { setLibrary(null); return }
    let live = true
    const load = () => {
      window.electronAPI.getWritingLibrary()
        .then(lib => { if (live) setLibrary(lib) })
        .catch(() => { if (live) setLibrary(null) })
    }
    load()
    const off = window.electronAPI.onWritingChanged(load)
    return () => { live = false; off() }
  }, [enabled])
  return library
}

function useDrawings(workspaceId: string | null, enabled: boolean): DrawingSummary[] {
  const [drawings, setDrawings] = React.useState<DrawingSummary[]>([])
  React.useEffect(() => {
    if (!enabled || !workspaceId) { setDrawings([]); return }
    let live = true
    window.electronAPI.listDrawings(workspaceId)
      .then(list => { if (live) setDrawings(list) })
      .catch(() => { if (live) setDrawings([]) })
    const off = window.electronAPI.onDrawingsChanged((ws, list) => { if (live && ws === workspaceId) setDrawings(list) })
    return () => { live = false; off() }
  }, [workspaceId, enabled])
  return drawings
}

/** Re-renders once a minute, so "2 minutes ago" and the greeting stay current. */
export function useMinuteClock(): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

export function useHomeData(now: number): HomeData {
  const { activeWorkspaceId, pendingPermissions } = useAppShellContext()
  const modules = useSmithModules()
  const sessions = useAtomValue(sessionMetaMapAtom)
  const pages = useAtomValue(pagesAtom)
  const automations = useAtomValue(automationsAtom)
  const { overview } = useFeedOverview(modules.feed)
  const library = useWriting(modules.writing)
  const drawings = useDrawings(activeWorkspaceId, modules.draw)

  const attention = React.useMemo<AttentionRow[]>(() => {
    const items = collectAttention(sessions.values(), {
      workspaceId: activeWorkspaceId,
      waitingForApproval: id => (pendingPermissions.get(id)?.length ?? 0) > 0,
    })
    return items.map(item => {
      const meta = sessions.get(item.sessionId)
      return { ...item, title: meta ? getSessionTitle(meta) : '' }
    })
  }, [sessions, pendingPermissions, activeWorkspaceId])

  const nextAutomation = React.useMemo(() => {
    let best: { name: string; at: Date } | null = null
    for (const a of automations) {
      if (!a.enabled || !a.cron) continue
      try {
        const [at] = computeNextRuns(a.cron, 1, a.timezone)
        if (at && (!best || at < best.at)) best = { name: a.name, at }
      } catch {
        // an expression croner can't read just has no next run
      }
    }
    return best
    // `now` keeps it moving forward as runs pass
  }, [automations, now]) // eslint-disable-line react-hooks/exhaustive-deps

  const recent = React.useMemo<RecentItem[]>(() => {
    const out: RecentItem[] = []
    for (const meta of sessions.values()) {
      if (activeWorkspaceId && meta.workspaceId !== activeWorkspaceId) continue
      if (meta.isArchived || meta.hidden || meta.parentSessionId || !meta.lastMessageAt) continue
      out.push({ kind: 'chat', id: meta.id, title: getSessionTitle(meta), at: meta.lastMessageAt })
    }
    for (const e of library?.entries ?? []) {
      if (e.day) continue
      out.push(draftItem(e))
    }
    for (const d of drawings) {
      const at = Date.parse(d.updatedAt)
      if (Number.isFinite(at)) out.push({ kind: 'drawing', id: d.slug, title: d.name, at })
    }
    for (const p of pages) {
      out.push({ kind: 'page', id: p.config.slug, title: p.config.name, at: p.config.updatedAt })
    }
    // One of each kind first where there is one, so a busy chat list doesn't hide everything else
    out.sort((a, b) => b.at - a.at)
    const picked: RecentItem[] = []
    const seenKinds = new Set<RecentKind>()
    for (const item of out) {
      if (picked.length >= RECENT_COUNT) break
      if (!seenKinds.has(item.kind)) { picked.push(item); seenKinds.add(item.kind) }
    }
    for (const item of out) {
      if (picked.length >= RECENT_COUNT) break
      if (!picked.includes(item)) picked.push(item)
    }
    return picked.sort((a, b) => b.at - a.at)
  }, [sessions, library, drawings, pages, activeWorkspaceId])

  const starts = React.useMemo<StartEvent[]>(() => {
    const out: StartEvent[] = []
    for (const meta of sessions.values()) {
      if (activeWorkspaceId && meta.workspaceId !== activeWorkspaceId) continue
      if (meta.hidden || meta.parentSessionId || !meta.projectId) continue
      const at = meta.createdAt ?? meta.lastMessageAt
      if (at) out.push({ kind: 'project', project: meta.projectId, at })
    }
    for (const e of library?.entries ?? []) if (!e.day) out.push({ kind: 'draft', at: e.createdAt ?? e.modifiedAt })
    for (const d of drawings) { const at = Date.parse(d.updatedAt); if (Number.isFinite(at)) out.push({ kind: 'drawing', at }) }
    for (const p of pages) out.push({ kind: 'page', at: p.config.createdAt ?? p.config.updatedAt })
    return out
  }, [sessions, library, drawings, pages, activeWorkspaceId])

  return {
    starts,
    attention,
    feedUnread: modules.feed && overview ? overview.counts.unread : null,
    wordsToday: modules.writing && library ? wordsToday(library.log, new Date(now)) : null,
    nextAutomation,
    recent,
  }
}

function draftItem(e: WritingEntry): RecentItem {
  return { kind: 'draft', id: e.path, title: e.title, at: e.modifiedAt, words: e.words, excerpt: e.excerpt }
}
