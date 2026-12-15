/**
 * The extras Smith keeps for each task (todos/types.ts TodoExtras): `<config dir>/todos/extras.json`,
 * `{ "<source>:<id>": TodoExtras }`. Node-only, written atomically, resolved per call so it follows
 * SMITH_CONFIG_DIR. Reminders can't hold a checklist, tags or a deadline apart from its date, so
 * Smith keeps them here for both sources, the way it keeps the links to chats.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { resolveConfigDir } from '../config/paths.ts'
import { applyTodoExtrasPatch, cleanTodoExtrasPatch, type TodoExtras, type TodoExtrasPatch } from './types.ts'

type Store = Record<string, TodoExtras>

function dir(): string {
  return join(resolveConfigDir(), 'todos')
}

function file(): string {
  return join(dir(), 'extras.json')
}

export function readTodoExtras(): Store {
  try {
    if (!existsSync(file())) return {}
    const raw = JSON.parse(readFileSync(file(), 'utf-8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Store = {}
    for (const [k, v] of Object.entries(raw)) {
      const extras = applyTodoExtrasPatch({}, cleanTodoExtrasPatch(v))
      if (Object.keys(extras).length) out[k] = extras
    }
    return out
  } catch {
    return {}
  }
}

function write(store: Store): void {
  mkdirSync(dir(), { recursive: true })
  const tmp = `${file()}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8')
  renameSync(tmp, file())
}

/** Applies a (cleaned) patch to one task's extras and returns what it has now. */
export function patchTodoExtras(key: string, patch: TodoExtrasPatch): TodoExtras {
  if (Object.keys(patch).length === 0) return readTodoExtras()[key] ?? {}
  const store = readTodoExtras()
  const next = applyTodoExtrasPatch(store[key] ?? {}, patch)
  if (Object.keys(next).length) store[key] = next
  else delete store[key]
  write(store)
  return next
}

export function removeTodoExtras(key: string): void {
  const store = readTodoExtras()
  if (!(key in store)) return
  delete store[key]
  write(store)
}

/** Gives each key its place in the list as its rank, in one write */
export function setTodoRanks(keys: string[]): void {
  if (keys.length === 0) return
  const store = readTodoExtras()
  keys.forEach((key, i) => { store[key] = { ...store[key], rank: i } })
  write(store)
}
