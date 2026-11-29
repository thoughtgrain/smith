/**
 * smith-cli nod-bridge: a small MCP server that lets Nod (n8n's personal agent) hand work to Smith.
 *
 * Nod connects to MCP servers over Streamable HTTP, and in its desktop app an address you type
 * yourself, like http://127.0.0.1:8791/mcp, is this Mac. So the bridge listens on 127.0.0.1 only,
 * wants a token on every request (Nod keeps it in its Vault), and talks to Smith through Smith's
 * own server mode, the same WebSocket the rest of smith-cli uses.
 *
 * Four tools: list the sessions Nod started, read one, start a task, and follow up on one. Nod only
 * ever sees sessions it started itself (their names start with "Nod: "), so it can't read or steer
 * anything else in Smith, and a session it starts runs in Explore or Ask mode, never Allow All:
 * anything that changes files waits for me in Smith.
 */

import { timingSafeEqual } from 'crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { CliRpcClient } from './client.ts'

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Every session the bridge starts is named "Nod: <title>", and it only touches those. */
export const NOD_PREFIX = 'Nod: '
export const DEFAULT_PORT = 8791
/** Shorter tokens are refused: the token is the only thing between Nod's tools and Smith. */
export const MIN_TOKEN_LENGTH = 24
const MAX_WAIT_SECONDS = 300
const MAX_MESSAGE_CHARS = 4000
const MAX_TASK_CHARS = 20_000

/** Explore is read-only; Ask stops for my approval in Smith before anything changes. */
export const BRIDGE_MODES = ['safe', 'ask'] as const
export type BridgeMode = (typeof BRIDGE_MODES)[number]

// ---------------------------------------------------------------------------
// Smith connection
// ---------------------------------------------------------------------------

/** The part of CliRpcClient the bridge uses, so tests can hand it a fake. */
export interface CraftRpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(channel: string, callback: (...args: unknown[]) => void): () => void
}

export interface CraftConnection {
  rpc: CraftRpc
  workspaceId: string
}

export type Connect = () => Promise<CraftConnection>

/**
 * One connection to Smith, opened on first use and opened again if Smith restarted since.
 * Without a workspace ID it uses Smith's first workspace, like the rest of smith-cli.
 */
export function craftConnector(url: string, token: string | undefined, workspace?: string): Connect {
  let current: { client: CliRpcClient; workspaceId: string } | null = null
  let pending: Promise<CraftConnection> | null = null

  const open = async (): Promise<CraftConnection> => {
    const client = new CliRpcClient(url, { token, workspaceId: workspace, requestTimeout: 30_000 })
    try {
      await client.connect()
    } catch (e) {
      client.destroy()
      throw new Error(`Smith isn't reachable at ${url}: ${message(e)}. Is Smith open, with server mode on?`)
    }
    let workspaceId = workspace
    if (!workspaceId) {
      const workspaces = (await client.invoke('workspaces:get')) as Array<{ id: string }> | undefined
      workspaceId = workspaces?.[0]?.id
    }
    if (!workspaceId) {
      client.destroy()
      throw new Error('Smith has no workspace yet. Open Smith and create one first.')
    }
    // Binds this client to the workspace, so its session events reach us
    await client.invoke('window:switchWorkspace', workspaceId).catch(() => {})
    current = { client, workspaceId }
    return { rpc: client, workspaceId }
  }

  return async () => {
    if (current?.client.isConnected) return { rpc: current.client, workspaceId: current.workspaceId }
    current?.client.destroy()
    current = null
    pending ??= open().finally(() => { pending = null })
    return pending
  }
}

// ---------------------------------------------------------------------------
// What the tools do
// ---------------------------------------------------------------------------

interface SessionSummary {
  id: string
  name?: string
  preview?: string
  isProcessing?: boolean
  lastMessageAt?: number
}

interface StoredSession extends SessionSummary {
  messages?: Array<{ role: string; content?: string; timestamp?: number }>
}

export type WaitOutcome = 'done' | 'working' | 'error' | 'interrupted'

export class NodBridge {
  constructor(private readonly connect: Connect) {}

