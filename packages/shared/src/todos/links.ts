/**
 * Which chats each task is tied to: `<config dir>/todos/links.json`, `{ "<source>:<id>": TodoChatLink[] }`.
 * Node-only, written atomically. Reminders can't hold these, so Smith keeps them for both sources;
 * a link to a task that's gone is harmless and is dropped when the task is deleted from Smith.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { resolveConfigDir } from '../config/paths.ts'
import type { TodoChatLink } from './types.ts'

type Links = Record<string, TodoChatLink[]>

/** Most links one task keeps; the oldest go first */
const PER_TASK_MAX = 20

/** Resolved per call so it follows SMITH_CONFIG_DIR (and tests can point it at a temp folder). */
function dir(): string {
  return join(resolveConfigDir(), 'todos')
}

function file(): string {
  return join(dir(), 'links.json')
}

function isLink(v: unknown): v is TodoChatLink {
  const l = v as TodoChatLink
  return !!l && typeof l.sessionId === 'string' && !!l.sessionId && (l.kind === 'from' || l.kind === 'started') && typeof l.at === 'number'
}

export function readTodoLinks(): Links {
  try {
    if (!existsSync(file())) return {}
    const raw = JSON.parse(readFileSync(file(), 'utf-8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Links = {}
    for (const [k, v] of Object.entries(raw)) {
      if (Array.isArray(v)) {
        const links = v.filter(isLink)
        if (links.length) out[k] = links
      }
    }
    return out
  } catch {
    return {}
  }
}

function write(links: Links): void {
  mkdirSync(dir(), { recursive: true })
  const tmp = `${file()}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(links, null, 2), 'utf-8')
  renameSync(tmp, file())
}

/** Ties a task to a chat; tying the same pair again only updates the kind and time. */
export function addTodoLink(key: string, link: TodoChatLink): void {
  const links = readTodoLinks()
  const kept = (links[key] ?? []).filter(l => l.sessionId !== link.sessionId)
  links[key] = [...kept, link].slice(-PER_TASK_MAX)
  write(links)
}

export function removeTodoLinks(key: string): void {
  const links = readTodoLinks()
  if (!(key in links)) return
  delete links[key]
  write(links)
}

/** The keys of the tasks tied to a chat */
export function todoKeysForSession(sessionId: string): string[] {
  return Object.entries(readTodoLinks()).filter(([, ls]) => ls.some(l => l.sessionId === sessionId)).map(([k]) => k)
}
