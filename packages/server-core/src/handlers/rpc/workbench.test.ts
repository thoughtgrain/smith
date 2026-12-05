import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { ProjectRegistry } from '@craft-agent/workbench'
import { TurnStore, type WorkbenchAskResult, type WorkbenchTurn } from '@craft-agent/workbench/agent'
import { registerWorkbenchHandlers, type WorkbenchProject, type WorkbenchWriteResult } from './workbench'

const TAILWIND = path.resolve(import.meta.dir, '../../../../../node_modules/tailwindcss')

function fakeServer() {
  const handlers = new Map<string, (ctx: unknown, ...args: any[]) => Promise<unknown>>()
  return {
    server: { handle: (channel: string, fn: (ctx: unknown, ...args: any[]) => Promise<unknown>) => handlers.set(channel, fn) } as any,
    call: <T>(channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args) as Promise<T>,
    channels: () => [...handlers.keys()],
  }
}

function project(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'wb-rpc-'))
  mkdirSync(path.join(root, 'src'), { recursive: true })
  mkdirSync(path.join(root, 'node_modules'))
  symlinkSync(TAILWIND, path.join(root, 'node_modules/tailwindcss'))
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { react: '19' } }))
  writeFileSync(path.join(root, 'src/app.css'), '@import "tailwindcss";\n@theme { --color-ink: #222; }\n')
  writeFileSync(path.join(root, 'src/Hero.tsx'), 'export function Hero() {\n  return <section className="flex p-4"><h1 className="text-ink">Hi</h1></section>\n}\n')
  return root
}

