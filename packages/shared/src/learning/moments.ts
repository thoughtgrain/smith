/**
 * Finding the moments worth asking about in a chat's stored messages. Pure; tested in
 * __tests__/moments.test.ts.
 *
 * Signals, strongest first:
 * - corrected: you told Smith it was wrong right after a reply ("no", "that's not", "actually", …)
 * - stopped: you pressed Stop on a reply ("Response interrupted")
 * - failed: the turn ended on an error
 * - tools-failed: three or more tool calls failed in one turn
 * - left: Smith asked you something and the chat went quiet for half a day or more
 */

import { MOMENT_TEXT_MAX, type Moment, type MomentKind } from './types.ts'

/** The fields of a stored message this reads. */
export interface MomentMessage {
  type: string
  content: string
  timestamp?: number
  isError?: boolean
  isIntermediate?: boolean
  errorTitle?: string
}

export interface MomentSession {
  workspaceId: string
  sessionId: string
  sessionName: string
  projectId?: string
}

const BASE_SCORE: Record<MomentKind, number> = {
  corrected: 100,
  stopped: 80,
  failed: 60,
  'tools-failed': 40,
  left: 30,
}

/** How a correction usually starts, in the languages Smith ships. */
const CORRECTION = new RegExp(
  [
    String.raw`^(no|nope|nah)\b`,
    String.raw`^(that'?s|that is|this is|it'?s) (not|wrong|incorrect)`,
    String.raw`^(wrong|incorrect|not quite|not what i)`,
    String.raw`^actually\b`,
    String.raw`^(i said|i asked|i meant|i told you)`,
    String.raw`^(don'?t|do not|stop|why did you|you didn'?t|you did not|you forgot|you missed)\b`,
    String.raw`^(instead|rather)\b`,
    String.raw`^(nein|falsch|eigentlich)\b`,
    String.raw`^(no es|incorrecto|en realidad)\b`,
    String.raw`^(nem|rossz)\b`,
    String.raw`^(nie|źle|właściwie)\b`,
    String.raw`^(違う|ちがう|いいえ)`,
    String.raw`^(不对|不是|错了)`,
  ].join('|'),
  'i',
)

const LEFT_AFTER_MS = 12 * 60 * 60 * 1000

export function trimText(text: string, max = MOMENT_TEXT_MAX): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`
}

export function looksLikeCorrection(text: string): boolean {
  return CORRECTION.test(text.trim().replace(/[\u2018\u2019]/g, "'"))
}

/** The final reply text before index `i` (skipping tool rows and in-between steps). */
function lastReplyBefore(messages: readonly MomentMessage[], i: number): MomentMessage | null {
  for (let j = i - 1; j >= 0; j--) {
    const m = messages[j]!
    if (m.type === 'user') return null
    if (m.type === 'assistant' && !m.isIntermediate && m.content.trim()) return m
  }
  return null
}

/** The user message that started the turn containing index `i`. */
function turnStart(messages: readonly MomentMessage[], i: number): MomentMessage | null {
  for (let j = i; j >= 0; j--) if (messages[j]!.type === 'user') return messages[j]!
  return null
}

/**
 * Every moment in one chat between `since` and `until` (ms). `now` decides whether a quiet chat
 * counts as left.
 */
export function findMoments(
  session: MomentSession,
  messages: readonly MomentMessage[],
  opts: { since: number; until: number; now: number },
): Moment[] {
  const out: Moment[] = []
  const inWindow = (at: number | undefined) => at != null && at >= opts.since && at < opts.until
  const base = { workspaceId: session.workspaceId, sessionId: session.sessionId, sessionName: session.sessionName, ...(session.projectId ? { projectId: session.projectId } : {}) }

  let toolFailures = 0
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!
    if (m.type === 'user') toolFailures = 0

    if (m.type === 'user' && inWindow(m.timestamp) && looksLikeCorrection(m.content)) {
      const reply = lastReplyBefore(messages, i)
      if (reply) {
        out.push({ ...base, kind: 'corrected', at: m.timestamp!, userText: trimText(m.content), assistantText: trimText(reply.content), score: BASE_SCORE.corrected })
      }
    }

    if (m.type === 'info' && m.content === 'Response interrupted' && inWindow(m.timestamp)) {
      const start = turnStart(messages, i)
      const reply = lastReplyBefore(messages, i + 1)
      out.push({
        ...base, kind: 'stopped', at: m.timestamp!,
        ...(start ? { userText: trimText(start.content) } : {}),
        ...(reply ? { assistantText: trimText(reply.content) } : {}),
        score: BASE_SCORE.stopped,
      })
    }

    if (m.type === 'error' && inWindow(m.timestamp)) {
      const start = turnStart(messages, i)
      out.push({
        ...base, kind: 'failed', at: m.timestamp!,
        errorText: trimText(m.errorTitle || m.content, 200),
        ...(start ? { userText: trimText(start.content) } : {}),
        score: BASE_SCORE.failed,
      })
    }

    if (m.type === 'tool' && m.isError) {
      toolFailures++
      if (toolFailures === 3 && inWindow(m.timestamp)) {
        const start = turnStart(messages, i)
        out.push({ ...base, kind: 'tools-failed', at: m.timestamp!, toolFailures, ...(start ? { userText: trimText(start.content) } : {}), score: BASE_SCORE['tools-failed'] })
      }
    }
  }

  // Left: the chat ends on a question from Smith, inside the window, and nobody answered since
  const last = [...messages].reverse().find(m => m.type === 'user' || (m.type === 'assistant' && !m.isIntermediate))
  if (last && last.type === 'assistant' && inWindow(last.timestamp) && opts.now - last.timestamp! >= LEFT_AFTER_MS && /\?\s*$/.test(last.content.trim())) {
    out.push({ ...base, kind: 'left', at: last.timestamp!, assistantText: trimText(last.content), score: BASE_SCORE.left })
  }
  return out
}

/**
 * The one moment to ask about: the highest score, a newer one on a tie. Moments already asked
 * about (by chat and time) are skipped, and a chat asked about in the last few days counts less,
 * so the questions don't keep circling one chat.
 */
export function pickMoment(
  moments: readonly Moment[],
  opts: { asked: ReadonlySet<string>; recentChats: ReadonlySet<string> },
): Moment | null {
  let best: Moment | null = null
  let bestScore = -Infinity
  for (const m of moments) {
    if (opts.asked.has(momentKey(m))) continue
    const score = m.score - (opts.recentChats.has(m.sessionId) ? 50 : 0)
    if (score > bestScore || (score === bestScore && best && m.at > best.at)) {
      best = m
      bestScore = score
    }
  }
  return best
}

export function momentKey(m: Pick<Moment, 'sessionId' | 'at'>): string {
  return `${m.sessionId}@${m.at}`
}
