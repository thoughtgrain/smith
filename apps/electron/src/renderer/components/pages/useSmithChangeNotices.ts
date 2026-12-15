/**
 * Tells a page when Smith data it's approved to read has changed, so a view can re-read instead
 * of polling. Only datasets the page holds a usable smith grant for are watched, and each notice
 * waits for things to settle (session events fire for every streamed word).
 *
 * The notice carries the dataset name only: the page reads what changed through its grant, so
 * nothing reaches it that the grant doesn't cover.
 */

import { useEffect, useRef } from 'react'
import type { PageSmithDataset } from '@craft-agent/shared/pages/smith-data'
import { buildPageSmithChangedMessage, type PageGrantSummary } from '../../../shared/page-bridge'

const SETTLE_MS = 1500

export function useSmithChangeNotices(
  workspaceId: string,
  grants: PageGrantSummary[],
  post: (message: Record<string, unknown>) => void,
): void {
  const postRef = useRef(post)
  postRef.current = post

  const watched = new Set<PageSmithDataset>()
  for (const g of grants) if (g.action.kind === 'smith') watched.add(g.action.dataset)
  const key = [...watched].sort().join(',')

  useEffect(() => {
    if (!key) return
    const datasets = new Set(key.split(',') as PageSmithDataset[])
    const timers = new Map<PageSmithDataset, ReturnType<typeof setTimeout>>()
    const notify = (...changed: PageSmithDataset[]) => {
      for (const dataset of changed) {
        if (!datasets.has(dataset)) continue
        clearTimeout(timers.get(dataset))
        timers.set(dataset, setTimeout(() => postRef.current(buildPageSmithChangedMessage(dataset)), SETTLE_MS))
      }
    }
    const api = window.electronAPI
    const off = [
      api.onSessionEvent(() => notify('chats', 'transcripts', 'projects')),
      api.onLabelsChanged(ws => { if (ws === workspaceId) notify('chats') }),
      api.onProjectsChanged(ws => { if (ws === workspaceId) notify('projects', 'chats') }),
      api.onPagesChanged(ws => { if (ws === workspaceId) notify('projects') }),
      api.onWritingChanged(() => notify('drafts')),
      api.onDrawingsChanged(ws => { if (ws === workspaceId) notify('drawings') }),
      api.onFeedChanged(() => notify('feed')),
    ]
    return () => {
      for (const stop of off) stop()
      for (const timer of timers.values()) clearTimeout(timer)
    }
  }, [key, workspaceId])
}
