/**
 * The project's source as it was when a turn started, so Skip can put it back.
 *
 * A turn can touch any file, through the agent's edit tool or a shell command, so the snapshot
 * reads the whole project once before the turn, skipping folders that are built or installed
 * (node_modules, build output, VCS folders) and anything that isn't plausibly source. It refuses a
 * project too big to copy cheaply rather than offering a Skip that couldn't undo everything.
 *
 * Stored gzipped under the turn's folder, so a turn survives a restart of Smith.
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

/** Folders never read: installed, built, cached, or version control */
export const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.jj', '.hg', '.svn', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit',
  '.turbo', '.vercel', '.cache', '.parcel-cache', 'coverage', '.output', '.expo', 'Pods', 'DerivedData',
  '.venv', 'venv', '__pycache__', 'target', '.idea', '.vscode-test',
])

/** Files read as source; everything else (images, fonts, archives) is left out */
const SOURCE_EXT = /\.(tsx?|jsx?|mjs|cjs|mts|cts|css|scss|sass|less|html?|svg|json|jsonc|md|mdx|ya?ml|toml|txt|vue|svelte|astro|graphql|gql|env\.example)$/i
/** Plus these names, wherever they are */
const SOURCE_NAMES = new Set(['.gitignore', '.npmrc', '.nvmrc', '.prettierrc', '.eslintrc', '.editorconfig', 'Dockerfile', 'Makefile'])

export const SNAPSHOT_FILE_MAX_BYTES = 512 * 1024
export const SNAPSHOT_TOTAL_MAX_BYTES = 32 * 1024 * 1024
export const SNAPSHOT_MAX_FILES = 5000

export interface Snapshot {
  root: string
  takenAt: number
  /** relative path → content */
  files: Record<string, string>
}

export class SnapshotTooLarge extends Error {}

export function isSourceFile(rel: string): boolean {
  const name = rel.split('/').pop() ?? rel
  return SOURCE_EXT.test(name) || SOURCE_NAMES.has(name)
}

export function hashOf(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

/** Every source file under root, relative and with forward slashes, sorted */
export async function listSourceFiles(root: string): Promise<string[]> {
  const out: string[] = []
  async function walk(dir: string, rel: string): Promise<void> {
    let entries: import('node:fs').Dirent[]
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) await walk(path.join(dir, entry.name), childRel)
      } else if (entry.isFile() && isSourceFile(childRel)) {
        out.push(childRel)
        if (out.length > SNAPSHOT_MAX_FILES) throw new SnapshotTooLarge(`more than ${SNAPSHOT_MAX_FILES} source files`)
      }
    }
  }
  await walk(path.resolve(root), '')
  return out.sort()
}

/** Reads the files listed, skipping any over the per-file limit (it's left out of keep/skip) */
async function readFiles(root: string, rels: string[]): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  let total = 0
  for (const rel of rels) {
    const abs = path.join(root, rel)
    try {
      const info = await stat(abs)
      if (info.size > SNAPSHOT_FILE_MAX_BYTES) continue
      total += info.size
      if (total > SNAPSHOT_TOTAL_MAX_BYTES) throw new SnapshotTooLarge(`more than ${SNAPSHOT_TOTAL_MAX_BYTES / 1024 / 1024} MB of source`)
      files[rel] = await readFile(abs, 'utf8')
    } catch (err) {
      if (err instanceof SnapshotTooLarge) throw err
      // Gone or unreadable between listing and reading: not part of the snapshot
    }
  }
  return files
}

export async function takeSnapshot(root: string): Promise<Snapshot> {
  const base = path.resolve(root)
  return { root: base, takenAt: Date.now(), files: await readFiles(base, await listSourceFiles(base)) }
}

/** The project's source files as they are now, under the same rules as the snapshot */
export async function readCurrent(root: string): Promise<Record<string, string>> {
  const base = path.resolve(root)
  return readFiles(base, await listSourceFiles(base))
}

export async function saveSnapshot(file: string, snapshot: Snapshot): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, gzipSync(Buffer.from(JSON.stringify(snapshot), 'utf8')))
}

export async function loadSnapshot(file: string): Promise<Snapshot> {
  const data = JSON.parse(gunzipSync(await readFile(file)).toString('utf8')) as Snapshot
  if (!data || typeof data.root !== 'string' || typeof data.files !== 'object') throw new Error('The snapshot is damaged')
  return data
}
