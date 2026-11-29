import { describe, expect, it } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { NotRunningError, findEndpoint } from './connection.ts'

const dirWith = (info: unknown) => {
  const dir = mkdtempSync(join(tmpdir(), 'smith-tui-'))
  if (info !== undefined) writeFileSync(join(dir, 'local-server.json'), JSON.stringify(info))
  return dir
}

describe('findEndpoint', () => {
  it('prefers flags, then the environment, then the running Smith', () => {
    const dir = dirWith({ url: 'ws://127.0.0.1:9', token: 't', pid: process.pid })
    expect(findEndpoint({ url: 'ws://x', token: 'f', configDir: dir, env: {} }).source).toBe('flags')
    expect(findEndpoint({ configDir: dir, env: { CRAFT_SERVER_URL: 'ws://e' } }).source).toBe('environment')
    expect(findEndpoint({ configDir: dir, env: {} })).toEqual({ url: 'ws://127.0.0.1:9', token: 't', source: 'smith' })
  })
  it("says Smith isn't running when there's no file or its process is gone", () => {
    expect(() => findEndpoint({ configDir: dirWith(undefined), env: {} })).toThrow(NotRunningError)
    expect(() => findEndpoint({ configDir: dirWith({ url: 'ws://127.0.0.1:9', token: 't', pid: 999999 }), env: {} })).toThrow("isn't running")
  })
  it('refuses an address that is not this Mac', () => {
    expect(() => findEndpoint({ configDir: dirWith({ url: 'ws://192.168.1.5:9100', token: 't', pid: process.pid }), env: {} })).toThrow('other than this Mac')
  })
})
