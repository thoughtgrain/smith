import { describe, expect, it } from 'bun:test'
import { applyEvent, emptyTranscript, fromStored, isSettled, toolLabel, type Transcript } from './transcript.ts'
import { matchCommands, parseCommand } from './commands.ts'
import { parseMarkdown, toPlain } from './markdown.ts'
import { nextMode } from './connection.ts'

const S = 's1'
const run = (events: Array<Record<string, unknown>>, start: Transcript = emptyTranscript(S)) =>
  events.reduce((t, e) => applyEvent(t, { sessionId: S, ...e } as any), start)

describe('transcript', () => {
  it('streams a reply, then finishes it', () => {
    const t = run([
      { type: 'user_message', message: { id: 'u1', role: 'user', content: 'Hi' }, status: 'processing' },
      { type: 'text_delta', delta: 'Hel', turnId: 'a' },
      { type: 'text_delta', delta: 'lo', turnId: 'a' },
    ])
    expect(t.processing).toBe(true)
    expect(t.items.map(i => i.kind)).toEqual(['user', 'assistant'])
    expect((t.items[1] as any).text).toBe('Hello')
    expect(isSettled(t.items[1])).toBe(false)
    const done = run([{ type: 'text_complete', text: 'Hello there', turnId: 'a', messageId: 'm1' }, { type: 'complete' }], t)
    expect(done.processing).toBe(false)
    expect(done.items[1]).toMatchObject({ kind: 'assistant', id: 'm1', text: 'Hello there', streaming: false })
  })

  it("replaces what I sent with Smith's copy instead of showing it twice", () => {
    const start = { ...emptyTranscript(S), items: [{ kind: 'user' as const, id: 'local-1', text: 'Hi' }] }
    const t = run([{ type: 'user_message', message: { id: 'u9', role: 'user', content: 'Hi' }, status: 'accepted' }], start)
    expect(t.items).toEqual([{ kind: 'user', id: 'u9', text: 'Hi' }])
  })

  it('ignores other sessions', () => {
    const t = emptyTranscript(S)
    expect(applyEvent(t, { type: 'text_delta', sessionId: 'other', delta: 'x' })).toBe(t)
  })

  it('tracks tools, their results and subagent steps', () => {
    const t = run([
      { type: 'tool_start', toolName: 'Read', toolUseId: 't1', toolInput: { file_path: '/p/a.ts' } },
      { type: 'tool_start', toolName: 'Grep', toolUseId: 't2', toolInput: {}, parentToolUseId: 't1' },
      { type: 'tool_result', toolUseId: 't1', toolName: 'Read', result: 'ok' },
    ])
    expect(t.items).toHaveLength(1)
    expect(t.items[0]).toMatchObject({ kind: 'tool', label: 'Read /p/a.ts', status: 'done', children: 1 })
  })

  it('links an approval to the tool waiting on it, and closes it when answered', () => {
    const t = run([
      { type: 'tool_start', toolName: 'Bash', toolUseId: 't1', toolInput: { command: 'rm -rf build' } },
      { type: 'permission_request', request: { requestId: 'r1', toolName: 'Bash', command: 'rm -rf build', description: 'Delete build' } },
    ])
    expect(t.items[1]).toMatchObject({ kind: 'approval', status: 'pending', toolUseId: 't1' })
    const answered = run([{ type: 'permission_resolved', requestId: 'r1', allowed: false }], t)
    expect(answered.items[1]).toMatchObject({ status: 'denied' })
  })

  it('reports errors and stops working', () => {
    const t = run([{ type: 'text_delta', delta: 'x' }, { type: 'typed_error', error: { title: 'Invalid Credentials', message: 'Sign in again' } }])
    expect(t.processing).toBe(false)
    expect(t.items.at(-1)).toMatchObject({ kind: 'notice', level: 'error', text: 'Invalid Credentials: Sign in again' })
  })

  it('drops text the model took back', () => {
    const t = run([{ type: 'text_delta', delta: 'oops', turnId: 'z' }, { type: 'text_discard', turnId: 'z' }])
    expect(t.items).toHaveLength(0)
  })

  it('settles tools left running when a turn is stopped', () => {
    const t = run([{ type: 'tool_start', toolName: 'Bash', toolUseId: 't1', toolInput: { command: 'sleep 100' } }, { type: 'interrupted' }])
    expect(t.items[0]).toMatchObject({ status: 'done' })
    expect(t.items[1]).toMatchObject({ kind: 'notice', text: 'Stopped' })
  })

  it('follows mode and name changes', () => {
    const t = run([{ type: 'permission_mode_changed', permissionMode: 'safe' }, { type: 'title_generated', title: 'Flaky test' }])
    expect(t.mode).toBe('safe')
    expect(t.name).toBe('Flaky test')
  })

  it('reads stored history', () => {
    const t = fromStored({
      id: S, name: 'Old', permissionMode: 'allow-all', workingDirectory: '/p',
      messages: [
        { id: 'a', role: 'user', content: 'Do it' },
        { id: 'b', role: 'tool', toolName: 'Edit', toolUseId: 'e1', toolInput: { file_path: '/p/x.ts' } },
        { id: 'c', role: 'tool', toolName: 'Read', toolUseId: 'e2', parentToolUseId: 'e1' },
        { id: 'd', role: 'assistant', content: 'Done' },
        { id: 'e', role: 'error', content: 'Late failure' },
      ],
    })
    expect(t.mode).toBe('allow-all')
    expect(t.items.map(i => i.kind)).toEqual(['user', 'tool', 'assistant', 'notice'])
    expect(t.items[1]).toMatchObject({ children: 1, label: 'Edit /p/x.ts' })
  })

  it('labels tools by their main argument', () => {
    expect(toolLabel('Bash', { command: 'bun   test\n --watch' })).toBe('Bash bun test --watch')
    expect(toolLabel('Glob', {}, 'Find the tests')).toBe('Glob Find the tests')
    expect(toolLabel('Thing', {})).toBe('Thing')
  })
})

