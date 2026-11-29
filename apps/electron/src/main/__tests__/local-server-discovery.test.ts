import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, statSync, writeFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { localServerPath, removeLocalServerInfo, writeLocalServerInfo } from '../local-server-discovery'

describe('local-server.json', () => {
  it('writes the loopback address, readable only by me', () => {
    const dir = mkdtempSync(join(tmpdir(), 'craft-ls-'))
    writeLocalServerInfo({ port: 4321, token: 'tok', version: '1.0', tls: false }, dir)
    const info = JSON.parse(readFileSync(localServerPath(dir), 'utf8'))
    expect(info).toMatchObject({ url: 'ws://127.0.0.1:4321', token: 'tok', pid: process.pid })
    expect(statSync(localServerPath(dir)).mode & 0o777).toBe(0o600)
  })

  it("only removes the file if it's still this Craft's", () => {
    const dir = mkdtempSync(join(tmpdir(), 'craft-ls-'))
    writeFileSync(localServerPath(dir), JSON.stringify({ url: 'ws://127.0.0.1:1', token: 'x', pid: process.pid + 1 }))
    removeLocalServerInfo(dir)
    expect(existsSync(localServerPath(dir))).toBe(true)
    writeLocalServerInfo({ port: 1, token: 'x', version: '1', tls: false }, dir)
    removeLocalServerInfo(dir)
    expect(existsSync(localServerPath(dir))).toBe(false)
  })
})
