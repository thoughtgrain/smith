/**
 * Apple Reminders for Tasks, through native/reminders.swift (built to dist/native/smith-reminders).
 * Server-core's todos handlers reach it as `PlatformServices.reminders`.
 *
 * Each call runs the helper once with a JSON request on stdin and reads one JSON reply. The helper
 * is a child of the app, so macOS shows Smith's own Reminders prompt and remembers the answer for
 * Smith. Absent on other platforms or when the helper wasn't built.
 */

import { spawn } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import type { RemindersBridge, RemindersItem } from '@smith/server-core/runtime'
import type { RemindersAccess } from '@smith/shared/todos/types'
import { mainLog } from './logger'

const CALL_TIMEOUT_MS = 60_000
/** The access prompt waits on the person */
const REQUEST_TIMEOUT_MS = 180_000
const MAX_OUTPUT = 20 * 1024 * 1024

function helperPath(): string {
  // A computed path next to the other native pieces (dist/native)
  return join(__dirname, 'native', 'smith-reminders')
}

function call<T>(command: string, request: unknown, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn(helperPath(), [command], { stdio: ['pipe', 'pipe', 'pipe'] })
    const chunks: Buffer[] = []
    let size = 0
    let settled = false
    const finish = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(timer); fn() } }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(() => reject(new Error('Reminders took too long to answer')))
    }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_OUTPUT) { child.kill('SIGKILL'); finish(() => reject(new Error('Reminders sent back too much'))); return }
      chunks.push(chunk)
    })
    child.on('error', err => finish(() => reject(err)))
    child.on('close', () => {
      finish(() => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { ok: boolean; result?: T; error?: string }
          if (parsed.ok) resolve(parsed.result as T)
          else reject(new Error(parsed.error || 'Reminders refused'))
        } catch {
          reject(new Error('Reminders helper gave no answer'))
        }
      })
    })
    child.stdin.end(request === undefined ? '' : JSON.stringify(request))
  })
}

export function createRemindersBridge(): RemindersBridge | undefined {
  if (process.platform !== 'darwin') return undefined
  if (!existsSync(helperPath())) {
    mainLog.info('Reminders helper not built; Tasks keeps its own list')
    return undefined
  }
  return {
    access: () => call<RemindersAccess>('access', undefined),
    requestAccess: () => call<RemindersAccess>('request', undefined, REQUEST_TIMEOUT_MS),
    lists: () => call('lists', undefined),
    items: (listIds, opts) => call<RemindersItem[]>('items', { listIds, ...opts }),
    add: input => call<RemindersItem>('add', input),
    update: input => call<RemindersItem>('update', input),
    remove: async id => { await call<null>('delete', { id }) },
  }
}
