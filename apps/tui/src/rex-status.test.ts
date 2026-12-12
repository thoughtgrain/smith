import { describe, expect, test } from 'bun:test'
import { applyEvent, emptyTranscript } from './transcript.ts'
import { inRex, osc7501, rexReporter, rexStatus } from './rex-status.ts'

const ev = (type: string, extra: Record<string, unknown> = {}) => ({ type, sessionId: 's1', ...extra })
const decode = (seq: string, field: string) => {
  const m = new RegExp(`${field}=([^:\\x1b]+)`).exec(seq)
  return m ? Buffer.from(m[1]!, 'base64').toString('utf8') : null
}

describe("Rex's tab status", () => {
  test('only inside Rex', () => {
    expect(inRex({ REX_BLOCK: 'b1' })).toBe(true)
    expect(inRex({})).toBe(false)
  })

  test('follows the session: working, waiting on a permission, done, then working again', () => {
    let t = emptyTranscript('s1', 'Fix login')
    expect(rexStatus(t)).toEqual({ state: 'idle' })
    t = applyEvent(t, ev('user_message', { message: { id: 'u1', role: 'user', content: 'go' }, status: 'processing' }))
    expect(rexStatus(t).state).toBe('working')
    t = applyEvent(t, ev('permission_request', { request: { requestId: 'r1', toolName: 'Bash', command: 'rm -rf build', description: 'Remove build' } }))
    expect(rexStatus(t)).toEqual({ state: 'blocked', kind: 'permission', msg: 'Allow Bash: rm -rf build?' })
    t = applyEvent(t, ev('permission_resolved', { requestId: 'r1', allowed: true }))
    t = applyEvent(t, ev('complete'))
    expect(rexStatus(t)).toEqual({ state: 'done' })
    t = applyEvent(t, ev('user_message', { message: { id: 'u2', role: 'user', content: 'more' }, status: 'processing' }))
    expect(rexStatus(t).state).toBe('working')
  })

  test('a plan to review, a sign-in and a failure', () => {
    const base = emptyTranscript('s1')
    expect(rexStatus(applyEvent(base, ev('plan_submitted')))).toMatchObject({ state: 'blocked', kind: 'question' })
    expect(rexStatus(applyEvent(base, ev('auth_request')))).toMatchObject({ state: 'blocked', kind: 'auth' })
    expect(rexStatus(applyEvent(applyEvent(base, ev('error', { error: 'boom' })), ev('complete')))).toEqual({ state: 'error' })
  })

  test('the sequence: fields in order, text base64, clear carries no text', () => {
    const seq = osc7501({ state: 'blocked', kind: 'permission', msg: 'Allow Bash?' }, 'Fix login')
    expect(seq.startsWith('\x1b]7501;state=blocked:kind=permission:app=smith:title=')).toBe(true)
    expect(seq.endsWith('\x1b\\')).toBe(true)
    expect(decode(seq, 'msg')).toBe('Allow Bash?')
    expect(decode(seq, 'title')).toBe('Fix login')
    expect(osc7501({ state: 'clear' }, 'x')).toBe('\x1b]7501;state=clear:app=smith\x1b\\')
    expect(osc7501({ state: 'working', msg: 'é'.repeat(5000) }).length).toBeLessThan(4096)
  })

  test('writes only when the status changes', () => {
    const out: string[] = []
    const r = rexReporter(s => out.push(s))
    const t = emptyTranscript('s1')
    r.update(t)
    r.update({ ...t })
    expect(out).toHaveLength(1)
    r.update({ ...t, processing: true })
    expect(out).toHaveLength(2)
    r.clear()
    expect(out.at(-1)).toContain('state=clear')
  })
})
