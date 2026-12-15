import { RPC_CHANNELS } from '@smith/shared/protocol'
import { getWorkspaces, loadPreferences, updatePreferences, resolveTitleLanguageName } from '@smith/shared/config'
import { getHomeSettings } from '@smith/shared/config/smith-home'
import { listSessionsAsync, loadSession } from '@smith/shared/sessions'
import { appendProjectMemoryEntry, loadProjectById } from '@smith/shared/projects'
import { findMoments, momentKey, pickMoment } from '@smith/shared/learning/moments'
import { buildLessonPrompt, buildQuestionPrompt, cleanLessonReply, lessonFromAnswer, parseQuestionReply } from '@smith/shared/learning/prompts'
import { readLearningState, updateQuestion, writeLearningState } from '@smith/shared/learning/store'
import { buildLookBack, dayStart, localDay, previousWeek } from '@smith/shared/learning/week'
import { LESSON_MAX, type DailyQuestion, type LessonScope, type Moment, type TodayQuestion, type WeekLookBack } from '@smith/shared/learning/types'
import type { RpcServer } from '@smith/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import { createLocalModel } from './local-model'

/**
 * The daily question (learning/types.ts). Everything stays on this machine: the moments are read
 * from the chats on disk, the question and the lesson are written by the local model (the `think`
 * model when the connection has one), and a saved lesson goes into a project's MEMORY.md or the
 * notes in preferences.json, where chats already read it.
 */
export const HANDLED_CHANNELS = [
  RPC_CHANNELS.learning.TODAY,
  RPC_CHANNELS.learning.ANSWER,
  RPC_CHANNELS.learning.SAVE_LESSON,
  RPC_CHANNELS.learning.DISCARD_LESSON,
  RPC_CHANNELS.learning.SKIP,
  RPC_CHANNELS.learning.LOOK_BACK,
  RPC_CHANNELS.learning.DISMISS_LOOK_BACK,
] as const

/** Under the transport's 30 s request timeout; after this Home hears 'pending' and asks again. */
const WAIT_MS = 20_000
/** The think model can take a while on a cold start; past this a question gives up. */
const QUESTION_TIMEOUT_MS = 180_000
const LESSON_TIMEOUT_MS = 22_000
/** How far back moments are looked for (a quiet weekend still has something to ask about). */
const LOOK_BACK_MS = 3 * 24 * 60 * 60 * 1000
/** Chats read per day, newest first */
const MAX_CHATS = 40
/** A day without a moment is checked again after this */
const NONE_TTL_MS = 60 * 60 * 1000
const PREFERRED_MODEL = 'think'

const DAY = /^\d{4}-\d{2}-\d{2}$/

function parseDay(day: unknown): string {
  if (typeof day !== 'string' || !DAY.test(day)) throw new Error('A day is yyyy-mm-dd')
  return day
}

function dateOf(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}

function language(): string {
  return resolveTitleLanguageName() ?? 'English'
}

/** A plain question when the model can't write one (English only; other languages wait for the model). */
function fallbackQuestion(m: Moment): { question: string; choices: string[] } {
  const chat = `"${m.sessionName}"`
  switch (m.kind) {
    case 'corrected': return { question: `In ${chat} you corrected my reply. What should I have done instead?`, choices: ['Ask me first', 'Keep it shorter', 'Read the files before answering'] }
    case 'stopped': return { question: `In ${chat} you stopped my reply part way. What went wrong?`, choices: ['It was going the wrong way', 'It was too long', 'It was too slow'] }
    case 'failed': return { question: `${chat} ended on an error. What should I do differently next time?`, choices: ['Try another way first', 'Tell me sooner', 'It was fine'] }
    case 'tools-failed': return { question: `In ${chat} several of my steps failed. How should I handle that next time?`, choices: ['Stop and ask me', 'Try a different tool', 'Explain what failed'] }
    case 'left': return { question: `In ${chat} I asked you something and the chat stopped there. Was the question needed?`, choices: ['No, just carry on', 'Yes, but ask sooner', 'I forgot to answer'] }
  }
}

