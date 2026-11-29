import { describe, expect, it } from 'bun:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { NOD_PREFIX, NodBridge, bridgeHandler, formatSession, startNodBridge, type CraftRpc } from './nod-bridge.ts'

/** A stand-in for Smith's server: two sessions, one of them Nod's, and replies on demand. */
function fakeCraft(opts: { reply?: string; finish?: 'complete' | 'error' | 'never' } = {}) {
  const sessions = new Map<string, any>([
    ['s-nod', { id: 's-nod', name: `${NOD_PREFIX}Old task`, isProcessing: false, lastMessageAt: 2, messages: [
      { role: 'user', content: 'Summarize the thread' },
      { role: 'tool', content: 'ignored' },
      { role: 'assistant', content: 'Here is the summary.' },
    ] }],
    ['s-mine', { id: 's-mine', name: 'My private chat', isProcessing: false, lastMessageAt: 3, messages: [{ role: 'user', content: 'secret' }] }],
  ])
  const listeners = new Set<(...a: unknown[]) => void>()
  const calls: Array<[string, unknown[]]> = []
  let next = 0
  const rpc: CraftRpc = {
    on: (_ch, cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    invoke: async (channel, ...args) => {
      calls.push([channel, args])
      switch (channel) {
        case 'sessions:get': return [...sessions.values()]
        case 'sessions:getMessages': return sessions.get(args[0] as string) ?? null
        case 'sessions:create': {
          const id = `s-new-${++next}`
          const o = args[1] as { name: string; permissionMode: string }
          sessions.set(id, { id, name: o.name, permissionMode: o.permissionMode, isProcessing: false, lastMessageAt: 9, messages: [] })
          return sessions.get(id)
        }
        case 'sessions:sendMessage': {
          const s = sessions.get(args[0] as string)
          s.messages.push({ role: 'user', content: args[1] })
          if (opts.finish !== 'never') {
            queueMicrotask(() => {
              s.messages.push({ role: opts.finish === 'error' ? 'error' : 'assistant', content: opts.reply ?? 'Done: drafted.' })
              for (const cb of listeners) cb({ type: opts.finish ?? 'complete', sessionId: s.id })
            })
          }
          return undefined
        }
      }
      throw new Error(`unexpected ${channel}`)
    },
  }
  return { rpc, calls, sessions, listeners, bridge: new NodBridge(async () => ({ rpc, workspaceId: 'ws1' })) }
}

describe('NodBridge', () => {
  it("lists only Nod's sessions", async () => {
    const { bridge } = fakeCraft()
    const list = await bridge.listSessions()
    expect(list).toContain('s-nod')
    expect(list).not.toContain('s-mine')
    expect(list).not.toContain('My private chat')
  })

  it("won't read or message a session Nod didn't start, and doesn't say whether it exists", async () => {
    const { bridge, calls } = fakeCraft()
    await expect(bridge.readSession('s-mine')).rejects.toThrow('No Smith session s-mine that Nod started.')
    await expect(bridge.readSession('nope')).rejects.toThrow('No Smith session nope that Nod started.')
    await expect(bridge.sendMessage('s-mine', 'hi')).rejects.toThrow('that Nod started')
    expect(calls.some(([c]) => c === 'sessions:sendMessage')).toBe(false)
  })

  it('starts a named session in Ask mode by default and returns the reply', async () => {
    const { bridge, calls, sessions } = fakeCraft({ reply: 'Draft is in ~/Documents/reply.md' })
    const out = await bridge.startTask('Invoice reply', 'Draft a reply', undefined, 5)
    const created = calls.find(([c]) => c === 'sessions:create')!
    expect(created[1][0]).toBe('ws1')
    expect(created[1][1]).toEqual({ name: `${NOD_PREFIX}Invoice reply`, permissionMode: 'ask' })
    expect(out).toContain('Smith finished.')
    expect(out).toContain('Draft is in ~/Documents/reply.md')
    expect([...sessions.values()].find(s => s.name === `${NOD_PREFIX}Invoice reply`)).toBeTruthy()
  })

  it('reports an error from Smith', async () => {
    const { bridge } = fakeCraft({ finish: 'error', reply: 'No model connected' })
    const out = await bridge.startTask('T', 'x', 'safe', 5)
    expect(out).toContain('Smith hit an error.')
    expect(out).toContain('No model connected')
  })

  it("returns while Smith is still working, and stops listening", async () => {
    const { bridge, listeners } = fakeCraft({ finish: 'never' })
    const out = await bridge.startTask('T', 'x', 'ask', 0)
    expect(out).toContain('still working')
    expect(listeners.size).toBe(0)
  })

  it('refuses a follow-up while the last message is still running', async () => {
    const { bridge, sessions, calls } = fakeCraft()
    sessions.get('s-nod').isProcessing = true
    const out = await bridge.sendMessage('s-nod', 'and also')
    expect(out).toContain('still working')
    expect(calls.some(([c]) => c === 'sessions:sendMessage')).toBe(false)
  })

  it('formats a session without tool chatter', () => {
    const text = formatSession({ id: 'a', name: `${NOD_PREFIX}X`, messages: [
      { role: 'user', content: 'task' }, { role: 'tool', content: 'noise' }, { role: 'assistant', content: 'answer' },
    ] }, 10)
    expect(text).toContain('[task]')
    expect(text).toContain('[assistant]')
    expect(text).not.toContain('noise')
  })
})

describe('bridge HTTP', () => {
  const TOKEN = 'a'.repeat(32)
  const PORT = 38791

  it('refuses short tokens', () => {
    expect(() => startNodBridge({ port: PORT, token: 'short', bridge: fakeCraft().bridge })).toThrow('at least 24')
  })

  it('needs the token and a local Host', async () => {
    const handle = bridgeHandler({ port: PORT, token: TOKEN, bridge: fakeCraft().bridge })
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
    expect((await handle(new Request(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', body, headers: { ...headers, host: `127.0.0.1:${PORT}` } }))).status).toBe(401)
    expect((await handle(new Request(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', body, headers: { ...headers, host: `127.0.0.1:${PORT}`, authorization: `Bearer ${'b'.repeat(32)}` } }))).status).toBe(401)
    expect((await handle(new Request(`http://evil.example:${PORT}/mcp`, { method: 'POST', body, headers: { ...headers, host: `evil.example:${PORT}`, authorization: `Bearer ${TOKEN}` } }))).status).toBe(403)
  })

  it('serves the four tools to an MCP client, with the token as a bearer or an API key', async () => {
    const { bridge } = fakeCraft({ reply: 'All set.' })
    const { url, stop } = startNodBridge({ port: PORT, token: TOKEN, bridge })
    try {
      const headers: Array<Record<string, string>> = [{ Authorization: `Bearer ${TOKEN}` }, { 'X-API-Key': TOKEN }]
      for (const header of headers) {
        const client = new Client({ name: 'test', version: '1' })
        await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: header } }))
        const { tools } = await client.listTools()
        expect(tools.map(t => t.name).sort()).toEqual(['smith_list_sessions', 'smith_read_session', 'smith_send_message', 'smith_start_task'])
        expect(tools.find(t => t.name === 'smith_read_session')!.annotations?.readOnlyHint).toBe(true)
        expect(tools.find(t => t.name === 'smith_start_task')!.annotations?.readOnlyHint).toBe(false)
        const started = await client.callTool({ name: 'smith_start_task', arguments: { title: 'Hello', task: 'Say hi', wait_seconds: 5 } })
        expect((started.content as any)[0].text).toContain('All set.')
        const denied = await client.callTool({ name: 'smith_read_session', arguments: { session_id: 's-mine' } })
        expect(denied.isError).toBe(true)
        const bad = await client.callTool({ name: 'smith_start_task', arguments: { title: 'x', task: 'y', mode: 'allow-all' } })
        expect(bad.isError).toBe(true)
        await client.close()
      }
    } finally {
      stop()
    }
  })
})
