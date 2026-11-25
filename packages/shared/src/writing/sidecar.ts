/**
 * A draft's sidecar: the Margin's threads and pending proposals, kept next to the library in
 * `.newt/drafts/<id>.json`, never in the Markdown. The `id` is the one line Newt adds to a file,
 * in its front matter, the first time it's commented on (front-matter.ts ensureFrontMatterId).
 *
 * Anchors are text ranges plus the passage and a little text either side. The file can change
 * in another editor, in Git or in sync, so each anchor is checked against the text when the draft
 * opens (`reanchor`): kept, found again nearby, or marked lost.
 *
 * This file has a pure part (types, reanchoring; safe in the renderer through './sidecar-types')
 * and the Node part (read/write with a hash check, like drafts).
 */

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeStateFileAt } from './library.ts'
import { WRITING_STATE_FOLDER } from './types.ts'
import type { MarginSidecar } from './sidecar-types.ts'

export * from './sidecar-types.ts'

const ID = /^[A-Za-z0-9_-]{6,64}$/

function sidecarPath(root: string, id: string): string {
  if (!ID.test(id)) throw new Error(`Not a draft id: ${id}`)
  return join(root, WRITING_STATE_FOLDER, 'drafts', `${id}.json`)
}

export function sidecarHash(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

export async function readSidecar(root: string, id: string): Promise<{ sidecar: MarginSidecar; hash: string | null }> {
  try {
    const raw = await readFile(sidecarPath(root, id), 'utf8')
    const parsed = JSON.parse(raw) as Partial<MarginSidecar>
    return {
      sidecar: { version: 1, threads: Array.isArray(parsed.threads) ? parsed.threads : [], proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [] },
      hash: sidecarHash(raw),
    }
  } catch {
    return { sidecar: { version: 1, threads: [], proposals: [] }, hash: null }
  }
}

/** Saves the sidecar unless it changed since `baseHash` (null for a new one); returns the new hash or a conflict */
export async function writeSidecar(
  root: string,
  id: string,
  sidecar: MarginSidecar,
  baseHash: string | null,
): Promise<{ ok: true; hash: string } | { ok: false; current: MarginSidecar; hash: string | null }> {
  const current = await readSidecar(root, id)
  if (current.hash !== baseHash) return { ok: false, current: current.sidecar, hash: current.hash }
  const content = JSON.stringify({ ...sidecar, version: 1 }, null, 2) + '\n'
  await writeStateFileAt(root, ['drafts', `${id}.json`], content)
  return { ok: true, hash: sidecarHash(content) }
}
