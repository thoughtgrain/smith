/**
 * Finding and talking to the Craft on this Mac.
 *
 * Craft writes its loopback address and token to ~/.craft-agent/local-server.json (0600) while
 * it runs, so the terminal connects without server mode and nothing goes over the network.
 * --url/--token or $CRAFT_SERVER_URL/$CRAFT_SERVER_TOKEN override it, for a headless server.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import { CliRpcClient } from '../../cli/src/client.ts'
import { applyEvent, emptyTranscript, fromStored, type PermissionMode, type SessionEvent, type StoredSession, type Transcript } from './transcript.ts'

export interface Endpoint {
  url: string
  token?: string
  /** Where it came from, for messages */
  source: 'flags' | 'environment' | 'craft'
}

export class NotRunningError extends Error {}

export function findEndpoint(opts: { url?: string; token?: string; configDir?: string; env?: NodeJS.ProcessEnv }): Endpoint {
  const env = opts.env ?? process.env
  if (opts.url) return { url: opts.url, token: opts.token, source: 'flags' }
  if (env.CRAFT_SERVER_URL) return { url: env.CRAFT_SERVER_URL, token: env.CRAFT_SERVER_TOKEN, source: 'environment' }

  const path = join(opts.configDir ?? CONFIG_DIR, 'local-server.json')
  let info: { url?: string; token?: string; pid?: number }
  try {
    info = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new NotRunningError('Craft isn\'t running. Open Craft, then try again.')
  }
  if (!info.url || !info.token) throw new NotRunningError(`${path} is incomplete. Quit and reopen Craft.`)
  if (typeof info.pid === 'number' && !alive(info.pid)) {
    throw new NotRunningError('Craft isn\'t running (it seems to have quit without tidying up). Open Craft, then try again.')
  }
  if (!/^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(info.url)) {
    throw new NotRunningError(`${path} points somewhere other than this Mac (${info.url}); not connecting.`)
  }
  return { url: info.url, token: info.token, source: 'craft' }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM means it exists but isn't ours, which still counts as running
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

// ---------------------------------------------------------------------------
// Session controller
// ---------------------------------------------------------------------------

export interface SessionSummary {
  id: string
  name?: string
  workingDirectory?: string
  lastMessageAt?: number
  isProcessing?: boolean
  preview?: string
  isArchived?: boolean
  hidden?: boolean
}

export interface Rpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(channel: string, cb: (...args: unknown[]) => void): () => void
}

type Listener = (t: Transcript) => void

/**
 * One open session at a time: loads it, applies its live events, and sends what the user does.
 * Both views drive this; neither talks to the RPC directly.
 */
export class SessionController {
  private transcript: Transcript | null = null
  private listeners = new Set<Listener>()
  private offEvents: (() => void) | null = null

  constructor(readonly rpc: Rpc, readonly workspaceId: string) {
    this.offEvents = rpc.on('session:event', (event: unknown) => {
      if (!this.transcript) return
      const next = applyEvent(this.transcript, event as SessionEvent)
      if (next !== this.transcript) this.set(next)
    })
  }

  static async connect(endpoint: Endpoint, workspace?: string): Promise<SessionController> {
    const client = new CliRpcClient(endpoint.url, { token: endpoint.token, requestTimeout: 30_000, connectTimeout: 10_000 })
    try {
      await client.connect()
    } catch (e) {
      client.destroy()
      throw new Error(`Couldn't reach Craft at ${endpoint.url}: ${e instanceof Error ? e.message : String(e)}`)
    }
    const workspaces = ((await client.invoke('workspaces:get')) as Array<{ id: string; name?: string; slug?: string }>) ?? []
    const ws = workspace ? workspaces.find(w => w.id === workspace || w.slug === workspace || w.name === workspace) : workspaces[0]
    if (!ws) {
      client.destroy()
      throw new Error(workspace ? `No Craft workspace called ${workspace}.` : 'Craft has no workspace yet. Create one in Craft first.')
    }
    await client.invoke('window:switchWorkspace', ws.id).catch(() => {})
    const controller = new SessionController(client, ws.id)
    controller.close = () => { controller.offEvents?.(); client.destroy() }
    return controller
  }

