/**
 * Home's "things that need your attention": which chats to list and why, in order. Pure, so the
 * rules are tested without React (__tests__/home-attention.test.ts).
 */

/** Why a chat is on the list, most urgent first. */
export type AttentionKind = 'approval' | 'review' | 'flagged' | 'unread' | 'working'

export const ATTENTION_ORDER: readonly AttentionKind[] = ['approval', 'review', 'flagged', 'unread', 'working']

/** The fields of a session's metadata this needs. */
export interface AttentionSession {
  id: string
  workspaceId?: string
  lastMessageAt?: number
  createdAt?: number
  isProcessing?: boolean
  isFlagged?: boolean
  hasUnread?: boolean
  sessionStatus?: string
  isArchived?: boolean
  hidden?: boolean
  parentSessionId?: string
}

export interface AttentionItem {
  sessionId: string
  kind: AttentionKind
  /** When it last changed (ms), for "2 hours ago". */
  at: number | null
}

export function attentionKind(session: AttentionSession, waitingForApproval: boolean): AttentionKind | null {
  if (waitingForApproval) return 'approval'
  if (session.sessionStatus === 'needs-review') return 'review'
  if (session.isFlagged) return 'flagged'
  if (session.hasUnread) return 'unread'
  if (session.isProcessing) return 'working'
  return null
}

/**
 * Every chat in the workspace that needs something, most urgent first, then newest first.
 * Archived, hidden and sub-chats (a task's steps) stay off: their parent stands for them.
 */
export function collectAttention(
  sessions: Iterable<AttentionSession>,
  opts: { workspaceId: string | null; waitingForApproval: (sessionId: string) => boolean },
): AttentionItem[] {
  const items: AttentionItem[] = []
  for (const s of sessions) {
    if (opts.workspaceId && s.workspaceId && s.workspaceId !== opts.workspaceId) continue
    if (s.isArchived || s.hidden || s.parentSessionId) continue
    const kind = attentionKind(s, opts.waitingForApproval(s.id))
    if (kind) items.push({ sessionId: s.id, kind, at: s.lastMessageAt ?? s.createdAt ?? null })
  }
  const rank = (k: AttentionKind) => ATTENTION_ORDER.indexOf(k)
  return items.sort((a, b) => rank(a.kind) - rank(b.kind) || (b.at ?? 0) - (a.at ?? 0))
}

/** Time of day for the greeting. */
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night'

export function dayPart(date: Date): DayPart {
  const h = date.getHours()
  if (h >= 5 && h < 12) return 'morning'
  if (h >= 12 && h < 17) return 'afternoon'
  if (h >= 17 && h < 22) return 'evening'
  return 'night'
}

/** Relative time in whole units, for the plain "2 hours ago" keys (time.*Ago). */
export function agoParts(at: number, now: number): { unit: 'justNow' | 'minutes' | 'hours' | 'days'; count: number } {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000)
  if (minutes < 1) return { unit: 'justNow', count: 0 }
  if (minutes < 60) return { unit: 'minutes', count: minutes }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return { unit: 'hours', count: hours }
  return { unit: 'days', count: Math.floor(hours / 24) }
}

/** Words written today from the Writing log (day → words), by local date. */
export function wordsToday(log: Record<string, number> | undefined, now: Date): number {
  if (!log) return 0
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const n = log[key]
  return typeof n === 'number' && n > 0 ? n : 0
}
