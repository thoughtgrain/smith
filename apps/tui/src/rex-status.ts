/**
 * Tells Rex what this Smith session is doing, so its tab shows when Smith is working, waiting on
 * me, finished or failed, even while I'm in another tab (docs/terminal.md → Rex).
 *
 * Rex's status protocol is an escape sequence a program prints (OSC 7501):
 *   ESC ] 7501 ; state=<idle|working|blocked|done|error|clear>[:kind=permission|question|auth]
 *              :app=smith[:title=<base64>][:msg=<base64>] ESC \
 * `title` and `msg` are base64 UTF-8; a sequence stays under 4,096 bytes. Rex drops `working` and
 * `blocked` on its own at the next prompt; `done` and `error` stay until I've seen them.
 *
 * Only inside Rex (it sets REX_BLOCK in its terminals), and only when the state changes. Pure,
 * apart from the writer it's given.
 */

import type { Transcript } from './transcript.ts'

export type RexKind = 'permission' | 'question' | 'auth'

export interface RexStatus {
  state: 'idle' | 'working' | 'blocked' | 'done' | 'error' | 'clear'
  kind?: RexKind
  msg?: string
}

const MAX_TEXT = 300

export function inRex(env: Record<string, string | undefined>): boolean {
  return !!env.REX_BLOCK
}

/** What the tab should say for a transcript */
export function rexStatus(t: Transcript | null): RexStatus {
  if (!t) return { state: 'idle' }
  const pending = t.items.findLast(i => i.kind === 'approval' && i.status === 'pending')
  if (pending && pending.kind === 'approval') {
    const what = pending.request.command ?? pending.request.description ?? ''
    return { state: 'blocked', kind: 'permission', msg: `Allow ${pending.request.toolName}${what ? `: ${what}` : ''}?` }
  }
  if (t.waitingFor === 'question') return { state: 'blocked', kind: 'question', msg: 'A plan is ready to review' }
  if (t.waitingFor === 'auth') return { state: 'blocked', kind: 'auth', msg: 'Smith needs a sign-in' }
  if (t.processing) return { state: 'working', ...(t.status ? { msg: t.status } : {}) }
  if (t.outcome) return { state: t.outcome }
  return { state: 'idle' }
}

const b64 = (text: string) => Buffer.from(text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text, 'utf8').toString('base64')

/** The escape sequence for a status */
export function osc7501(status: RexStatus, title?: string): string {
  const fields = [`state=${status.state}`]
  if (status.kind) fields.push(`kind=${status.kind}`)
  fields.push('app=smith')
  if (title && status.state !== 'clear') fields.push(`title=${b64(title)}`)
  if (status.msg && status.state !== 'clear') fields.push(`msg=${b64(status.msg)}`)
  return `\x1b]7501;${fields.join(':')}\x1b\\`
}

/** A listener for the session controller that writes a sequence whenever the status changes */
export function rexReporter(write: (text: string) => void): { update: (t: Transcript | null) => void; clear: () => void } {
  let last = ''
  return {
    update(t) {
      const seq = osc7501(rexStatus(t), t?.name)
      if (seq !== last) {
        last = seq
        write(seq)
      }
    },
    clear() {
      write(osc7501({ state: 'clear' }))
      last = ''
    },
  }
}