  close: () => void = () => { this.offEvents?.() }

  get current(): Transcript | null {
    return this.transcript
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(t: Transcript): void {
    this.transcript = t
    for (const fn of this.listeners) fn(t)
  }

  /** Sessions for the picker: ones in this folder first, then the rest, newest first in each. */
  async listSessions(folder?: string): Promise<SessionSummary[]> {
    const all = ((await this.rpc.invoke('sessions:get', this.workspaceId)) as SessionSummary[]) ?? []
    const visible = all.filter(s => !s.isArchived && !s.hidden)
    const newest = (a: SessionSummary, b: SessionSummary) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0)
    const here = visible.filter(s => folder && s.workingDirectory === folder).sort(newest)
    const rest = visible.filter(s => !(folder && s.workingDirectory === folder)).sort(newest)
    return [...here, ...rest]
  }

  async open(sessionId: string): Promise<Transcript> {
    const stored = (await this.rpc.invoke('sessions:getMessages', sessionId)) as StoredSession | null
    if (!stored) throw new Error(`No session ${sessionId}.`)
    const t = fromStored(stored)
    this.set(t)
    return t
  }

  /** A new session in Coding mode, working in this folder, asking before changes. */
  async create(folder: string, mode: PermissionMode = 'ask'): Promise<Transcript> {
    const s = (await this.rpc.invoke('sessions:create', this.workspaceId, {
      workingDirectory: folder,
      codingMode: true,
      permissionMode: mode,
    })) as StoredSession
    const t = { ...emptyTranscript(s.id, s.name ?? 'New session', s.permissionMode ?? mode), workingDirectory: s.workingDirectory ?? folder }
    this.set(t)
    return t
  }

  async send(text: string): Promise<void> {
    const t = this.require()
    this.set({ ...t, processing: true, items: [...t.items, { kind: 'user', id: `local-${Date.now()}`, text }] })
    await this.rpc.invoke('sessions:sendMessage', t.sessionId, text)
  }

  async stop(): Promise<void> {
    await this.rpc.invoke('sessions:cancel', this.require().sessionId)
  }

  async answer(requestId: string, allowed: boolean, always = false): Promise<void> {
    const t = this.require()
    await this.rpc.invoke('sessions:respondToPermission', t.sessionId, requestId, allowed, always)
    // Craft also sends permission_resolved; settle it here so the card closes at once
    this.set(applyEvent(t, { type: 'permission_resolved', sessionId: t.sessionId, requestId, allowed }))
  }

  async setMode(mode: PermissionMode): Promise<void> {
    const t = this.require()
    await this.rpc.invoke('sessions:command', t.sessionId, { type: 'setPermissionMode', mode })
    this.set({ ...this.require(), mode })
  }

  private require(): Transcript {
    if (!this.transcript) throw new Error('No session open.')
    return this.transcript
  }
}

/** Explore, Ask, Execute: the order Tab steps through. Guarded is left to the app. */
export const MODES: PermissionMode[] = ['safe', 'ask', 'allow-all']

export const MODE_NAMES: Record<PermissionMode, string> = {
  safe: 'Explore',
  ask: 'Ask',
  'allow-all': 'Execute',
  guarded: 'Guarded',
}

export const MODE_HINTS: Record<PermissionMode, string> = {
  safe: 'reads only',
  ask: 'asks before changes',
  'allow-all': 'runs without asking',
  guarded: 'checks risky steps',
}

export function nextMode(mode: PermissionMode): PermissionMode {
  const i = MODES.indexOf(mode)
  return MODES[(i + 1) % MODES.length]
}

/** craftagents:// link that opens this session in the app. */
export function sessionLink(sessionId: string): string {
  return `craftagents://allSessions/session/${encodeURIComponent(sessionId)}`
}
