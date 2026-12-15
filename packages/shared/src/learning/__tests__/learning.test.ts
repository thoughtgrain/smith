import { describe, expect, it } from 'bun:test'
import { findMoments, looksLikeCorrection, momentKey, pickMoment, type MomentMessage } from '../moments.ts'
import { cleanLessonReply, parseQuestionReply, buildQuestionPrompt } from '../prompts.ts'
import { buildLookBack, previousWeek, weekOf } from '../week.ts'
import type { DailyQuestion, Moment } from '../types.ts'

const chat = { workspaceId: 'ws', sessionId: 's1', sessionName: 'Refactor the feed loader', projectId: 'p1' }
const H = 3_600_000
const window = { since: 0, until: 100 * H, now: 100 * H }

describe('looksLikeCorrection', () => {
  it('hears a correction at the start of a message', () => {
    for (const t of ['No, use the other file', "That's not what I asked", 'Actually keep the old name', 'Don’t rename it', "don't rename it", 'I meant the test', 'Nein, anders', '不对']) {
      expect(looksLikeCorrection(t)).toBe(true)
    }
  })
  it('leaves ordinary requests alone', () => {
    for (const t of ['Now add a test', 'Nothing else, thanks', 'Notes look good', 'Can you stop the server?']) {
      expect(looksLikeCorrection(t)).toBe(false)
    }
  })
})

describe('findMoments', () => {
  it('finds a correction with the reply before it', () => {
    const messages: MomentMessage[] = [
      { type: 'user', content: 'Rename the loader', timestamp: 1 * H },
      { type: 'assistant', content: 'Thinking…', isIntermediate: true, timestamp: 2 * H },
      { type: 'assistant', content: 'I renamed every file in the folder.', timestamp: 3 * H },
      { type: 'user', content: 'No, only the loader file', timestamp: 4 * H },
    ]
    const [m] = findMoments(chat, messages, window)
    expect(m).toMatchObject({ kind: 'corrected', userText: 'No, only the loader file', assistantText: 'I renamed every file in the folder.', projectId: 'p1' })
  })

  it('finds a stopped reply, an error and a run of failed tools', () => {
    const messages: MomentMessage[] = [
      { type: 'user', content: 'Write the migration', timestamp: 1 * H },
      { type: 'assistant', content: 'Here is a long plan', timestamp: 2 * H },
      { type: 'info', content: 'Response interrupted', timestamp: 3 * H },
      { type: 'user', content: 'Run the tests', timestamp: 4 * H },
      { type: 'tool', content: '', isError: true, timestamp: 5 * H },
      { type: 'tool', content: '', isError: true, timestamp: 6 * H },
      { type: 'tool', content: '', isError: true, timestamp: 7 * H },
      { type: 'error', content: 'Rate limited', errorTitle: 'Too many requests', timestamp: 8 * H },
    ]
    const kinds = findMoments(chat, messages, window).map(m => m.kind)
    expect(kinds).toEqual(['stopped', 'tools-failed', 'failed'])
  })

  it('counts a chat left on a question only after half a day', () => {
    const messages: MomentMessage[] = [
      { type: 'user', content: 'Plan the launch', timestamp: 1 * H },
      { type: 'assistant', content: 'Which date should it go out?', timestamp: 2 * H },
    ]
    expect(findMoments(chat, messages, { since: 0, until: 100 * H, now: 10 * H })).toEqual([])
    expect(findMoments(chat, messages, { since: 0, until: 100 * H, now: 20 * H }).map(m => m.kind)).toEqual(['left'])
  })

  it('ignores what happened outside the window', () => {
    const messages: MomentMessage[] = [
      { type: 'assistant', content: 'Done.', timestamp: 1 * H },
      { type: 'user', content: 'No, wrong file', timestamp: 2 * H },
    ]
    expect(findMoments(chat, messages, { since: 3 * H, until: 10 * H, now: 10 * H })).toEqual([])
  })
})

describe('pickMoment', () => {
  const m = (kind: Moment['kind'], score: number, at: number, sessionId = 's1'): Moment =>
    ({ kind, score, at, sessionId, workspaceId: 'ws', sessionName: 'x' })

  it('takes the strongest, skipping ones already asked and leaning away from recent chats', () => {
    const a = m('corrected', 100, 1)
    const b = m('stopped', 80, 2, 's2')
    expect(pickMoment([a, b], { asked: new Set(), recentChats: new Set() })).toBe(a)
    expect(pickMoment([a, b], { asked: new Set([momentKey(a)]), recentChats: new Set() })).toBe(b)
    expect(pickMoment([a, b], { asked: new Set(), recentChats: new Set(['s1']) })).toBe(b)
    expect(pickMoment([], { asked: new Set(), recentChats: new Set() })).toBeNull()
  })
})

describe('prompts', () => {
  it('reads a question from JSON, also inside a code fence', () => {
    expect(parseQuestionReply('```json\n{"question": "In the feed chat you stopped me. Why?", "choices": ["Too long", "Too long", "Wrong file"]}\n```'))
      .toEqual({ question: 'In the feed chat you stopped me. Why?', choices: ['Too long', 'Wrong file'] })
    expect(parseQuestionReply('Sure! {"question":"Short?"}')).toBeNull()
    expect(parseQuestionReply('not json')).toBeNull()
  })

  it('tidies a lesson', () => {
    expect(cleanLessonReply('Lesson: "Ask before renaming more than one file."\nExtra line')).toBe('Ask before renaming more than one file.')
    expect(cleanLessonReply('- Keep replies short')).toBe('Keep replies short')
    expect(cleanLessonReply('')).toBeNull()
  })

  it('names the chat and asks for the reply language', () => {
    const p = buildQuestionPrompt({ kind: 'stopped', score: 80, at: 1, workspaceId: 'w', sessionId: 's', sessionName: 'Trail app', userText: 'Plan it' }, 'Deutsch')
    expect(p).toContain('"Trail app"')
    expect(p).toContain('Write in Deutsch.')
  })
})

describe('week', () => {
  it('finds the Monday of a week', () => {
    expect(weekOf(new Date(2026, 11, 15))).toBe('2026-12-14') // Tuesday
    expect(weekOf(new Date(2026, 11, 20))).toBe('2026-12-14') // Sunday
    expect(previousWeek(new Date(2026, 11, 15))).toEqual({ week: '2026-12-07', from: '2026-12-07', to: '2026-12-13' })
  })

  it('sums up last week', () => {
    const q = (day: string, status: DailyQuestion['status'], saved?: string): DailyQuestion => ({
      day, status, question: 'q', choices: [], model: 'think', createdAt: 0,
      moment: { kind: 'corrected', score: 1, at: 0, workspaceId: 'w', sessionId: 's', sessionName: 'Feed' },
      ...(saved ? { lesson: { text: saved, scope: 'everywhere', status: 'saved' } } : {}),
    })
    const look = buildLookBack([q('2026-12-08', 'answered', 'Ask first'), q('2026-12-09', 'skipped'), q('2026-12-15', 'answered', 'Later')], new Date(2026, 11, 15))
    expect(look).toEqual({ week: '2026-12-07', lessons: [{ day: '2026-12-08', text: 'Ask first', scope: 'everywhere', sessionName: 'Feed' }], answered: 1, skipped: 1 })
  })
})