  /** The sessions Nod started, newest first. */
  async listSessions(limit = 20): Promise<string> {
    const { rpc, workspaceId } = await this.connect()
    const sessions = ((await rpc.invoke('sessions:get', workspaceId)) as SessionSummary[] | undefined) ?? []
    const mine = sessions
      .filter(s => s.name?.startsWith(NOD_PREFIX))
      .sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))
      .slice(0, limit)
    if (mine.length === 0) return 'No Smith sessions started from Nod yet.'
    return mine
      .map(s => `${s.id}  ${s.name}  (${s.isProcessing ? 'working' : 'idle'})${s.preview ? `\n  ${clip(s.preview, 140)}` : ''}`)
      .join('\n')
  }

  /** The last messages of one of Nod's sessions, as plain text. */
  async readSession(sessionId: string, last = 10): Promise<string> {
    const { rpc } = await this.connect()
    const session = await this.nodSession(rpc, sessionId)
    return formatSession(session, last)
  }

  /** Starts a session for a task and sends it. Waits up to waitSeconds for Smith's answer. */
  async startTask(title: string, task: string, mode: BridgeMode = 'ask', waitSeconds = 60): Promise<string> {
    const { rpc, workspaceId } = await this.connect()
    const session = (await rpc.invoke('sessions:create', workspaceId, {
      name: `${NOD_PREFIX}${clip(title.trim() || 'Task', 80)}`,
      permissionMode: mode,
    })) as { id: string; name?: string }
    const outcome = await this.sendAndWait(rpc, session.id, task, waitSeconds)
    return `Session ${session.id} (${session.name ?? title}).\n${await this.result(rpc, session.id, outcome)}`
  }

  /** Sends a follow-up to one of Nod's sessions. */
  async sendMessage(sessionId: string, text: string, waitSeconds = 60): Promise<string> {
    const { rpc } = await this.connect()
    const session = await this.nodSession(rpc, sessionId)
    if (session.isProcessing) {
      return `Session ${sessionId} is still working on the last message. Read it later with smith_read_session.`
    }
    const outcome = await this.sendAndWait(rpc, sessionId, text, waitSeconds)
    return this.result(rpc, sessionId, outcome)
  }

  private async nodSession(rpc: CraftRpc, sessionId: string): Promise<StoredSession> {
    const session = (await rpc.invoke('sessions:getMessages', sessionId).catch(() => null)) as StoredSession | null
    // Same answer whether it doesn't exist or isn't Nod's, so Nod can't probe for other sessions
    if (!session || !session.name?.startsWith(NOD_PREFIX)) {
      throw new Error(`No Smith session ${sessionId} that Nod started.`)
    }
    return session
  }

  /** Listens before sending, so a quick answer can't finish before we're watching. */
  private async sendAndWait(rpc: CraftRpc, sessionId: string, text: string, waitSeconds: number): Promise<WaitOutcome> {
    let outcome: WaitOutcome = 'working'
    let settle: () => void = () => {}
    const finished = new Promise<void>(resolve => { settle = resolve })
    const off = rpc.on('session:event', (event: unknown) => {
      const ev = event as { type?: string; sessionId?: string }
      if (ev?.sessionId !== sessionId) return
      if (ev.type === 'complete') outcome = 'done'
      else if (ev.type === 'error' || ev.type === 'typed_error') outcome = 'error'
      else if (ev.type === 'interrupted') outcome = 'interrupted'
      else return
      settle()
    })
    try {
      await rpc.invoke('sessions:sendMessage', sessionId, text)
      if (waitSeconds > 0) {
        let timer: ReturnType<typeof setTimeout> | undefined
        await Promise.race([finished, new Promise<void>(resolve => { timer = setTimeout(resolve, waitSeconds * 1000) })])
        clearTimeout(timer)
      }
    } finally {
      off()
    }
    return outcome
  }

  private async result(rpc: CraftRpc, sessionId: string, outcome: WaitOutcome): Promise<string> {
    if (outcome === 'working') {
      return 'Smith is still working on it (or waiting for approval in Smith). Read the session later with smith_read_session.'
    }
    const session = (await rpc.invoke('sessions:getMessages', sessionId)) as StoredSession
    const reply = [...(session.messages ?? [])].reverse().find(m => m.role === 'assistant' || m.role === 'error')
    const head = outcome === 'done' ? 'Smith finished.' : outcome === 'interrupted' ? 'The task was stopped in Smith.' : 'Smith hit an error.'
    return reply?.content ? `${head}\n\n${clip(reply.content, MAX_MESSAGE_CHARS)}` : head
  }
}

