import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { anchorFor, readSidecar, reanchor, reanchorSidecar, writeSidecar, type MarginSidecar } from '../sidecar'

const DOC = 'Running a crew on a laptop does not work. Five agents share one memory budget, so they take turns.'

describe('reanchor', () => {
  const a = anchorFor(DOC, DOC.indexOf('Five agents'), DOC.indexOf(', so'))

  it('keeps an anchor whose passage is still there', () => {
    expect(reanchor(DOC, a)).toEqual(a)
  })

  it('follows the passage when text is added before it', () => {
    const moved = reanchor('New opening. ' + DOC, a)!
    expect(moved.from).toBe(a.from + 13)
    expect(moved.text).toBe(a.text)
  })

  it('picks the occurrence with matching surroundings', () => {
    const doc = 'Five agents share one memory budget. ' + DOC
    const found = reanchor(doc, { ...a, from: 0, to: 0 })!
    expect(found.from).toBe(doc.lastIndexOf('Five agents'))
  })

  it('finds an insertion point by the text either side', () => {
    const at = DOC.indexOf(' Five')
    const point = anchorFor(DOC, at, at)
    expect(reanchor('Intro. ' + DOC, point)!.from).toBe(at + 7)
  })

  it('reports a passage that is gone', () => {
    expect(reanchor('Something else entirely.', a)).toBeNull()
  })
})

describe('reanchorSidecar', () => {
  it('marks lost threads and drops lost proposals', () => {
    const anchor = anchorFor(DOC, 0, 7)
    const side: MarginSidecar = {
      version: 1,
      threads: [{ id: 't', anchor, messages: [], createdAt: 1 }],
      proposals: [{ id: 'p', text: 'x', label: 'Shorten', model: 'm', anchor }],
    }
    const out = reanchorSidecar('Different text.', side)
    expect(out.threads[0]!.lost).toBe(true)
    expect(out.proposals).toEqual([])
  })
})

describe('sidecar files', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'newt-side-')) })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('saves with a hash check and refuses a stale write', async () => {
    const empty = await readSidecar(root, 'draft123')
    expect(empty.hash).toBeNull()
    const first = await writeSidecar(root, 'draft123', { version: 1, threads: [], proposals: [] }, null)
    expect(first.ok).toBe(true)
    const stale = await writeSidecar(root, 'draft123', { version: 1, threads: [], proposals: [] }, null)
    expect(stale.ok).toBe(false)
    const read = await readSidecar(root, 'draft123')
    expect(read.hash).toBe(first.ok ? first.hash : '')
  })

  it('refuses ids that could leave the folder', async () => {
    await expect(readSidecar(root, '../etc')).resolves.toMatchObject({ hash: null })
    await expect(writeSidecar(root, '../etc', { version: 1, threads: [], proposals: [] }, null)).rejects.toThrow()
  })
})
