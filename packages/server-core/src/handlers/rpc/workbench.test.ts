import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { ProjectRegistry } from '@craft-agent/workbench'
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
    registerWorkbenchHandlers(server, deps, new ProjectRegistry(mkdtempSync(path.join(tmpdir(), 'wb-cfg-'))))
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
    registerWorkbenchHandlers(server, deps, new ProjectRegistry(mkdtempSync(path.join(tmpdir(), 'wb-cfg-'))))
    await expect(call(RPC_CHANNELS.workbench.OPEN_FILE, '0000000000000000', 'src/Hero.tsx')).rejects.toThrow('Unknown project')
    const opened = await call<WorkbenchProject>(RPC_CHANNELS.workbench.OPEN_FOLDER, project())
    await expect(call(RPC_CHANNELS.workbench.OPEN_FILE, opened.record.id, '../../x.tsx')).rejects.toThrow('outside the project')
  })
})
