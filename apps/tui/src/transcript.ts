/**
 * The conversation as the terminal shows it, built from a session's stored messages and then
 * kept current from its live events. Pure: no I/O and no rendering, so the full-screen view and
 * the plain view share it and the tests can drive it event by event.
 */

export type PermissionMode = 'safe' | 'ask' | 'allow-all' | 'guarded'

export interface ApprovalRequest {
  requestId: string
  toolName: string
  command?: string
  description: string
  reason?: string
  impact?: string
  canRemember?: boolean
}

export type Item =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string; streaming: boolean; turnId?: string }
  | {
      kind: 'tool'
      id: string
      name: string
      label: string
      input: Record<string, unknown>
      status: 'running' | 'done' | 'failed'
      result?: string
      /** Steps a subagent ran under this one */
      children: number
    }
  | { kind: 'notice'; id: string; level: 'info' | 'warning' | 'error'; text: string }
  | { kind: 'approval'; id: string; request: ApprovalRequest; status: 'pending' | 'allowed' | 'denied'; toolUseId?: string }

export interface Transcript {
  sessionId: string
  name: string
  workingDirectory?: string
  mode: PermissionMode
  processing: boolean
  /** A short "what's happening" line, such as "Compacting" or a retry notice */
  status?: string
  /** Smith waits on me for something only the app can take: a plan to review, a sign-in */
  waitingFor?: 'question' | 'auth'
  /** How the last turn ended, until the next one starts (for Rex's tab status) */
  outcome?: 'done' | 'error'
  items: Item[]
}

export function emptyTranscript(sessionId: string, name = 'New session', mode: PermissionMode = 'ask'): Transcript {
  return { sessionId, name, mode, processing: false, items: [] }
}

// ---------------------------------------------------------------------------
// From stored history
// ---------------------------------------------------------------------------

interface StoredMessage {
  id?: string
  role: string
  content?: string
  toolName?: string
  toolUseId?: string
  toolInput?: Record<string, unknown>
  toolResult?: string
  toolStatus?: string
  isError?: boolean
  parentToolUseId?: string
  isIntermediate?: boolean
}

export interface StoredSession {
  id: string
  name?: string
  workingDirectory?: string
  permissionMode?: PermissionMode
  isProcessing?: boolean
  messages?: StoredMessage[]
}

export function fromStored(session: StoredSession): Transcript {
  const t = emptyTranscript(session.id, session.name ?? 'Untitled', session.permissionMode ?? 'ask')
  t.workingDirectory = session.workingDirectory
  t.processing = !!session.isProcessing
  let n = 0
  for (const m of session.messages ?? []) {
    const id = m.id ?? `stored-${n++}`
    switch (m.role) {
      case 'user':
        if (m.content) t.items.push({ kind: 'user', id, text: m.content })
        break
      case 'assistant':
        if (m.content) t.items.push({ kind: 'assistant', id, text: m.content, streaming: false })
        break
      case 'tool': {
        if (m.parentToolUseId) {
          const parent = findTool(t, m.parentToolUseId)
          if (parent) parent.children++
          break
        }
        const name = m.toolName ?? 'Tool'
        const input = m.toolInput ?? {}
        t.items.push({
          kind: 'tool', id: m.toolUseId ?? id, name, label: toolLabel(name, input), input,
          status: m.isError || m.toolStatus === 'error' ? 'failed' : 'done', result: m.toolResult, children: 0,
        })
        break
      }
      case 'error':
        if (m.content) t.items.push({ kind: 'notice', id, level: 'error', text: m.content })
        break
      case 'warning':
        if (m.content) t.items.push({ kind: 'notice', id, level: 'warning', text: m.content })
        break
      case 'info':
        if (m.content) t.items.push({ kind: 'notice', id, level: 'info', text: m.content })
        break
    }
  }
  return t
}

// ---------------------------------------------------------------------------
// Live events
// ---------------------------------------------------------------------------

export type SessionEvent = { type: string; sessionId: string; [key: string]: unknown }

let noticeCounter = 0
const noticeId = () => `notice-${++noticeCounter}`

