/**
 * The writing library on disk (Node only; types in types.ts).
 *
 * Plain Markdown files under one root folder. The Writing view never rewrites a file it didn't mean to:
 * every save carries the hash of the version it was based on, and a save is refused when the
 * file changed on disk in the meantime (`WriteResult.conflict`), so an edit made in another
 * editor, by Git or by sync is never overwritten blind. Writes go to a temp file and are renamed
 * into place, so a crash never leaves half a draft.
 *
 * The Writing view's own state is in `<root>/.writing/` (flags.json, log.json, trash), never in the drafts.
 * Every path from outside is library-relative and checked by `resolveInLibrary`, which also
 * refuses symlinks that lead out of the root.
 */

import { createHash, randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, writeFile, copyFile, unlink, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { parseFrontMatter } from './front-matter.ts'
import {
  WRITING_DAILY_FOLDER,
  WRITING_STATE_FOLDER,
  type WriteResult,
  type WritingEntry,
  type WritingFile,
  type WritingFlags,
  type WritingLibrary,
} from './types.ts'

/**
 * The default library: where Lookout's drafts already live, so `kb` keeps finding them. Sentence
 * case like the rest of ~/Knowledge; macOS's default volume ignores case, so an older
 * ~/Knowledge/Writing is the same folder.
 */
export const DEFAULT_WRITING_LIBRARY = join(homedir(), 'Knowledge', 'Writing')

/** Scan caps, so a huge or deep folder can't freeze the server (the same lesson as OSS #1140) */
export const WRITING_SCAN_MAX_FILES = 5000
export const WRITING_SCAN_MAX_DEPTH = 8

const MARKDOWN = new Set(['.md', '.markdown'])
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.md$/

export class WritingPathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WritingPathError'
  }
}

export function hashContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/**
 * Resolves a library-relative path to an absolute one inside the root, or throws. Refuses empty,
 * absolute, `.`/`..` and hidden parts (so `.writing/` and `.git/` stay out of reach), backslashes,
 * NUL, and a symlink anywhere on the way that resolves outside the root.
 */
export function resolveInLibrary(root: string, relPath: string, opts: { allowRoot?: boolean } = {}): string {
  if (relPath === '' && opts.allowRoot) return resolve(root)
  if (typeof relPath !== 'string' || relPath === '' || relPath.includes('\0') || relPath.includes('\\') || relPath.startsWith('/')) {
    throw new WritingPathError(`Not a library path: ${JSON.stringify(relPath)}`)
  }
  const parts = relPath.split('/')
  if (parts.some(p => p === '' || p === '.' || p === '..' || p.startsWith('.'))) {
    throw new WritingPathError(`Not a library path: ${JSON.stringify(relPath)}`)
  }
  const rootAbs = resolve(root)
  const abs = resolve(rootAbs, ...parts)
  if (abs !== rootAbs && !abs.startsWith(rootAbs + sep)) throw new WritingPathError(`Outside the library: ${relPath}`)
  // Follow symlinks on the part of the path that exists
  let probe = abs
  while (!existsSync(probe) && probe !== rootAbs) probe = dirname(probe)
  const realRoot = existsSync(rootAbs) ? realpathSync(rootAbs) : rootAbs
  const realProbe = existsSync(probe) ? realpathSync(probe) : probe
  if (realProbe !== realRoot && !realProbe.startsWith(realRoot + sep)) {
    throw new WritingPathError(`Outside the library: ${relPath}`)
  }
  return abs
}

function toRel(root: string, abs: string): string {
  return relative(resolve(root), abs).split(sep).join('/')
}

function stateDir(root: string): string {
  return join(resolve(root), WRITING_STATE_FOLDER)
}