describe('commands', () => {
  it('parses', () => {
    expect(parseCommand('hello')).toBeNull()
    expect(parseCommand('//not a command')).toBeNull()
    expect(parseCommand('/mode execute')).toEqual({ name: 'mode', mode: 'allow-all' })
    expect(parseCommand('/mode')).toEqual({ name: 'mode', mode: undefined })
    expect(parseCommand('/exit')).toEqual({ name: 'quit' })
    expect(parseCommand('/nope')).toEqual({ name: 'unknown', text: '/nope' })
  })
  it('suggests', () => {
    expect(matchCommands('/s').map(c => c.name)).toEqual(['sessions', 'stop'])
    expect(matchCommands('/mode ask')).toEqual([])
    expect(matchCommands('hi')).toEqual([])
  })
  it('cycles modes Explore, Ask, Execute', () => {
    expect(nextMode('safe')).toBe('ask')
    expect(nextMode('ask')).toBe('allow-all')
    expect(nextMode('allow-all')).toBe('safe')
    expect(nextMode('guarded')).toBe('safe')
  })
})

describe('markdown', () => {
  it('parses blocks and inline styles', () => {
    const blocks = parseMarkdown('# Title\n\nSome **bold** and `code` and [a link](https://x.y).\n\n- one\n- two\n\n```ts\nconst a = 1\n```')
    expect(blocks.map(b => b.kind)).toEqual(['heading', 'paragraph', 'list', 'code'])
    const para = blocks[1] as any
    expect(para.spans.find((s: any) => s.text === 'bold').styles).toContain('strong')
    expect(para.spans.find((s: any) => s.text === 'code').styles).toContain('code')
    expect(para.spans.some((s: any) => s.text === ' (https://x.y)')).toBe(true)
  })
  it('turns into plain words for the plain view', () => {
    const text = toPlain('**Done.** See `a.ts`:\n\n```\nx\n```\n\n1. first\n2. second')
    expect(text).toContain('Done. See a.ts:')
    expect(text).toContain('Code:\n    x\nEnd of code.')
    expect(text).toContain('1. first\n2. second')
    expect(text).not.toContain('**')
  })
  it('decodes entities', () => {
    expect(toPlain('a &amp; b "quoted" it\'s')).toBe('a & b "quoted" it\'s')
  })
})
