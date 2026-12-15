/**
 * Quick Ask's target in Smith's windows: the session its questions land in ("Send Quick Ask Here"). One
 * store per window, fed by `quickAsk:targetChanged` from main, shared by the session menus and the
 * composer's Quick Ask chip. Quick Ask is macOS desktop only: elsewhere (and in the Web UI, which has no
 * `electronAPI.quickAsk`) it stays unavailable and every caller renders nothing.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { QuickAskTargetRef } from '../../shared/quick-ask'

export interface QuickAskTargetSnapshot {
  /** Main has answered once. Before that `target` is unknown, not "none" (the glow waits for it). */
  loaded: boolean
  /** Quick Ask runs here and is switched on: the session menus offer it. */
  available: boolean
  /** The session Quick Ask sends to; null while each question starts a new session. */
  target: QuickAskTargetRef | null
}

const UNAVAILABLE: QuickAskTargetSnapshot = { loaded: false, available: false, target: null }

let snapshot = UNAVAILABLE
let supported = false
let started = false
const listeners = new Set<() => void>()

function publish(next: QuickAskTargetSnapshot): void {
  const same = next.loaded === snapshot.loaded
    && next.available === snapshot.available
    && next.target?.sessionId === snapshot.target?.sessionId
    && next.target?.workspaceId === snapshot.target?.workspaceId
  if (same) return
  snapshot = next
  for (const listener of listeners) listener()
}

/** Read the status again: the menus call it when they open, so they never offer a stale item. */
export async function refreshQuickAskTarget(): Promise<void> {
  const quickAsk = window.electronAPI?.quickAsk
  if (!quickAsk) return
  try {
    const status = await quickAsk.getStatus()
    supported = status.supported
    const available = status.supported && status.enabled
    publish({ loaded: true, available, target: available ? status.target : null })
  } catch {
    // Keep what we had: the next push or menu open tries again
  }
}

function start(): void {
  if (started) return
  started = true
  const quickAsk = window.electronAPI?.quickAsk
  // A renderer hot-reloaded over an older preload has Quick Ask without the target calls: stay off
  if (typeof quickAsk?.onTargetChanged !== 'function') return
  quickAsk.onTargetChanged(({ enabled, target }) => publish({ loaded: true, available: supported && enabled, target }))
  void refreshQuickAskTarget()
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const getSnapshot = () => snapshot

export function isQuickAskTarget(target: QuickAskTargetRef | null, workspaceId: string | undefined, sessionId: string | undefined): boolean {
  return !!target && target.sessionId === sessionId && target.workspaceId === workspaceId
}

/**
 * The target, and a setter that rejects (with main's reason) for a session that can't take it.
 * `refreshOnMount`: menus pass it, since they mount when they open.
 */
export function useQuickAskTarget({ refreshOnMount = false }: { refreshOnMount?: boolean } = {}): QuickAskTargetSnapshot & {
  setTarget: (target: QuickAskTargetRef | null) => Promise<void>
} {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  useEffect(() => {
    if (refreshOnMount) void refreshQuickAskTarget()
  }, [refreshOnMount])
  const setTarget = useCallback(async (target: QuickAskTargetRef | null) => {
    await window.electronAPI?.quickAsk?.setTarget(target)
  }, [])
  return { ...state, setTarget }
}
