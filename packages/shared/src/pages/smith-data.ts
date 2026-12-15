/**
 * Smith data for pages: what a page approved for `{ kind: 'smith', dataset }` may read, and the
 * rules that keep a read inside its approval. Pure and browser-safe (the renderer imports the
 * constants for the approval dialog); the reading itself lives in server-core
 * (pages/smith-data-executor.ts).
 *
 * Read-only by construction: there is no write op, so no approval here can change anything.
 * The page may filter a read (query) but never widen it: a grant narrowed to a project forces
 * that project onto every read, and a page asking for another project is refused, not silently
 * given the grant's project.
 */

import type { PageActionDescriptor, PageActionInvocation, PageSmithDataset, PageSmithQuery } from '@craft-agent/core';

export type { PageSmithDataset, PageSmithQuery } from '@craft-agent/core';

export const PAGE_SMITH_DATASETS: readonly PageSmithDataset[] = ['chats', 'transcripts', 'drafts', 'drawings', 'feed', 'projects'];

/** Datasets that belong to projects, so a grant for them may be narrowed to one */
export const PAGE_SMITH_PROJECT_DATASETS: readonly PageSmithDataset[] = ['chats', 'transcripts', 'projects'];

/** A list returns this many items unless the page asks for fewer */
export const PAGE_SMITH_DEFAULT_LIMIT = 50;
/** And never more than this */
export const PAGE_SMITH_MAX_LIMIT = 200;
/** Longest search text a page may send */
export const PAGE_SMITH_MAX_SEARCH = 200;

type SmithDescriptor = Extract<PageActionDescriptor, { kind: 'smith' }>;
type SmithInvocation = Extract<PageActionInvocation, { kind: 'smith' }>;

/** Why a Smith data request doesn't fit its grant, or null when it does */
export function smithInvocationMismatch(grant: SmithDescriptor, invocation: SmithInvocation): string | null {
  if (grant.dataset !== invocation.dataset) {
    return `Grant allows reading ${grant.dataset}, request reads ${invocation.dataset}`;
  }
  if (invocation.op !== 'list' && invocation.op !== 'get') return 'Unknown operation';
  if (invocation.op === 'get' && !(typeof invocation.id === 'string' && invocation.id.trim())) {
    return 'A get needs the id of the item';
  }
  // Transcripts are read one chat at a time: listing them is what `chats` is for
  if (invocation.dataset === 'transcripts' && invocation.op !== 'get') return 'Transcripts are read one chat at a time (op: get)';
  const q = invocation.query;
  if (q !== undefined && (typeof q !== 'object' || q === null || Array.isArray(q))) return 'query must be an object';
  if (q?.projectId !== undefined && grant.projectId && q.projectId !== grant.projectId) {
    return 'Request asks for a project outside the grant';
  }
  if (q?.search !== undefined && (typeof q.search !== 'string' || q.search.length > PAGE_SMITH_MAX_SEARCH)) {
    return `search must be text of at most ${PAGE_SMITH_MAX_SEARCH} characters`;
  }
  return null;
}

/**
 * The query the host runs: the page's filters, cleaned, with the grant's project forced on and the
 * limit clamped. Unknown keys are dropped, so a page can't reach host options by adding fields.
 */
export function effectiveSmithQuery(grant: SmithDescriptor, query: PageSmithQuery | undefined): PageSmithQuery {
  const q = query ?? {};
  const out: PageSmithQuery = {};
  const limit = typeof q.limit === 'number' && Number.isFinite(q.limit) ? Math.floor(q.limit) : PAGE_SMITH_DEFAULT_LIMIT;
  out.limit = Math.min(PAGE_SMITH_MAX_LIMIT, Math.max(1, limit));
  if (typeof q.since === 'number' && Number.isFinite(q.since)) out.since = q.since;
  if (typeof q.search === 'string' && q.search.trim()) out.search = q.search.trim().slice(0, PAGE_SMITH_MAX_SEARCH);
  const projectId = grant.projectId ?? (typeof q.projectId === 'string' && q.projectId ? q.projectId : undefined);
  if (projectId) out.projectId = projectId;
  if (typeof q.labelId === 'string' && q.labelId) out.labelId = q.labelId;
  if (typeof q.status === 'string' && q.status) out.status = q.status;
  if (q.starred === true) out.starred = true;
  if (q.unread === true) out.unread = true;
  return out;
}

// ============================================================================
// What a page gets back. Every item carries `open`, which the page hands back to the host
// (bridge message `open-item`) to show that item in Smith; the page never routes itself.
// ============================================================================

/** Where an item lives in Smith, for the page's `open-item` message */
export interface PageSmithOpenTarget {
  type: 'chat' | 'draft' | 'drawing' | 'feed' | 'project'
  id: string
}

/** Excerpts are cut to this many characters */
export const PAGE_SMITH_EXCERPT_CHARS = 280;

export interface PageSmithChat {
  id: string
  title: string
  status?: string
  labels: string[]
  projectId?: string
  createdAt?: number
  lastActiveAt?: number
  flagged: boolean
  archived: boolean
  /** How the chat started: the first message, at most 280 characters */
  opening?: string
  /** The start of the last reply, at most 280 characters. Only on `get` (it reads the chat). */
  lastReply?: string
  open: PageSmithOpenTarget
}

export interface PageSmithTranscript {
  id: string
  title: string
  projectId?: string
  /** User and assistant messages in order. Tool calls show by name only, never their input or output. */
  messages: Array<
    | { role: 'user' | 'assistant'; text: string; at: number }
    | { role: 'tool'; tool: string; at: number }
  >
  open: PageSmithOpenTarget
}

export interface PageSmithDraft {
  /** Library-relative path */
  id: string
  title: string
  folder: string
  words: number
  starred: boolean
  pinned: boolean
  updatedAt: number
  excerpt?: string
  /** Only on `get` */
  text?: string
  open: PageSmithOpenTarget
}

export interface PageSmithDrawing {
  id: string
  name: string
  pages: number
  layers: number
  updatedAt: number
  /** The first page as SVG markup, or null when it's empty. Only on `get`: a list stays light. */
  thumbnailSvg?: string | null
  open: PageSmithOpenTarget
}

export interface PageSmithFeedItem {
  id: string
  title: string
  source: string
  url?: string
  publishedAt?: number
  read: boolean
  starred: boolean
  excerpt?: string
  open: PageSmithOpenTarget
}

export interface PageSmithProject {
  id: string
  name: string
  description?: string
  chats: number
  pages: number
  open: PageSmithOpenTarget
}

export interface PageSmithListResult<T> {
  dataset: PageSmithDataset
  items: T[]
  /** True when more items matched than were returned (the limit cut it) */
  truncated: boolean
}