describe('workbench rpc', () => {
  const deps = { platform: { logger: { info() {}, warn() {}, error() {}, debug() {} } } } as any

  test('opens a folder, lists it, opens a file and writes an edit', async () => {
    const { server, call, channels } = fakeServer()
    registerWorkbenchHandlers(server, deps, new ProjectRegistry(mkdtempSync(path.join(tmpdir(), 'wb-cfg-'))), new TurnStore(mkdtempSync(path.join(tmpdir(), 'wb-turns-'))))
    expect(channels().sort()).toEqual(Object.values(RPC_CHANNELS.workbench).sort())

    const root = project()
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, root)
    expect(opened.scan).toMatchObject({ framework: 'react', styling: 'tailwind-v4', canvasFiles: ['src/Hero.tsx'] })
    const listed = await call<Array<{ id: string; missing: boolean }>>(RPC_CHANNELS.workbench.LIST_PROJECTS)
    expect(listed).toMatchObject([{ id: opened.record.id, missing: false }])

    const doc = await call<{ version: string; frames: Array<{ name: string }>; css: string }>(RPC_CHANNELS.workbench.OPEN_FILE, opened.record.id, 'src/Hero.tsx')
    expect(doc.frames[0]!.name).toBe('Hero')
    expect(doc.css).toContain('.text-ink')

    const written = await call<WorkbenchWriteResult>(RPC_CHANNELS.workbench.WRITE_EDITS, opened.record.id, 'src/Hero.tsx', doc.version, [{ op: 'setClasses', id: 'r0', add: ['p-8'], remove: ['p-4'] }])
    expect(written.ok).toBe(true)
    expect(readFileSync(path.join(root, 'src/Hero.tsx'), 'utf8')).toContain('className="flex p-8"')

    // The old version no longer matches: nothing is written and the new document comes back
    const stale = await call<WorkbenchWriteResult>(RPC_CHANNELS.workbench.WRITE_EDITS, opened.record.id, 'src/Hero.tsx', doc.version, [{ op: 'setText', id: 'r0.0.0', text: 'Bye' }])
    expect(stale).toMatchObject({ ok: false, reason: 'changed' })
    expect(readFileSync(path.join(root, 'src/Hero.tsx'), 'utf8')).toContain('>Hi<')
  })

  test('refuses unknown projects and paths outside the root', async () => {
    const { server, call } = fakeServer()
    registerWorkbenchHandlers(server, deps, new ProjectRegistry(mkdtempSync(path.join(tmpdir(), 'wb-cfg-'))), new TurnStore(mkdtempSync(path.join(tmpdir(), 'wb-turns-'))))
    await expect(call(RPC_CHANNELS.workbench.OPEN_FILE, '0000000000000000', 'src/Hero.tsx')).rejects.toThrow('Unknown project')
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, project())
    await expect(call(RPC_CHANNELS.workbench.OPEN_FILE, opened.record.id, '../../x.tsx')).rejects.toThrow('outside the project')
  })

  // ─── the ask bar and the edit model ──────────────────────────────────────

  const LOCAL = { slug: 'qwen-agent', name: 'Qwen', providerType: 'pi_compat', authType: 'none', baseUrl: 'http://127.0.0.1:8000/v1', defaultModel: 'qwen' } as any

  /** A session manager that records what it was asked and lets a test end the turn */
  function fakeSessions(reply = '') {
    const listeners: Array<(id: string) => void> = []
    const created: any[] = []
    const sent: Array<{ id: string; text: string }> = []
    const prompts: string[] = []
    return {
      created, sent, prompts,
      endTurn: (id: string) => listeners.forEach(l => l(id)),
      manager: {
        onTurnComplete: (l: (id: string) => void) => { listeners.push(l); return () => undefined },
        createSession: async (workspaceId: string, options: any) => { created.push({ workspaceId, ...options }); return { id: `s${created.length}` } },
        sendMessage: async (id: string, text: string) => { sent.push({ id, text }) },
        getSessionSnapshot: () => ({ isProcessing: true }),
        runUtilityCompletion: async (_ws: string, prompt: string) => { prompts.push(prompt); return reply },
      },
    }
  }

  function setup(options: { connection?: any; reply?: string } = {}) {
    const { server, call } = fakeServer()
    const sessions = fakeSessions(options.reply)
    const env = { connection: () => ('connection' in options ? options.connection : LOCAL), workspaces: () => [{ id: 'ws1' }] }
    registerWorkbenchHandlers(
      server,
      { ...deps, sessionManager: sessions.manager },
      new ProjectRegistry(mkdtempSync(path.join(tmpdir(), 'wb-cfg-'))),
      new TurnStore(mkdtempSync(path.join(tmpdir(), 'wb-turns-'))),
      env,
    )
    return { call, sessions }
  }

  async function until(call: any, id: string, status: string): Promise<WorkbenchTurn> {
    for (let i = 0; i < 200; i++) {
      const turn = await call(RPC_CHANNELS.workbench.GET_TURN, id) as WorkbenchTurn
      if (turn.status === status) return turn
      await new Promise(r => setTimeout(r, 10))
    }
    throw new Error(`turn never reached ${status}`)
  }

  test('an ask starts a Coding-mode chat in the project on the agent model, then waits for keep or skip', async () => {
    const { call, sessions } = setup()
    const root = project()
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, root)
    const asked = await call<WorkbenchAskResult>(RPC_CHANNELS.workbench.ASK, opened.record.id, { kind: 'layer', file: 'src/Hero.tsx', layerId: 'r0' }, 'Make it roomier')
    expect(asked.ok).toBe(true)
    if (!asked.ok) return
    expect(sessions.created[0]).toMatchObject({ workspaceId: 'ws1', workingDirectory: root, llmConnection: 'qwen-agent', model: 'qwen', codingMode: true, permissionMode: 'ask' })
    expect(sessions.sent[0]!.text).toStartWith('Make it roomier')
    expect(sessions.sent[0]!.text).toContain('<section className="flex p-4">')

    // A second ask waits while this one runs
    const busy = await call<WorkbenchAskResult>(RPC_CHANNELS.workbench.ASK, opened.record.id, { kind: 'project' }, 'Another')
    expect(busy).toMatchObject({ ok: false, reason: 'busy' })

    // The chat changes a file and adds one with an unnamed icon button, then its turn ends
    writeFileSync(path.join(root, 'src/Hero.tsx'), 'export function Hero() {\n  return <section className="flex p-8"><h1 className="text-ink">Hi</h1></section>\n}\n')
    writeFileSync(path.join(root, 'src/Close.tsx'), 'export const Close = () => <button><XIcon /></button>\n')
    sessions.endTurn(asked.turn.sessionId)
    const ready = await until(call, asked.turn.id, 'ready')
    expect(ready.changes.map(c => [c.file, c.kind])).toEqual([['src/Close.tsx', 'added'], ['src/Hero.tsx', 'modified']])
    expect(ready.checks.find(c => c.id === 'parse')?.status).toBe('pass')
    expect(ready.checks.find(c => c.id === 'names')?.problems).toMatchObject([{ file: 'src/Close.tsx', line: 1 }])

    // Skip puts the project back
    const skipped = await call<WorkbenchTurn>(RPC_CHANNELS.workbench.SKIP_TURN, asked.turn.id)
    expect(skipped.status).toBe('skipped')
    expect(skipped.restored?.sort()).toEqual(['src/Close.tsx', 'src/Hero.tsx'])
    expect(readFileSync(path.join(root, 'src/Hero.tsx'), 'utf8')).toContain('flex p-4')

    // A later turn that's kept stays
    const again = await call<WorkbenchAskResult>(RPC_CHANNELS.workbench.ASK, opened.record.id, { kind: 'page', file: 'src/Hero.tsx' }, 'Bigger heading')
    if (!again.ok) throw new Error('second ask refused')
    writeFileSync(path.join(root, 'src/Hero.tsx'), 'export function Hero() {\n  return <section className="flex p-4"><h1 className="text-ink text-4xl">Hi</h1></section>\n}\n')
    sessions.endTurn(again.turn.sessionId)
    await until(call, again.turn.id, 'ready')
    expect((await call<WorkbenchTurn>(RPC_CHANNELS.workbench.KEEP_TURN, again.turn.id)).status).toBe('kept')
    expect(readFileSync(path.join(root, 'src/Hero.tsx'), 'utf8')).toContain('text-4xl')
    const listed = await call<WorkbenchTurn[]>(RPC_CHANNELS.workbench.LIST_TURNS, opened.record.id)
    expect(listed.map(t => t.status)).toEqual(['kept', 'skipped'])
  })

  test('with no local agent model the ask says so and starts nothing', async () => {
    const { call, sessions } = setup({ connection: null })
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, project())
    const asked = await call<WorkbenchAskResult>(RPC_CHANNELS.workbench.ASK, opened.record.id, { kind: 'project' }, 'Anything')
    expect(asked).toMatchObject({ ok: false, reason: 'noAgentModel' })
    expect(sessions.created).toEqual([])
  })

  function runtimeClassProject(): string {
    const root = project()
    writeFileSync(path.join(root, 'src/Card.tsx'), 'const styles = { card: "rounded-lg p-4" }\n\nexport function Card() {\n  return <div className={styles.card}>Hi</div>\n}\n')
    return root
  }

  test('a className built at runtime goes to the edit model, and its checked answer is written', async () => {
    const { call, sessions } = setup({ reply: '{"search": "\\"rounded-lg p-4\\"", "replace": "\\"rounded-lg p-6\\""}' })
    const root = runtimeClassProject()
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, root)
    const doc = await call<{ version: string }>(RPC_CHANNELS.workbench.OPEN_FILE, opened.record.id, 'src/Card.tsx')
    const written = await call<WorkbenchWriteResult>(RPC_CHANNELS.workbench.WRITE_EDITS, opened.record.id, 'src/Card.tsx', doc.version, [{ op: 'setClasses', id: 'r0', add: ['p-6'], remove: ['p-4'] }])
    expect(written).toMatchObject({ ok: true, byModel: [{ index: 0, outcome: { ok: true } }] })
    expect(sessions.prompts[0]).toContain('Add these classes to it: p-6')
    expect(readFileSync(path.join(root, 'src/Card.tsx'), 'utf8')).toContain('card: "rounded-lg p-6"')
  })

  test("the edit model's answer is refused when it changes more than asked", async () => {
    const { call } = setup({ reply: '{"search": "\\"rounded-lg p-4\\"", "replace": "\\"rounded-xl p-6\\""}' })
    const root = runtimeClassProject()
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, root)
    const doc = await call<{ version: string }>(RPC_CHANNELS.workbench.OPEN_FILE, opened.record.id, 'src/Card.tsx')
    const written = await call<WorkbenchWriteResult>(RPC_CHANNELS.workbench.WRITE_EDITS, opened.record.id, 'src/Card.tsx', doc.version, [{ op: 'setClasses', id: 'r0', add: ['p-6'], remove: ['p-4'] }])
    expect(written).toMatchObject({ ok: true, linesChanged: 0, byModel: [{ index: 0, outcome: { ok: false, reason: 'invalid' } }] })
    expect(readFileSync(path.join(root, 'src/Card.tsx'), 'utf8')).toContain('card: "rounded-lg p-4"')
  })

  test('without an edit model, a runtime className says why it was not written', async () => {
    const { call } = setup({ connection: null })
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, runtimeClassProject())
    const doc = await call<{ version: string }>(RPC_CHANNELS.workbench.OPEN_FILE, opened.record.id, 'src/Card.tsx')
    const written = await call<WorkbenchWriteResult>(RPC_CHANNELS.workbench.WRITE_EDITS, opened.record.id, 'src/Card.tsx', doc.version, [{ op: 'setClasses', id: 'r0', add: ['p-6'], remove: ['p-4'] }])
    expect(written).toMatchObject({ ok: true, byModel: [{ index: 0, outcome: { ok: false, reason: 'noEditModel' } }] })
  })

  test('a kept turn is history: tied to the layer it changed, and revertable on its own', async () => {
    const { call, sessions } = setup()
    const root = project()
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, root)
    const asked = await call<WorkbenchAskResult>(RPC_CHANNELS.workbench.ASK, opened.record.id, { kind: 'page', file: 'src/Hero.tsx' }, 'Bigger heading')
    if (!asked.ok) throw new Error('ask refused')
    writeFileSync(path.join(root, 'src/Hero.tsx'), 'export function Hero() {\n  return <section className="flex p-4"><h1 className="text-ink text-4xl">Hi</h1></section>\n}\n')
    sessions.endTurn(asked.turn.sessionId)
    const ready = await until(call, asked.turn.id, 'ready')
    // Both layers open on the line it changed
    expect(ready.anchors?.map(a => a.tag)).toEqual(['section', 'h1'])
    await call(RPC_CHANNELS.workbench.KEEP_TURN, asked.turn.id)

    const anchors = await call<any[]>(RPC_CHANNELS.workbench.FILE_HISTORY, opened.record.id, 'src/Hero.tsx')
    expect(anchors.map(a => [a.tag, a.state, a.nodeId])).toEqual([['section', 'exact', 'r0'], ['h1', 'exact', 'r0.0']])

    // A later edit elsewhere in the file stays when the turn is reverted
    writeFileSync(path.join(root, 'src/Hero.tsx'), 'export function Hero() {\n  return <section className="flex p-4"><h1 className="text-ink text-4xl">Hi</h1></section>\n}\n\nexport const later = 1\n')
    const reverted = await call<WorkbenchTurn>(RPC_CHANNELS.workbench.REVERT_TURN, asked.turn.id)
    expect(reverted).toMatchObject({ status: 'reverted', restored: ['src/Hero.tsx'], conflicts: [] })
    const now = readFileSync(path.join(root, 'src/Hero.tsx'), 'utf8')
    expect(now).toContain('<section className="flex p-4">')
    expect(now).not.toContain('text-4xl')
    expect(now).toContain('export const later = 1')
    // A reverted turn is no longer tied to layers
    expect(await call<unknown[]>(RPC_CHANNELS.workbench.FILE_HISTORY, opened.record.id, 'src/Hero.tsx')).toEqual([])
  })

  // With jj: each kept turn is its own change with the thread trailer, and revert abandons it.
  // Needs jj ≥ 0.45 (WORKBENCH_JJ or on PATH); skipped where it isn't installed.
  const JJ = process.env.WORKBENCH_JJ ?? 'jj'
  const hasJj = spawnSync(JJ, ['--version']).status === 0
  test.skipIf(!hasJj)('with jj, a kept turn is a jj change and reverting it keeps later turns', async () => {
    const { call, sessions } = setup()
    const root = project()
    writeFileSync(path.join(root, '.gitignore'), 'node_modules\n')
    const jj = (...args: string[]) => {
      const r = spawnSync(JJ, ['--no-pager', '--color=never', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, JJ_USER: 'Test', JJ_EMAIL: 'test@localhost' } })
      if (r.status !== 0) throw new Error(r.stderr)
      return r.stdout
    }
    jj('git', 'init', '--colocate')
    jj('describe', '-m', 'start')
    jj('new')
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, root)

    const turn = async (text: string, source: string) => {
      const asked = await call<WorkbenchAskResult>(RPC_CHANNELS.workbench.ASK, opened.record.id, { kind: 'project' }, text)
      if (!asked.ok) throw new Error(asked.message)
      writeFileSync(path.join(root, 'src/Hero.tsx'), source)
      sessions.endTurn(asked.turn.sessionId)
      await until(call, asked.turn.id, 'ready')
      return call<WorkbenchTurn>(RPC_CHANNELS.workbench.KEEP_TURN, asked.turn.id)
    }
    const first = await turn('Padding', 'export function Hero() {\n  return <section className="flex p-8"><h1 className="text-ink">Hi</h1></section>\n}\n')
    const second = await turn('Footer', 'export function Hero() {\n  return <section className="flex p-8"><h1 className="text-ink">Hi</h1></section>\n}\n\nexport const Footer = () => <footer>Bye</footer>\n')
    expect(first.jjChange).toBeTruthy()
    expect(jj('log', '--no-graph', '-r', first.jjChange!, '-T', 'description')).toContain(`Workbench-Thread: ${first.id}`)

    const reverted = await call<WorkbenchTurn>(RPC_CHANNELS.workbench.REVERT_TURN, first.id)
    expect(reverted.status).toBe('reverted')
    const now = readFileSync(path.join(root, 'src/Hero.tsx'), 'utf8')
    expect(now).toContain('flex p-4')
    expect(now).toContain('export const Footer')
    expect(second.jjChange).toBeTruthy()
  })
})
