/**
 * A made-up session for tests and screenshots: a Smith stand-in that answers the few calls the
 * views make and lets a test push events. Not used by the app itself.
 */
import { SessionController, type Rpc } from '../connection.ts'
import type { SessionEvent } from '../transcript.ts'

export function fakeCraft() {
  const listeners = new Set<(e: unknown) => void>()
  const calls: Array<[string, unknown[]]> = []
  const rpc: Rpc = {
    on: (_c, cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    invoke: async (channel, ...args) => {
      calls.push([channel, args])
      if (channel === 'sessions:get') return [
        { id: 's1', name: 'Fix the flaky login test', workingDirectory: '/Users/brian/projects/acme', lastMessageAt: 3 },
        { id: 's2', name: 'Draft release notes', workingDirectory: '/Users/brian/projects/site', lastMessageAt: 2, isProcessing: true },
      ]
      if (channel === 'sessions:getMessages') return { id: args[0], name: 'Draft release notes', messages: [{ id: 'x', role: 'user', content: 'Draft the notes' }] }
      return undefined
    },
  }
  const controller = new SessionController(rpc, 'ws1')
  const emit = (e: Omit<SessionEvent, 'sessionId'> & { sessionId?: string }) => {
    for (const cb of listeners) cb({ sessionId: 's1', ...e })
  }
  return { rpc, controller, emit, calls }
}

/** Events for a session in the middle of a change, waiting on an approval. */
export const DEMO_EVENTS: Array<Record<string, unknown>> = [
  { type: 'title_generated', title: 'Fix the flaky login test' },
  { type: 'user_message', message: { id: 'u1', role: 'user', content: 'The login test fails about one run in five. Find out why and fix it.' }, status: 'processing' },
  { type: 'tool_start', toolName: 'Grep', toolUseId: 't1', toolInput: { pattern: 'waitForSession' } },
  { type: 'tool_result', toolUseId: 't1', toolName: 'Grep', result: '3 files' },
  { type: 'tool_start', toolName: 'Read', toolUseId: 't2', toolInput: { file_path: 'tests/login.spec.ts' } },
  { type: 'tool_result', toolUseId: 't2', toolName: 'Read', result: '...' },
  { type: 'tool_start', toolName: 'Task', toolUseId: 't3', toolInput: { description: 'Check how sessions are stored in CI' } },
  { type: 'tool_start', toolName: 'Read', toolUseId: 't3a', toolInput: {}, parentToolUseId: 't3' },
  { type: 'tool_start', toolName: 'Grep', toolUseId: 't3b', toolInput: {}, parentToolUseId: 't3' },
  { type: 'tool_result', toolUseId: 't3', toolName: 'Task', result: 'done' },
  { type: 'tool_start', toolName: 'Bash', toolUseId: 't4', toolInput: { command: 'bun test tests/login.spec.ts --rerun-each 20' } },
  { type: 'tool_result', toolUseId: 't4', toolName: 'Bash', result: '4 failed', isError: true },
  { type: 'text_complete', turnId: 'a1', messageId: 'm1', text: "Found it. The test reads the session **before** the cookie is written, so it only passes when the write wins the race.\n\nThe fix:\n\n1. Wait for `session:ready` instead of a fixed `sleep(200)`\n2. Clear the cookie jar in `beforeEach`, so runs don't share state\n\n```ts\nawait page.waitForEvent('session:ready')\n```" },
  { type: 'tool_start', toolName: 'Edit', toolUseId: 't5', toolInput: { file_path: 'tests/login.spec.ts', old_string: "  await page.click('#sign-in')\n  await sleep(200)\n  const session = await readSession(page)", new_string: "  await page.click('#sign-in')\n  await page.waitForEvent('session:ready')\n  const session = await readSession(page)" } },
  { type: 'permission_request', request: { requestId: 'r1', toolName: 'Edit', description: 'Edit tests/login.spec.ts', canRemember: true } },
]
