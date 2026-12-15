/**
 * The daily questions on disk: `<config dir>/learning/questions.json`, one entry per day, newest
 * last, kept for a year. Node-only. Written atomically (temp file + rename).
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { CONFIG_DIR } from '../config/paths.ts'
import type { DailyQuestion } from './types.ts'

export interface LearningState {
  questions: DailyQuestion[]
  /** The week (Monday, yyyy-mm-dd) whose look back was dismissed */
  lookBackSeen?: string
}

const KEEP_DAYS = 366

function dir(): string {
  return join(CONFIG_DIR, 'learning')
}

function file(): string {
  return join(dir(), 'questions.json')
}

export function readLearningState(): LearningState {
  try {
    if (!existsSync(file())) return { questions: [] }
    const raw = JSON.parse(readFileSync(file(), 'utf-8')) as Partial<LearningState>
    return {
      questions: Array.isArray(raw.questions) ? raw.questions.filter(q => q && typeof q.day === 'string' && q.moment) : [],
      ...(typeof raw.lookBackSeen === 'string' ? { lookBackSeen: raw.lookBackSeen } : {}),
    }
  } catch {
    return { questions: [] }
  }
}

export function writeLearningState(state: LearningState): void {
  mkdirSync(dir(), { recursive: true })
  const questions = [...state.questions].sort((a, b) => a.day.localeCompare(b.day)).slice(-KEEP_DAYS)
  const tmp = `${file()}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...state, questions }, null, 2), 'utf-8')
  renameSync(tmp, file())
}

export function updateQuestion(day: string, change: (q: DailyQuestion) => DailyQuestion): DailyQuestion | null {
  const state = readLearningState()
  const i = state.questions.findIndex(q => q.day === day)
  if (i < 0) return null
  const next = change(state.questions[i]!)
  state.questions[i] = next
  writeLearningState(state)
  return next
}