export function formatSession(session: StoredSession, last: number): string {
  const messages = (session.messages ?? []).filter(m => ['user', 'assistant', 'error', 'plan'].includes(m.role) && m.content)
  const shown = messages.slice(-last)
  const lines = [`${session.name ?? session.id}: ${session.isProcessing ? 'working' : 'idle'}, ${messages.length} message(s)`]
  if (shown.length < messages.length) lines.push(`(showing the last ${shown.length})`)
  for (const m of shown) lines.push('', `[${m.role === 'user' ? 'task' : m.role}]`, clip(m.content ?? '', MAX_MESSAGE_CHARS))
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// MCP server
// ---------------------------------------------------------------------------

const read = { readOnlyHint: true, openWorldHint: false }
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
const waitField = z.number().int().min(0).max(MAX_WAIT_SECONDS).optional()
  .describe(`Seconds to wait for Smith's answer before returning (0 to ${MAX_WAIT_SECONDS}, default 60). Read the session later if it isn't done.`)

export function createMcpServer(bridge: NodBridge): McpServer {
  const server = new McpServer({ name: 'smith', version: '0.1.0' })
  const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] })
  const run = (f: () => Promise<string>) => f().then(text, (e: unknown) => ({ ...text(message(e)), isError: true }))

  server.registerTool('smith_list_sessions', {
    title: 'List Smith sessions',
    description: 'Lists the Smith sessions Nod started, newest first, with whether each is still working.',
    inputSchema: { limit: z.number().int().min(1).max(50).optional().describe('How many (default 20)') },
    annotations: read,
  }, ({ limit }) => run(() => bridge.listSessions(limit)))

  server.registerTool('smith_read_session', {
    title: 'Read a Smith session',
    description: "Reads the latest messages of a Smith session Nod started: the task, Smith's answers and any errors.",
    inputSchema: {
      session_id: z.string().min(1).describe('From smith_start_task or smith_list_sessions'),
      last: z.number().int().min(1).max(50).optional().describe('How many messages (default 10)'),
    },
    annotations: read,
  }, ({ session_id, last }) => run(() => bridge.readSession(session_id, last)))

  server.registerTool('smith_start_task', {
    title: 'Start a task in Smith',
    description: 'Hands a writing, research or coding task to Smith in a new session named "Nod: <title>". '
      + 'Include everything Smith needs, such as text you gathered or file paths on this Mac. '
      + 'Explore mode only reads; Ask mode (the default) stops for approval in Smith before changing anything.',
    inputSchema: {
      title: z.string().min(1).max(80).describe('Short session title'),
      task: z.string().min(1).max(MAX_TASK_CHARS).describe('What Smith should do, with the material it needs'),
      mode: z.enum(BRIDGE_MODES).optional().describe('safe = Explore (read-only), ask = Ask before changes (default)'),
      wait_seconds: waitField,
    },
    annotations: write,
  }, ({ title, task, mode, wait_seconds }) => run(() => bridge.startTask(title, task, mode, wait_seconds ?? 60)))

  server.registerTool('smith_send_message', {
    title: 'Follow up in Smith',
    description: 'Sends a follow-up message to a Smith session Nod started, once its last message is done.',
    inputSchema: {
      session_id: z.string().min(1),
      message: z.string().min(1).max(MAX_TASK_CHARS),
      wait_seconds: waitField,
    },
    annotations: write,
  }, ({ session_id, message: msg, wait_seconds }) => run(() => bridge.sendMessage(session_id, msg, wait_seconds ?? 60)))

  return server
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export interface BridgeOptions {
  port: number
  token: string
  bridge: NodBridge
}

/**
 * The fetch handler, apart from Bun.serve so tests can call it directly. Stateless: each request
 * gets its own MCP server and transport, so there's no session state to leak or go stale.
 */
export function bridgeHandler({ port, token, bridge }: BridgeOptions): (req: Request) => Promise<Response> {
  const expected = Buffer.from(token)
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`])

  return async (req: Request) => {
    const url = new URL(req.url)
    // Refuse other Host names, so a web page can't reach the bridge through DNS rebinding
    if (!allowedHosts.has(req.headers.get('host') ?? '')) return new Response('Forbidden', { status: 403 })
    if (url.pathname === '/health') return new Response('ok')
    if (url.pathname !== '/mcp') return new Response('Not found', { status: 404 })

    const auth = req.headers.get('authorization') ?? ''
    const given = Buffer.from(auth.startsWith('Bearer ') ? auth.slice(7) : req.headers.get('x-api-key') ?? '')
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } })
    }

    const server = createMcpServer(bridge)
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try {
      return await transport.handleRequest(req)
    } finally {
      // JSON responses are complete by now
      void server.close()
    }
  }
}

export function startNodBridge(opts: BridgeOptions): { stop: () => void; url: string } {
  if (opts.token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`The bridge token must be at least ${MIN_TOKEN_LENGTH} characters (try: openssl rand -hex 24).`)
  }
  const server = Bun.serve({ hostname: '127.0.0.1', port: opts.port, fetch: bridgeHandler(opts) })
  return { stop: () => server.stop(true), url: `http://127.0.0.1:${server.port}/mcp` }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}… (${s.length - max} more characters)` : s
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
