/**
 * Backs PageActionBroker.executors.executeSmith: reads Smith's own data for a page approved for
 * it (see shared pages/smith-data.ts for the rules and the shapes).
 *
 * Every dataset is read through the code its app uses (the session manager, the Writing library,
 * Draw's storage, Feed's loader, the projects loader), never by walking folders here, and every
 * item is cut down to the fields the shapes name. The broker has already checked the grant and
 * forced its scope into `query`, so this only filters, sorts and trims.
 *
 * Read-only: nothing here writes.
 */

import { resolve } from 'path'
import type { Session } from '@craft-agent/shared/protocol'
import type {
  PageSmithChat,
  PageSmithDataset,
  PageSmithDraft,
  PageSmithDrawing,
  PageSmithFeedItem,
  PageSmithListResult,
  PageSmithProject,
  PageSmithQuery,
  PageSmithTranscript,
} from '@craft-agent/shared/pages'

export interface SmithDataExecutorDeps {
  workspaceId: string
  workspaceRootPath: string
  sessions: {
    getSessions(workspaceId?: string): Session[]
    getSession(sessionId: string): Promise<Session | null>
  }
  /** The Writing library folder (Writing's own setting) */
  writingRoot: () => Promise<string>
  /** The knowledge folder Feed reads Scout's topics from */
  knowledgeRoot: () => string
}

type SmithInvocation = { dataset: PageSmithDataset; op: 'list' | 'get'; id?: string; query: PageSmithQuery }

const EXCERPT = 280
const DRAFT_TEXT_MAX = 200_000
const TRANSCRIPT_MESSAGES_MAX = 2_000

function excerpt(text: string | undefined, max = EXCERPT): string | undefined {
  if (!text) return undefined
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!flat) return undefined
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

function matches(search: string | undefined, ...fields: Array<string | undefined>): boolean {
  if (!search) return true
  const needle = search.toLowerCase()
  return fields.some(f => f?.toLowerCase().includes(needle))
}

function listResult<T>(dataset: PageSmithDataset, items: T[], limit: number | undefined): PageSmithListResult<T> {
  const max = limit ?? items.length
  return { dataset, items: items.slice(0, max), truncated: items.length > max }
}

class NotFoundError extends Error {}

