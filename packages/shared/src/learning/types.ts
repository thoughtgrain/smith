/**
 * The daily question: once a day Smith picks one real moment from the last day of chats (a reply
 * you stopped, a correction, an error, a chat left hanging) and asks about that moment. Your answer
 * becomes a one-line lesson you approve, which then goes into the project's memory or your
 * preferences, where every chat already reads it.
 *
 * Browser-safe: shapes and the pure rules. The server side is server-core handlers/rpc/learning.ts;
 * the store is learning/store.ts (Node).
 */

/** What happened in the moment, most telling first. */
export type MomentKind = 'corrected' | 'stopped' | 'failed' | 'tools-failed' | 'left'

export interface Moment {
  kind: MomentKind
  workspaceId: string
  sessionId: string
  sessionName: string
  projectId?: string
  /** When it happened (ms) */
  at: number
  /** What you said at that point (trimmed) */
  userText?: string
  /** The start of Smith's reply just before it (trimmed) */
  assistantText?: string
  /** The error's title or text, for 'failed' */
  errorText?: string
  /** Failed tool calls in the turn, for 'tools-failed' */
  toolFailures?: number
  score: number
}

export type LessonScope = 'project' | 'everywhere'

export interface Lesson {
  text: string
  scope: LessonScope
  status: 'proposed' | 'saved' | 'discarded'
  savedAt?: number
}

export interface DailyQuestion {
  /** The local day it was asked for (yyyy-mm-dd) */
  day: string
  moment: Moment
  question: string
  /** A few likely answers to tap; the person can always write their own */
  choices: string[]
  model: string
  createdAt: number
  status: 'open' | 'answered' | 'skipped'
  answer?: string
  lesson?: Lesson
}

/** What Home gets for today. */
export type TodayQuestion =
  | { state: 'ready'; question: DailyQuestion }
  | { state: 'pending' }
  | { state: 'none'; reason: 'no-moments' | 'no-local-model' | 'turned-off' | 'skipped' | 'done' }
  | { state: 'error'; message: string }

/** The weekly look back: what changed because of your answers. */
export interface WeekLookBack {
  /** Monday of the week it covers (yyyy-mm-dd) */
  week: string
  lessons: { day: string; text: string; scope: LessonScope; sessionName: string }[]
  answered: number
  skipped: number
}

/** Limits on what reaches the model, in characters */
export const MOMENT_TEXT_MAX = 600
export const LESSON_MAX = 240
export const QUESTION_MAX = 240
export const CHOICE_MAX = 80
export const CHOICES_MAX = 4