/** The daily note's path for a local day (yyyy-mm-dd) */
export function dailyNotePath(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new WritingPathError(`Not a day: ${day}`)
  return `${WRITING_DAILY_FOLDER}/${day}.md`
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(undefined, { granularity: 'word' })
  : null

/** Words in Markdown text, without front matter. Uses Intl.Segmenter, so CJK text counts too. */
export function countWords(text: string): number {
  const body = parseFrontMatter(text).body
  if (segmenter) {
    let n = 0
    for (const s of segmenter.segment(body)) if (s.isWordLike) n++
    return n
  }
  return (body.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length
}

/** Title (first `# heading`, else the file name) and the start of the first paragraph after it */
export function summarize(text: string, fileName: string): { title: string; excerpt: string } {
  const lines = parseFrontMatter(text).body.split(/\r?\n/)
  let title = ''
  let i = 0
  for (; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim()
    if (!line) continue
    const heading = /^#\s+(.+?)\s*#*$/.exec(line)
    if (heading) {
      title = heading[1] ?? ''
      i++
    }
    break
  }
  const paragraph: string[] = []
  for (; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim()
    if (!line) {
      if (paragraph.length) break
      continue
    }
    if (/^#{1,6}\s/.test(line) || /^(```|~~~|---|\*\*\*)/.test(line)) {
      if (paragraph.length) break
      continue
    }
    paragraph.push(line.replace(/^([-*+]|\d+[.)])\s+/, '').replace(/^>\s?/, ''))
  }
  const plain = paragraph.join(' ').replace(/[*_`~]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  return {
    title: title || fileName.replace(/\.(md|markdown)$/i, ''),
    excerpt: plain.length > 160 ? `${plain.slice(0, 157).trimEnd()}…` : plain,
  }
}

// ---------------------------------------------------------------------------
// State in .writing/
// ---------------------------------------------------------------------------

interface FlagsFile { starred: string[]; pinned: string[] }
/**
 * `.writing/log.json`: words added per local day, in total (`days`) and per draft (`files`, day →
 * library path → words), so Today can say what each draft gained that day.
 */
interface LogFile { days: Record<string, number>; files?: Record<string, Record<string, number>> }

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

async function writeAtomic(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`)
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, path)
}

/** Writes a file under `.writing/` in a subfolder (`drafts/<id>.json`), atomically */
export async function writeStateFileAt(root: string, parts: string[], content: string): Promise<void> {
  if (parts.length === 0 || parts.some(p => !/^[A-Za-z0-9_.-]+$/.test(p) || p.startsWith('.'))) throw new WritingPathError(`Not a state path: ${parts.join('/')}`)
  await writeAtomic(join(stateDir(root), ...parts), content)
}

/** Writes one of the Writing view's own files in `.writing/` (flags, log, prompts…), atomically */
export async function writeStateFile(root: string, name: string, content: string): Promise<void> {
  if (!/^[a-z][a-z0-9-]*\.json$/.test(name)) throw new WritingPathError(`Not a state file: ${name}`)
  await writeAtomic(join(stateDir(root), name), content)
}

async function readFlags(root: string): Promise<FlagsFile> {
  const f = await readJson<Partial<FlagsFile>>(join(stateDir(root), 'flags.json'), {})
  return { starred: Array.isArray(f.starred) ? f.starred : [], pinned: Array.isArray(f.pinned) ? f.pinned : [] }
}

async function writeFlags(root: string, flags: FlagsFile): Promise<void> {
  await writeAtomic(join(stateDir(root), 'flags.json'), JSON.stringify(flags, null, 2) + '\n')
}

async function readLogFile(root: string): Promise<LogFile> {
  const log = await readJson<Partial<LogFile>>(join(stateDir(root), 'log.json'), {})
  const isMap = (v: unknown): v is Record<string, never> => !!v && typeof v === 'object' && !Array.isArray(v)
  return { days: isMap(log.days) ? log.days : {}, files: isMap(log.files) ? log.files : {} }
}

async function writeLogFile(root: string, log: LogFile): Promise<void> {
  await writeAtomic(join(stateDir(root), 'log.json'), JSON.stringify(log, null, 2) + '\n')
}

export async function readWritingLog(root: string): Promise<Record<string, number>> {
  return (await readLogFile(root)).days
}

/** Local calendar day for a timestamp, yyyy-mm-dd */
export function localDay(at: Date): string {
  const y = at.getFullYear()
  const m = String(at.getMonth() + 1).padStart(2, '0')
  const d = String(at.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

async function addToLog(root: string, relPath: string, words: number, now: Date): Promise<void> {
  if (words <= 0) return
  const log = await readLogFile(root)
  const day = localDay(now)
  log.days[day] = (log.days[day] ?? 0) + words
  const files = (log.files ??= {})
  const forDay = (files[day] ??= {})
  forDay[relPath] = (forDay[relPath] ?? 0) + words
  await writeLogFile(root, log)
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

/** Makes the root if it's missing (the default ~/Knowledge/Writing may not exist yet). */
export async function ensureLibrary(root: string): Promise<void> {
  await mkdir(resolve(root), { recursive: true })
}

/** The front matter key that names the chat a draft came from */
export const WRITING_SESSION_KEY = 'session'

function sessionOf(content: string): { sessionId?: string } {
  if (!content.startsWith('---')) return {}
  const id = parseFrontMatter(content).data[WRITING_SESSION_KEY]
  return id ? { sessionId: id } : {}
}

export async function loadWritingLibrary(root: string): Promise<WritingLibrary> {
  await ensureLibrary(root)
  const rootAbs = resolve(root)
  const flags = await readFlags(root)
  const starred = new Set(flags.starred)
  const pinned = new Set(flags.pinned)
  const entries: WritingEntry[] = []
  const folders: string[] = []
  let truncated = false

  // Breadth-first, hidden folders and symlinked folders skipped, capped in depth and files
  const queue: Array<{ abs: string; depth: number }> = [{ abs: rootAbs, depth: 0 }]
  while (queue.length) {
    const { abs, depth } = queue.shift()!
    let items: import('node:fs').Dirent[]
    try {
      items = await readdir(abs, { withFileTypes: true })
    } catch {
      continue
    }
    items.sort((a, b) => a.name.localeCompare(b.name))
    for (const item of items) {
      if (item.name.startsWith('.')) continue
      const childAbs = join(abs, item.name)
      if (item.isDirectory()) {
        if (depth + 1 > WRITING_SCAN_MAX_DEPTH) { truncated = true; continue }
        const rel = toRel(rootAbs, childAbs)
        if (rel !== WRITING_DAILY_FOLDER) folders.push(rel)
        queue.push({ abs: childAbs, depth: depth + 1 })
        continue
      }
      if (!item.isFile() || !MARKDOWN.has(extname(item.name).toLowerCase())) continue
      if (entries.length >= WRITING_SCAN_MAX_FILES) { truncated = true; continue }
      try {
        const [content, info] = await Promise.all([readFile(childAbs, 'utf8'), stat(childAbs)])
        const rel = toRel(rootAbs, childAbs)
        const { title, excerpt } = summarize(content, item.name)
        const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
        const dayMatch = folder === WRITING_DAILY_FOLDER ? DAY_FILE.exec(item.name) : null
        entries.push({
          path: rel,
          title,
          excerpt,
          words: countWords(content),
          folder,
          modifiedAt: info.mtimeMs,
          createdAt: info.birthtimeMs || info.ctimeMs,
          starred: starred.has(rel),
          pinned: pinned.has(rel),
          ...(dayMatch ? { day: dayMatch[1] } : {}),
          ...sessionOf(content),
        })
      } catch {
        // Unreadable file (permissions, cloud-evicted): leave it out rather than fail the list
      }
    }
  }
  folders.sort((a, b) => a.localeCompare(b))
  const log = await readLogFile(root)
  return { root: rootAbs, entries, folders, log: log.days, fileLog: log.files ?? {}, truncated }
}

export async function readWritingFile(root: string, relPath: string): Promise<WritingFile | null> {
  const abs = resolveInLibrary(root, relPath)
  try {
    const [content, info] = await Promise.all([readFile(abs, 'utf8'), stat(abs)])
    return { path: relPath, content, hash: hashContent(content), modifiedAt: info.mtimeMs }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

/**
 * Saves a draft. `baseHash` is the hash of the version the edit started from, or null for a new
 * file. The save is refused, and nothing is written, when the file on disk isn't that version.
 * Words added (never removed) are counted toward today's log.
 */
export async function writeWritingFile(
  root: string,
  relPath: string,
  content: string,
  baseHash: string | null,
  now: Date = new Date(),
): Promise<WriteResult> {
  if (!MARKDOWN.has(extname(relPath).toLowerCase())) throw new WritingPathError(`Drafts are Markdown files: ${relPath}`)
  const abs = resolveInLibrary(root, relPath)
  const current = await readWritingFile(root, relPath)
  if ((current?.hash ?? null) !== baseHash) {
    return { ok: false, conflict: { content: current?.content ?? null, hash: current?.hash ?? null } }
  }
  await writeAtomic(abs, content)
  await addToLog(root, relPath, countWords(content) - (current ? countWords(current.content) : 0), now)
  const info = await stat(abs)
  return { ok: true, path: relPath, hash: hashContent(content), modifiedAt: info.mtimeMs }
}

/** A file name from a title: keeps spaces and case, drops what file systems or URLs trip on */
export function fileNameForTitle(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|#\0]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '')
  return `${(cleaned || 'Untitled').slice(0, 120)}.md`
}

async function uniquePath(root: string, folder: string, fileName: string): Promise<string> {
  const stem = fileName.replace(/\.md$/i, '')
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? `${stem}.md` : `${stem} ${n}.md`
    const rel = folder ? `${folder}/${name}` : name
    if (!existsSync(resolveInLibrary(root, rel))) return rel
  }
  throw new Error(`No free name for ${fileName}`)
}

/**
 * Creates a new draft with its title as the first heading, or with `content` when it's given
 * (Feed's Save to writes the source's front matter and a quote). Returns its path.
 */
export async function createWritingDraft(root: string, title: string, folder = '', now: Date = new Date(), content?: string): Promise<string> {
  if (folder) resolveInLibrary(root, folder)
  const rel = await uniquePath(root, folder, fileNameForTitle(title))
  const result = await writeWritingFile(root, rel, content ?? `# ${title.trim() || 'Untitled'}\n\n`, null, now)
  if (!result.ok) throw new Error(`Couldn't create ${rel}`)
  return rel
}

export async function createWritingFolder(root: string, folder: string): Promise<void> {
  await mkdir(resolveInLibrary(root, folder), { recursive: true })
}

/** Moves or renames a draft, keeping its flags. `toPath` must not exist. Returns the new path. */
export async function moveWritingFile(root: string, fromPath: string, toPath: string): Promise<string> {
  const from = resolveInLibrary(root, fromPath)
  const to = resolveInLibrary(root, toPath)
  if (!MARKDOWN.has(extname(toPath).toLowerCase())) throw new WritingPathError(`Drafts are Markdown files: ${toPath}`)
  if (existsSync(to)) throw new WritingPathError(`Already exists: ${toPath}`)
  await mkdir(dirname(to), { recursive: true })
  await rename(from, to)
  const flags = await readFlags(root)
  const swap = (list: string[]) => list.map(p => (p === fromPath ? toPath : p))
  await writeFlags(root, { starred: swap(flags.starred), pinned: swap(flags.pinned) })
  // The draft's past days go with it
  const log = await readLogFile(root)
  let moved = false
  for (const forDay of Object.values(log.files ?? {})) {
    if (forDay[fromPath] === undefined) continue
    forDay[toPath] = (forDay[toPath] ?? 0) + forDay[fromPath]!
    delete forDay[fromPath]
    moved = true
  }
  if (moved) await writeLogFile(root, log)
  return toPath
}

export async function setWritingFlags(root: string, relPath: string, change: WritingFlags): Promise<void> {
  resolveInLibrary(root, relPath)
  const flags = await readFlags(root)
  const apply = (list: string[], on: boolean | undefined) =>
    on === undefined ? list : on ? [...new Set([...list, relPath])] : list.filter(p => p !== relPath)
  await writeFlags(root, { starred: apply(flags.starred, change.starred), pinned: apply(flags.pinned, change.pinned) })
}

/**
 * Moves a draft to the Trash, never deletes it: on macOS the user's ~/.Trash, elsewhere
 * `.writing/trash/` in the library. Returns where it went.
 */
export async function trashWritingFile(root: string, relPath: string, trashDir?: string): Promise<string> {
  const abs = resolveInLibrary(root, relPath)
  await lstat(abs)
  const target = trashDir ?? (process.platform === 'darwin' ? join(homedir(), '.Trash') : join(stateDir(root), 'trash'))
  await mkdir(target, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  let dest = join(target, basename(abs))
  if (existsSync(dest)) dest = join(target, `${basename(abs, extname(abs))} ${stamp}${extname(abs)}`)
  try {
    await rename(abs, dest)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err
    await copyFile(abs, dest)
    await unlink(abs)
  }
  await setWritingFlags(root, relPath, { starred: false, pinned: false })
  return dest
}

/**
 * Searches the library's Markdown for the Margin's `search` action: every word of the query must
 * appear (case-insensitive); results are ranked by how often they do, with a snippet around the
 * first hit. Daily notes and drafts alike; hidden folders and the excluded path are skipped.
 */
export async function searchWritingLibrary(
  root: string,
  query: string,
  options: { limit?: number; exclude?: string } = {},
): Promise<Array<{ path: string; title: string; snippet: string }>> {
  const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 1).slice(0, 8)
  if (words.length === 0) return []
  const lib = await loadWritingLibrary(root)
  const scored: Array<{ path: string; title: string; snippet: string; score: number }> = []
  for (const entry of lib.entries) {
    if (entry.path === options.exclude) continue
    let content: string
    try {
      content = await readFile(resolveInLibrary(root, entry.path), 'utf8')
    } catch {
      continue
    }
    const lower = content.toLowerCase()
    if (!words.every(w => lower.includes(w))) continue
    const score = words.reduce((n, w) => n + lower.split(w).length - 1, 0)
    const at = lower.indexOf(words[0]!)
    const snippet = content.slice(Math.max(0, at - 120), at + 280).replace(/\s+/g, ' ').trim()
    scored.push({ path: entry.path, title: entry.title, snippet, score })
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, options.limit ?? 5).map(({ score: _score, ...m }) => m)
}
