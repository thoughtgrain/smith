/**
 * Writing tool callbacks: the backend of writing_list, writing_get, writing_create and
 * writing_update (session-tools-core handlers/writing.ts). SessionManager wires one per session.
 *
 * Drafts live in one library folder on this machine (Settings, default ~/Knowledge/Writing), not in
 * the workspace, so every call reads the root fresh: a root changed in Settings applies at once.
 * All file work goes through @craft-agent/shared/writing (path safety, atomic writes, the words
 * log), the same code the Writing view's RPC uses. The view's watcher picks the change up.
 *
 * A draft a session creates gets a `session: <id>` front matter line, so the Writing view can link
 * it back to the chat that made it.
 */

import { resolve } from 'node:path'
import type { WritingToolCallbacks, WritingToolEntry, WritingToolFile } from '@craft-agent/session-tools-core'

export interface WritingToolCallbacksDeps {
  /** The chat these tools act for; stamped on the drafts it creates */
  sessionId: string
  /** Overrides the configured library root (tests) */
  root?: () => string | Promise<string>
}

/** How many drafts a listing returns at most */
export const WRITING_TOOL_LIST_LIMIT = 200

export function buildWritingToolCallbacks(deps: WritingToolCallbacksDeps): WritingToolCallbacks {
  const lib = () => import('@craft-agent/shared/writing')

  async function root(): Promise<string> {
    if (deps.root) return resolve(await deps.root())
    const [{ DEFAULT_WRITING_LIBRARY }, { getWritingLibraryPath }] = await Promise.all([lib(), import('@craft-agent/shared/config')])
    return resolve(getWritingLibraryPath() ?? DEFAULT_WRITING_LIBRARY)
  }

  return {
    async list(query, folder) {
      const r = await root()
      const { loadWritingLibrary, searchWritingLibrary } = await lib()
      const library = await loadWritingLibrary(r)
      let entries = library.entries
      if (folder) entries = entries.filter(e => e.folder === folder || e.folder.startsWith(`${folder}/`))
      if (query) {
        const hits = new Set((await searchWritingLibrary(r, query, { limit: WRITING_TOOL_LIST_LIMIT })).map(m => m.path))
        entries = entries.filter(e => hits.has(e.path))
      }
      return [...entries]
        .sort((a, b) => b.modifiedAt - a.modifiedAt)
        .slice(0, WRITING_TOOL_LIST_LIMIT)
        .map((e): WritingToolEntry => ({
          path: e.path,
          title: e.title,
          excerpt: e.excerpt,
          words: e.words,
          modifiedAt: new Date(e.modifiedAt).toISOString(),
          ...(e.day ? { day: e.day } : {}),
        }))
    },

    async get(path) {
      const { readWritingFile } = await lib()
      const file = await readWritingFile(await root(), path)
      return file ? { path: file.path, content: file.content, hash: file.hash } : null
    },

    async create(title, content, folder): Promise<WritingToolFile> {
      const r = await root()
      const { createWritingDraft, readWritingFile, setFrontMatterValue, parseFrontMatter, WRITING_SESSION_KEY } = await lib()
      const clean = title.trim() || 'Untitled'
      let text = content ?? ''
      // Give it a title heading unless the text opens with its own
      const fm = parseFrontMatter(text)
      const body = fm.body.trimStart()
      if (!body.startsWith('# ')) text = `${text.slice(0, fm.length)}# ${clean}\n\n${body}`
      if (!text.endsWith('\n')) text += '\n'
      text = setFrontMatterValue(text, WRITING_SESSION_KEY, deps.sessionId)
      const path = await createWritingDraft(r, clean, folder ?? '', new Date(), text)
      const file = await readWritingFile(r, path)
      if (!file) throw new Error(`Created ${path} but couldn't read it back`)
      return { path: file.path, content: file.content, hash: file.hash }
    },

    async update(path, content, hash) {
      const { writeWritingFile } = await lib()
      const result = await writeWritingFile(await root(), path, content, hash)
      return result.ok
        ? { ok: true, path: result.path, hash: result.hash }
        : { ok: false, conflict: true, hash: result.conflict.hash }
    },
  }
}
