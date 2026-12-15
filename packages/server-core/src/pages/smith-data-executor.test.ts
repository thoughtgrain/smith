import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { Session } from '@craft-agent/shared/protocol'
import { createDrawing } from '@craft-agent/shared/drawings'
import { createProject } from '@craft-agent/shared/projects'
import { createWritingDraft } from '@craft-agent/shared/writing'
import { createPagesSmithExecutor } from './smith-data-executor'

let root: string
let writing: string
const signal = new AbortController().signal

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'smith-data-ws-'))
  writing = mkdtempSync(join(tmpdir(), 'smith-data-writing-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(writing, { recursive: true, force: true })
})

const session = (over: Partial<Session>): Session => ({
  id: 's', workspaceId: 'ws', createdAt: 1, lastUsedAt: 1, messages: [], ...over,
} as Session)

function executor(sessions: Session[], full: Record<string, Session['messages']> = {}) {
  return createPagesSmithExecutor({
    workspaceId: 'ws',
    workspaceRootPath: root,
    sessions: {
      getSessions: () => sessions,
      getSession: async id => { const s = sessions.find(x => x.id === id); return s ? { ...s, messages: full[id] ?? [] } : null },
    },
    writingRoot: async () => writing,
    knowledgeRoot: () => join(root, 'Knowledge'),
  })
}

describe('Smith data for pages', () => {
  it('lists chats newest first, leaves hidden ones out, and filters by project', async () => {
    const run = executor([
      session({ id: 'a', name: 'Trail launch', projectId: 'trail', lastMessageAt: 30, preview: 'Plan the launch' }),
      session({ id: 'b', name: 'Taxes', projectId: 'tax', lastMessageAt: 20 }),
      session({ id: 'h', name: 'Task internals', hidden: true, lastMessageAt: 40 }),
    ])
    const all = await run({ dataset: 'chats', op: 'list', query: { limit: 50 } }, { signal }) as { items: Array<{ id: string; opening?: string; open: unknown }> }
    expect(all.items.map(c => c.id)).toEqual(['a', 'b'])
    expect(all.items[0]!.opening).toBe('Plan the launch')
    expect(all.items[0]!.open).toEqual({ type: 'chat', id: 'a' })
    const trail = await run({ dataset: 'chats', op: 'list', query: { limit: 50, projectId: 'trail' } }, { signal }) as { items: unknown[] }
    expect(trail.items).toHaveLength(1)
  })

  it('a transcript names tools but never carries their input or output, and skips hidden notices', async () => {
    const run = executor([session({ id: 'a', name: 'Keys' })], {
      a: [
        { id: '1', role: 'user', content: 'Check my config', timestamp: 1 },
        { id: '2', role: 'tool', content: 'API_KEY=sk-live-123', toolName: 'Read', toolInput: { path: '.env' }, timestamp: 2 },
        { id: '3', role: 'user', content: 'notice', hidden: true, timestamp: 3 },
        { id: '4', role: 'assistant', content: 'Your config looks fine.', timestamp: 4 },
      ] as Session['messages'],
    })
    const t = await run({ dataset: 'transcripts', op: 'get', id: 'a', query: {} }, { signal })
    expect(JSON.stringify(t)).not.toContain('sk-live')
    expect(JSON.stringify(t)).not.toContain('.env')
    expect((t as { messages: unknown[] }).messages).toEqual([
      { role: 'user', text: 'Check my config', at: 1 },
      { role: 'tool', tool: 'Read', at: 2 },
      { role: 'assistant', text: 'Your config looks fine.', at: 4 },
    ])
  })

  it('a project-scoped read can’t reach a chat in another project, even by id', async () => {
    const run = executor([session({ id: 'b', projectId: 'tax' })])
    await expect(run({ dataset: 'transcripts', op: 'get', id: 'b', query: { projectId: 'trail' } }, { signal })).rejects.toThrow('no such chat')
  })

  it('reads a draft only by a path the library lists', async () => {
    const path = await createWritingDraft(writing, 'Ridge notes', '', new Date(), '---\nsession: s1\n---\n# Ridge notes\n\nWind all day.\n')
    writeFileSync(join(root, 'secret.txt'), 'no')
    const run = executor([])
    const draft = await run({ dataset: 'drafts', op: 'get', id: path, query: {} }, { signal }) as { text: string; title: string }
    expect(draft.title).toBe('Ridge notes')
    expect(draft.text).toContain('Wind all day.')
    expect(draft.text).not.toContain('session:')
    await expect(run({ dataset: 'drafts', op: 'get', id: '../secret.txt', query: {} }, { signal })).rejects.toThrow('no such draft')
  })

  it('drawings come back with epoch times, and the thumbnail only on get', async () => {
    const made = createDrawing(root, 'Onboarding')
    const run = executor([])
    const list = await run({ dataset: 'drawings', op: 'list', query: { limit: 10 } }, { signal }) as { items: Array<Record<string, unknown>> }
    expect(typeof list.items[0]!.updatedAt).toBe('number')
    expect(list.items[0]).not.toHaveProperty('thumbnailSvg')
    const one = await run({ dataset: 'drawings', op: 'get', id: made.slug, query: {} }, { signal }) as Record<string, unknown>
    expect(one).toHaveProperty('thumbnailSvg', null)
  })

  it('projects count their chats', async () => {
    const p = createProject(root, { name: 'Trail app' })
    const run = executor([session({ id: 'a', projectId: p.id }), session({ id: 'b' })])
    const list = await run({ dataset: 'projects', op: 'list', query: { limit: 10 } }, { signal }) as { items: Array<{ name: string; chats: number; pages: number }> }
    expect(list.items).toEqual([expect.objectContaining({ name: 'Trail app', chats: 1, pages: 0 })])
  })

  it('reports truncation when the limit cut the list', async () => {
    const run = executor([session({ id: 'a', lastMessageAt: 2 }), session({ id: 'b', lastMessageAt: 1 })])
    const out = await run({ dataset: 'chats', op: 'list', query: { limit: 1 } }, { signal }) as { items: unknown[]; truncated: boolean }
    expect(out.items).toHaveLength(1)
    expect(out.truncated).toBe(true)
  })
})
