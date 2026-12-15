import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildWritingToolCallbacks } from './tool-callbacks'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'writing-tools-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

const tools = () => buildWritingToolCallbacks({ sessionId: 'chat-1', root: () => root })

describe('writing tool callbacks', () => {
  it('creates a titled draft that names the chat that made it', async () => {
    const made = await tools().create('A lighter today', 'First line of the essay.')
    expect(made.path).toBe('A lighter today.md')
    const text = readFileSync(join(root, made.path), 'utf8')
    expect(text).toBe('---\nsession: chat-1\n---\n# A lighter today\n\nFirst line of the essay.\n')
    const [entry] = await tools().list()
    expect(entry).toMatchObject({ path: 'A lighter today.md', title: 'A lighter today', words: expect.any(Number) })
  })

  it('keeps a heading and front matter the text brings', async () => {
    const made = await tools().create('Ignored for the heading', '---\nsource: https://x.test\n---\n# Its own title\n\nBody')
    expect(readFileSync(join(root, made.path), 'utf8')).toBe('---\nsource: https://x.test\nsession: chat-1\n---\n# Its own title\n\nBody\n')
  })

  it('never overwrites: a taken title gets a number', async () => {
    await tools().create('Notes')
    expect((await tools().create('Notes')).path).toBe('Notes 2.md')
  })

  it('writes only over the version it read', async () => {
    const made = await tools().create('Draft', 'One')
    const read = await tools().get(made.path)
    expect(read?.hash).toBe(made.hash)
    // The user types in the editor meanwhile
    writeFileSync(join(root, made.path), `${read!.content}Two\n`)
    const stale = await tools().update(made.path, 'Replaced', made.hash)
    expect(stale).toEqual({ ok: false, conflict: true, hash: expect.any(String) })
    expect(readFileSync(join(root, made.path), 'utf8')).toContain('Two')
    const fresh = await tools().get(made.path)
    const saved = await tools().update(made.path, `${fresh!.content}Three\n`, fresh!.hash)
    expect(saved.ok).toBe(true)
  })

  it('lists newest first and filters by search and folder', async () => {
    await tools().create('Apples', 'about orchards', 'Food')
    await new Promise(r => setTimeout(r, 15))
    await tools().create('Bridges', 'about rivers')
    expect((await tools().list()).map(e => e.title)).toEqual(['Bridges', 'Apples'])
    expect((await tools().list('orchards')).map(e => e.title)).toEqual(['Apples'])
    expect((await tools().list(undefined, 'Food')).map(e => e.path)).toEqual(['Food/Apples.md'])
  })

  it('refuses paths outside the library', async () => {
    await expect(tools().get('../escape.md')).rejects.toThrow()
  })
})