/** Returns a new transcript with the event applied (the old one is left untouched). */
export function applyEvent(prev: Transcript, event: SessionEvent): Transcript {
  if (event.sessionId !== prev.sessionId) return prev
  const t: Transcript = { ...prev, items: [...prev.items] }
  const e = event as Record<string, any>

  switch (event.type) {
    case 'user_message': {
      const m = e.message as StoredMessage & { id: string }
      const optimistic = e.optimisticMessageId as string | undefined
      let existing = t.items.findIndex(i => i.kind === 'user' && (i.id === m.id || i.id === optimistic))
      // The terminal shows what I sent at once (id "local-…"); Smith's copy replaces it
      if (existing < 0) existing = t.items.findIndex(i => i.kind === 'user' && i.id.startsWith('local-') && i.text === (m.content ?? ''))
      const item: Item = { kind: 'user', id: m.id, text: m.content ?? '' }
      if (existing >= 0) t.items[existing] = item
      else t.items.push(item)
      if (e.status === 'processing') t.processing = true
      t.waitingFor = undefined
      t.outcome = undefined
      break
    }
    case 'text_delta': {
      const turnId = e.turnId as string | undefined
      const i = lastIndex(t.items, x => x.kind === 'assistant' && x.streaming && x.turnId === turnId)
      if (i >= 0) {
        const cur = t.items[i] as Extract<Item, { kind: 'assistant' }>
        t.items[i] = { ...cur, text: cur.text + e.delta }
      } else {
        t.items.push({ kind: 'assistant', id: `turn-${turnId ?? noticeId()}-${t.items.length}`, text: e.delta, streaming: true, turnId })
      }
      t.processing = true
      break
    }
    case 'text_complete': {
      if (e.parentToolUseId) break
      const turnId = e.turnId as string | undefined
      const i = lastIndex(t.items, x => x.kind === 'assistant' && x.streaming && x.turnId === turnId)
      const item: Item = { kind: 'assistant', id: e.messageId ?? `turn-${turnId}-${t.items.length}`, text: e.text, streaming: false, turnId }
      if (i >= 0) t.items[i] = item
      else if (e.text) t.items.push(item)
      break
    }
    case 'text_discard': {
      t.items = t.items.filter(x => !(x.kind === 'assistant' && x.streaming && x.turnId === e.turnId))
      break
    }
    case 'messages_retracted': {
      const turns = new Set(e.turnIds as string[])
      const tools = new Set(e.toolUseIds as string[])
      t.items = t.items.filter(x => !((x.kind === 'assistant' && x.turnId && turns.has(x.turnId)) || (x.kind === 'tool' && tools.has(x.id))))
      break
    }
    case 'tool_start': {
      if (e.parentToolUseId) {
        const parent = findToolIndex(t, e.parentToolUseId)
        if (parent >= 0) {
          const p = t.items[parent] as Extract<Item, { kind: 'tool' }>
          t.items[parent] = { ...p, children: p.children + 1 }
        }
        break
      }
      // Text streamed before a tool call is finished by then
      finishStreaming(t)
      const input = (e.toolInput ?? {}) as Record<string, unknown>
      const name = (e.toolDisplayName as string) || (e.toolName as string)
      const existing = findToolIndex(t, e.toolUseId)
      const item: Item = { kind: 'tool', id: e.toolUseId, name, label: toolLabel(e.toolName, input, e.toolIntent), input, status: 'running', children: 0 }
      if (existing >= 0) t.items[existing] = item
      else t.items.push(item)
      t.processing = true
      break
    }
    case 'tool_result': {
      const i = findToolIndex(t, e.toolUseId)
      if (i < 0) break
      const cur = t.items[i] as Extract<Item, { kind: 'tool' }>
      t.items[i] = { ...cur, status: e.isError ? 'failed' : 'done', result: e.result, input: e.toolInput ?? cur.input }
      break
    }
    case 'permission_request': {
      const r = e.request as ApprovalRequest
      if (t.items.some(x => x.kind === 'approval' && x.id === r.requestId)) break
      const tool = lastIndex(t.items, x => x.kind === 'tool' && x.status === 'running' && x.name === r.toolName)
      t.items.push({ kind: 'approval', id: r.requestId, request: r, status: 'pending', toolUseId: tool >= 0 ? t.items[tool].id : undefined })
      break
    }
    case 'permission_resolved': {
      const i = t.items.findIndex(x => x.kind === 'approval' && x.id === e.requestId)
      if (i >= 0) t.items[i] = { ...(t.items[i] as Extract<Item, { kind: 'approval' }>), status: e.allowed ? 'allowed' : 'denied' }
      break
    }
    case 'error':
      finishStreaming(t)
      t.items.push({ kind: 'notice', id: noticeId(), level: 'error', text: e.error })
      t.processing = false
      t.status = undefined
      t.outcome = 'error'
      break
    case 'typed_error': {
      finishStreaming(t)
      const err = e.error as { title?: string; message?: string }
      t.items.push({ kind: 'notice', id: noticeId(), level: 'error', text: [err.title, err.message].filter(Boolean).join(': ') || 'Something went wrong' })
      t.processing = false
      t.status = undefined
      t.outcome = 'error'
      break
    }
    case 'complete':
      finishStreaming(t)
      t.processing = false
      t.status = undefined
      settleRunningTools(t)
      if (t.outcome !== 'error') t.outcome = 'done'
      break
    case 'interrupted':
      finishStreaming(t)
      t.processing = false
      t.status = undefined
      settleRunningTools(t)
      t.items.push({ kind: 'notice', id: noticeId(), level: 'info', text: 'Stopped' })
      break
    case 'status':
      t.status = e.message
      break
    case 'retry':
      t.status = e.phase === 'backoff' ? e.message : e.phase === 'active' ? 'Retrying' : undefined
      break
    case 'info':
      if (e.message) t.items.push({ kind: 'notice', id: noticeId(), level: e.level === 'error' ? 'error' : e.level === 'warning' ? 'warning' : 'info', text: e.message })
      if (e.statusType === 'compaction_complete') t.status = undefined
      break
    case 'plan_submitted':
      finishStreaming(t)
      t.items.push({ kind: 'notice', id: noticeId(), level: 'warning', text: 'Smith has a plan ready for you. Review it in the app (/open).' })
      t.waitingFor = 'question'
      break
    case 'credential_request':
    case 'auth_request':
      t.items.push({ kind: 'notice', id: noticeId(), level: 'warning', text: 'Smith needs you to sign in or enter a credential. Do that in the app (/open).' })
      t.waitingFor = 'auth'
      break
    case 'permission_mode_changed':
      t.mode = e.permissionMode
      break
    case 'title_generated':
      t.name = e.title
      break
    case 'name_changed':
      if (e.name) t.name = e.name
      break
    case 'working_directory_changed':
      t.workingDirectory = e.workingDirectory
      break
    default:
      return prev
  }
  return t
}