export function createPagesSmithExecutor(deps: SmithDataExecutorDeps) {
  const { workspaceId, workspaceRootPath: root } = deps

  // MARK: chats

  function visibleSessions(): Session[] {
    // Hidden sessions (task internals, mini agents) aren't chats the user sees, so a page doesn't either
    return deps.sessions.getSessions(workspaceId).filter(s => !s.hidden)
  }

  function chatSummary(s: Session): PageSmithChat {
    return {
      id: s.id,
      title: s.name?.trim() || excerpt(s.preview, 60) || 'Untitled chat',
      ...(s.sessionStatus ? { status: s.sessionStatus } : {}),
      labels: [...(s.labels ?? [])],
      ...(s.projectId ? { projectId: s.projectId } : {}),
      createdAt: s.createdAt,
      ...(s.lastMessageAt ? { lastActiveAt: s.lastMessageAt } : {}),
      flagged: !!s.isFlagged,
      archived: !!s.isArchived,
      ...(excerpt(s.preview) ? { opening: excerpt(s.preview) } : {}),
      open: { type: 'chat', id: s.id },
    }
  }

  async function chats(inv: SmithInvocation) {
    const q = inv.query
    if (inv.op === 'get') {
      const s = visibleSessions().find(x => x.id === inv.id)
      if (!s || (q.projectId && s.projectId !== q.projectId)) throw new NotFoundError('There is no such chat')
      const full = await deps.sessions.getSession(s.id)
      const last = [...(full?.messages ?? [])].reverse().find(m => m.role === 'assistant' && !m.isIntermediate && !m.hidden && m.content?.trim())
      return { ...chatSummary(s), ...(excerpt(last?.content) ? { lastReply: excerpt(last?.content) } : {}) }
    }
    let list = visibleSessions()
    if (q.projectId) list = list.filter(s => s.projectId === q.projectId)
    if (q.status) list = list.filter(s => s.sessionStatus === q.status)
    if (q.since !== undefined) list = list.filter(s => (s.lastMessageAt ?? s.createdAt) >= q.since!)
    if (q.labelId) {
      const { matchesLabelFilter } = await import('@craft-agent/shared/labels')
      const { listLabels } = await import('@craft-agent/shared/labels/storage')
      const configs = listLabels(root)
      list = list.filter(s => matchesLabelFilter(s, { labelId: q.labelId! }, configs))
    }
    list = list.filter(s => matches(q.search, s.name, s.preview))
    return listResult('chats', list.map(chatSummary), q.limit)
  }

  async function transcript(inv: SmithInvocation): Promise<PageSmithTranscript> {
    const q = inv.query
    const s = visibleSessions().find(x => x.id === inv.id)
    if (!s || (q.projectId && s.projectId !== q.projectId)) throw new NotFoundError('There is no such chat')
    const full = await deps.sessions.getSession(s.id)
    const messages: PageSmithTranscript['messages'] = []
    for (const m of full?.messages ?? []) {
      if (m.hidden) continue
      if ((m.role === 'user' || m.role === 'assistant') && m.content?.trim()) {
        messages.push({ role: m.role, text: m.content, at: m.timestamp })
      } else if (m.role === 'tool' && m.toolName) {
        // Tool input and output can hold anything (file contents, keys): the name only
        messages.push({ role: 'tool', tool: m.toolName, at: m.timestamp })
      }
    }
    return {
      id: s.id,
      title: chatSummary(s).title,
      ...(s.projectId ? { projectId: s.projectId } : {}),
      messages: messages.slice(-TRANSCRIPT_MESSAGES_MAX),
      open: { type: 'chat', id: s.id },
    }
  }

  // MARK: drafts

  async function drafts(inv: SmithInvocation) {
    const { loadWritingLibrary, readWritingFile } = await import('@craft-agent/shared/writing')
    const writingRoot = resolve(await deps.writingRoot())
    const library = await loadWritingLibrary(writingRoot)
    const toDraft = (e: (typeof library.entries)[number]): PageSmithDraft => ({
      id: e.path,
      title: e.title,
      folder: e.folder,
      words: e.words,
      starred: e.starred,
      pinned: e.pinned,
      updatedAt: e.modifiedAt,
      ...(excerpt(e.excerpt) ? { excerpt: excerpt(e.excerpt) } : {}),
      open: { type: 'draft', id: e.path },
    })
    if (inv.op === 'get') {
      // Only a path the library itself lists, so a page can't name any other file
      const entry = library.entries.find(e => e.path === inv.id)
      if (!entry) throw new NotFoundError('There is no such draft')
      const file = await readWritingFile(writingRoot, entry.path)
      if (!file) throw new NotFoundError('There is no such draft')
      const { parseFrontMatter } = await import('@craft-agent/shared/writing')
      return { ...toDraft(entry), text: parseFrontMatter(file.content).body.slice(0, DRAFT_TEXT_MAX) }
    }
    const q = inv.query
    let list = [...library.entries].sort((a, b) => b.modifiedAt - a.modifiedAt)
    if (q.starred) list = list.filter(e => e.starred)
    if (q.since !== undefined) list = list.filter(e => e.modifiedAt >= q.since!)
    list = list.filter(e => matches(q.search, e.title, e.excerpt))
    return listResult('drafts', list.map(toDraft), q.limit)
  }

  // MARK: drawings

  async function drawings(inv: SmithInvocation) {
    const { listDrawings, drawingThumbnail } = await import('@craft-agent/shared/drawings')
    // Draw keeps updatedAt as an ISO string; pages get epoch ms like every other dataset
    const all = listDrawings(root).map(d => ({ ...d, updatedMs: Date.parse(d.updatedAt) || 0 }))
    const toDrawing = (d: (typeof all)[number]): PageSmithDrawing => ({
      id: d.slug,
      name: d.name,
      pages: d.pages,
      layers: d.layers,
      updatedAt: d.updatedMs,
      open: { type: 'drawing', id: d.slug },
    })
    if (inv.op === 'get') {
      const d = all.find(x => x.slug === inv.id)
      if (!d) throw new NotFoundError('There is no such drawing')
      return { ...toDrawing(d), thumbnailSvg: drawingThumbnail(root, d.slug).svg }
    }
    const q = inv.query
    let list = [...all].sort((a, b) => b.updatedMs - a.updatedMs)
    if (q.since !== undefined) list = list.filter(d => d.updatedMs >= q.since!)
    list = list.filter(d => matches(q.search, d.name))
    return listResult('drawings', list.map(toDrawing), q.limit)
  }

  // MARK: feed

  async function feed(inv: SmithInvocation) {
    const { loadFeedData } = await import('@craft-agent/shared/feed')
    const { rows } = await loadFeedData(deps.knowledgeRoot())
    const toItem = (r: (typeof rows)[number]): PageSmithFeedItem => {
      const published = r.published ? Date.parse(r.published) : NaN
      return {
        id: r.id,
        title: r.title,
        source: r.source,
        ...(r.link ? { url: r.link } : {}),
        ...(Number.isFinite(published) ? { publishedAt: published } : {}),
        read: r.read,
        starred: r.starred,
        ...(excerpt(r.summary) ? { excerpt: excerpt(r.summary) } : {}),
        open: { type: 'feed', id: r.id },
      }
    }
    if (inv.op === 'get') {
      const r = rows.find(x => x.id === inv.id)
      if (!r) throw new NotFoundError('There is no such feed item')
      return toItem(r)
    }
    const q = inv.query
    let list = rows
    if (q.unread) list = list.filter(r => !r.read)
    if (q.starred) list = list.filter(r => r.starred)
    if (q.since !== undefined) {
      list = list.filter(r => { const t = r.published ? Date.parse(r.published) : NaN; return Number.isFinite(t) && t >= q.since! })
    }
    list = list.filter(r => matches(q.search, r.title, r.summary, r.source))
    return listResult('feed', list.map(toItem), q.limit)
  }

  // MARK: projects

  async function projects(inv: SmithInvocation) {
    const { loadWorkspaceProjects } = await import('@craft-agent/shared/projects')
    const { loadWorkspacePages } = await import('@craft-agent/shared/pages')
    const sessions = visibleSessions()
    const pages = loadWorkspacePages(root)
    const toProject = (p: ReturnType<typeof loadWorkspaceProjects>[number]): PageSmithProject => ({
      id: p.config.id,
      name: p.config.name,
      ...(p.config.description ? { description: p.config.description } : {}),
      chats: sessions.filter(s => s.projectId === p.config.id).length,
      pages: pages.filter(pg => pg.config.projectId === p.config.id).length,
      // Projects open by slug (that's their route)
      open: { type: 'project', id: p.config.slug },
    })
    const q = inv.query
    let all = loadWorkspaceProjects(root)
    if (q.projectId) all = all.filter(p => p.config.id === q.projectId)
    if (inv.op === 'get') {
      const p = all.find(x => x.config.id === inv.id)
      if (!p) throw new NotFoundError('There is no such project')
      return toProject(p)
    }
    const list = all.filter(p => matches(q.search, p.config.name, p.config.description))
    return listResult('projects', list.map(toProject), q.limit)
  }

  return async (inv: SmithInvocation, { signal }: { signal: AbortSignal }): Promise<unknown> => {
    signal.throwIfAborted()
    switch (inv.dataset) {
      case 'chats': return chats(inv)
      case 'transcripts': return transcript(inv)
      case 'drafts': return drafts(inv)
      case 'drawings': return drawings(inv)
      case 'feed': return feed(inv)
      case 'projects': return projects(inv)
      default: throw new Error('Unknown dataset')
    }
  }
}