export function registerLearningHandlers(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger
  const model = createLocalModel(deps)
  const inFlight = new Map<string, Promise<TodayQuestion>>()
  const noneUntil = new Map<string, number>()

  async function gatherMoments(day: string): Promise<Moment[]> {
    const until = Date.now()
    const since = dayStart(dateOf(day)) - LOOK_BACK_MS
    const moments: Moment[] = []
    for (const ws of getWorkspaces()) {
      let metas
      try {
        metas = await listSessionsAsync(ws.rootPath)
      } catch {
        continue
      }
      const recent = metas
        .filter(s => (s.lastMessageAt ?? 0) >= since && !s.hidden && !s.parentSessionId && !s.taskSlug && !s.taskDraft)
        .sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))
        .slice(0, MAX_CHATS)
      for (const meta of recent) {
        const session = loadSession(ws.rootPath, meta.id)
        if (!session || (session as { triggeredBy?: unknown }).triggeredBy) continue
        moments.push(...findMoments(
          { workspaceId: ws.id, sessionId: meta.id, sessionName: meta.name?.trim() || meta.preview?.slice(0, 60) || 'Untitled chat', ...(meta.projectId ? { projectId: meta.projectId } : {}) },
          session.messages,
          { since, until, now: until },
        ))
      }
    }
    return moments
  }

  async function makeQuestion(day: string): Promise<TodayQuestion> {
    const state = readLearningState()
    const asked = new Set(state.questions.map(q => momentKey(q.moment)))
    const recentDays = new Set([1, 2, 3].map(n => { const d = dateOf(day); d.setDate(d.getDate() - n); return localDay(d) }))
    const recentChats = new Set(state.questions.filter(q => recentDays.has(q.day)).map(q => q.moment.sessionId))
    const moment = pickMoment(await gatherMoments(day), { asked, recentChats })
    if (!moment) {
      noneUntil.set(day, Date.now() + NONE_TTL_MS)
      return { state: 'none', reason: 'no-moments' }
    }

    const lang = language()
    const reply = await model.ask(buildQuestionPrompt(moment, lang), `learning-${day}`, 'text', { preferModel: PREFERRED_MODEL, timeoutMs: QUESTION_TIMEOUT_MS })
    if (!reply) return { state: 'none', reason: 'no-local-model' }
    let parsed = parseQuestionReply(reply.text)
    if (!parsed) {
      if (lang !== 'English') return { state: 'error', message: 'The local model answered, but not with a question' }
      parsed = fallbackQuestion(moment)
    }
    const question: DailyQuestion = {
      day, moment, question: parsed.question, choices: parsed.choices, model: reply.model,
      createdAt: Date.now(), status: 'open',
    }
    const fresh = readLearningState()
    if (!fresh.questions.some(q => q.day === day)) {
      fresh.questions.push(question)
      writeLearningState(fresh)
    }
    return { state: 'ready', question: fresh.questions.find(q => q.day === day) ?? question }
  }

  server.handle(RPC_CHANNELS.learning.TODAY, async (_ctx, dayArg: unknown): Promise<TodayQuestion> => {
    const day = parseDay(dayArg)
    if (!getHomeSettings().dailyQuestion) return { state: 'none', reason: 'turned-off' }
    const existing = readLearningState().questions.find(q => q.day === day)
    if (existing) {
      if (existing.status === 'skipped') return { state: 'none', reason: 'skipped' }
      if (existing.status === 'answered' && existing.lesson && existing.lesson.status !== 'proposed') return { state: 'none', reason: 'done' }
      return { state: 'ready', question: existing }
    }
    if ((noneUntil.get(day) ?? 0) > Date.now()) return { state: 'none', reason: 'no-moments' }
    if (!model.engine()) return { state: 'none', reason: 'no-local-model' }

    let job = inFlight.get(day)
    if (!job) {
      job = makeQuestion(day)
        .catch((err): TodayQuestion => {
          log.warn('[learning] daily question failed:', err)
          return { state: 'error', message: err instanceof Error ? err.message : String(err) }
        })
        .finally(() => { setTimeout(() => inFlight.delete(day), 1000) })
      inFlight.set(day, job)
    }
    const waited = await Promise.race([job, new Promise<null>(resolve => setTimeout(() => resolve(null), WAIT_MS))])
    return waited ?? { state: 'pending' }
  })

  server.handle(RPC_CHANNELS.learning.ANSWER, async (_ctx, dayArg: unknown, answerArg: unknown): Promise<DailyQuestion> => {
    const day = parseDay(dayArg)
    const answer = typeof answerArg === 'string' ? answerArg.trim().slice(0, 2000) : ''
    if (!answer) throw new Error('An answer is needed')
    const q = readLearningState().questions.find(x => x.day === day)
    if (!q) throw new Error('No question for that day')

    let text: string | null = null
    try {
      const reply = await model.ask(buildLessonPrompt(q, answer, language()), `lesson-${day}`, 'text', { preferModel: PREFERRED_MODEL, timeoutMs: LESSON_TIMEOUT_MS })
      text = cleanLessonReply(reply?.text)
    } catch (err) {
      log.warn('[learning] lesson draft failed, using the answer:', err)
    }
    const scope: LessonScope = q.moment.projectId ? 'project' : 'everywhere'
    const next = updateQuestion(day, cur => ({
      ...cur, status: 'answered', answer,
      lesson: { text: text ?? lessonFromAnswer(answer), scope, status: 'proposed' },
    }))
    if (!next) throw new Error('No question for that day')
    return next
  })

  server.handle(RPC_CHANNELS.learning.SAVE_LESSON, async (_ctx, dayArg: unknown, textArg: unknown, scopeArg: unknown): Promise<DailyQuestion> => {
    const day = parseDay(dayArg)
    const text = typeof textArg === 'string' ? textArg.replace(/\s+/g, ' ').trim().slice(0, LESSON_MAX) : ''
    if (!text) throw new Error('A lesson needs some text')
    const q = readLearningState().questions.find(x => x.day === day)
    if (!q) throw new Error('No question for that day')
    const scope: LessonScope = scopeArg === 'project' && q.moment.projectId ? 'project' : 'everywhere'

    if (scope === 'project') {
      const ws = getWorkspaces().find(w => w.id === q.moment.workspaceId)
      const project = ws ? loadProjectById(ws.rootPath, q.moment.projectId!) : null
      if (!ws || !project) throw new Error('That chat’s project can’t be found anymore')
      appendProjectMemoryEntry(ws.rootPath, project.config.slug, `Lesson from “${q.moment.sessionName}” (${day})`, text)
    } else {
      const notes = (loadPreferences().notes ?? '').trimEnd()
      updatePreferences({ notes: `${notes}${notes ? '\n' : ''}- ${text}` })
    }

    const next = updateQuestion(day, cur => ({ ...cur, lesson: { text, scope, status: 'saved', savedAt: Date.now() } }))
    if (!next) throw new Error('No question for that day')
    return next
  })

  server.handle(RPC_CHANNELS.learning.DISCARD_LESSON, async (_ctx, dayArg: unknown): Promise<DailyQuestion | null> => {
    const day = parseDay(dayArg)
    return updateQuestion(day, cur => ({ ...cur, ...(cur.lesson ? { lesson: { ...cur.lesson, status: 'discarded' as const } } : {}) }))
  })

  server.handle(RPC_CHANNELS.learning.SKIP, async (_ctx, dayArg: unknown): Promise<DailyQuestion | null> => {
    const day = parseDay(dayArg)
    return updateQuestion(day, cur => ({ ...cur, status: 'skipped' }))
  })

  server.handle(RPC_CHANNELS.learning.LOOK_BACK, async (_ctx, dayArg: unknown): Promise<WeekLookBack | null> => {
    const day = parseDay(dayArg)
    if (!getHomeSettings().dailyQuestion) return null
    const state = readLearningState()
    const now = dateOf(day)
    const { week } = previousWeek(now)
    if (state.lookBackSeen === week) return null
    const look = buildLookBack(state.questions, now)
    return look.lessons.length > 0 || look.answered > 0 ? look : null
  })

  server.handle(RPC_CHANNELS.learning.DISMISS_LOOK_BACK, async (_ctx, weekArg: unknown): Promise<void> => {
    const week = parseDay(weekArg)
    const state = readLearningState()
    writeLearningState({ ...state, lookBackSeen: week })
  })
}