// ---------------------------------------------------------------------------
// Tool labels
// ---------------------------------------------------------------------------

/** "Read src/app.ts", "Bash npm test", a tool's own intent when it gave one. */
export function toolLabel(name: string, input: Record<string, unknown>, intent?: string): string {
  const str = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : undefined)
  const target =
    str('file_path') ?? str('path') ?? str('notebook_path') ?? str('command') ?? str('pattern') ?? str('url') ?? str('query') ?? str('description')
  const short = target ? oneLine(target, 90) : intent ? oneLine(intent, 90) : ''
  return short ? `${name} ${short}` : name
}

export function oneLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function lastIndex<T>(arr: T[], pred: (x: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i])) return i
  return -1
}

function findToolIndex(t: Transcript, id: string): number {
  return t.items.findIndex(x => x.kind === 'tool' && x.id === id)
}

function findTool(t: Transcript, id: string): Extract<Item, { kind: 'tool' }> | undefined {
  return t.items.find((x): x is Extract<Item, { kind: 'tool' }> => x.kind === 'tool' && x.id === id)
}

function finishStreaming(t: Transcript): void {
  t.items = t.items.map(x => (x.kind === 'assistant' && x.streaming ? { ...x, streaming: false } : x))
}

/** A tool still "running" when the turn ends never reported back; don't leave it spinning. */
function settleRunningTools(t: Transcript): void {
  t.items = t.items.map(x => (x.kind === 'tool' && x.status === 'running' ? { ...x, status: 'done' as const } : x))
}

/** Whether nothing below this item can change any more, so it can be printed once and left. */
export function isSettled(item: Item): boolean {
  switch (item.kind) {
    case 'assistant': return !item.streaming
    case 'tool': return item.status !== 'running'
    case 'approval': return item.status !== 'pending'
    default: return true
  }
}
