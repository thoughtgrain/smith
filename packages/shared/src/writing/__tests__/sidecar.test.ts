import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { anchorFor, countWordsIn, DEFAULT_STYLE_NOTE, readDefaultStyleNote, readSidecar, reanchor, reanchorSidecar, writeDefaultStyleNote, writeSidecar, type MarginSidecar } from '../sidecar'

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
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'writing-side-')) })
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

  it('keeps waiting proposals and the monospace choice', async () => {
    const doc = 'One two three.'
    const proposal = { id: 'p1', text: 'One.', label: 'Shorten', model: 'm', anchor: anchorFor(doc, 0, 14) }
    await writeSidecar(root, 'draft9', { version: 1, threads: [], proposals: [proposal], monospace: true }, null)
    const { sidecar } = await readSidecar(root, 'draft9')
    expect(sidecar.proposals).toEqual([proposal])
    expect(sidecar.monospace).toBe(true)
    expect(reanchorSidecar('Intro. ' + doc, sidecar).proposals[0]!.anchor.from).toBe(7)
  })

  it('refuses ids that could leave the folder', async () => {
    await expect(readSidecar(root, '../etc')).resolves.toMatchObject({ hash: null })
    await expect(writeSidecar(root, '../etc', { version: 1, threads: [], proposals: [] }, null)).rejects.toThrow()
  })
})

describe('authorship and style', () => {
  it('reanchors helper spans and drops the ones that are gone', () => {
    const doc = 'Mine. Helper wrote this. Mine again.'
    const span = anchorFor(doc, 6, 24)
    const out = reanchorSidecar('Intro. ' + doc, { version: 1, threads: [], proposals: [], authorship: [span, anchorFor(doc, 0, 4)], styleNote: 'Plain.' })
    expect(out.authorship!.map(a => a.text)).toEqual(['Helper wrote this.', 'Mine'])
    expect(out.authorship![0]!.from).toBe(13)
    expect(reanchorSidecar('Nothing left.', { version: 1, threads: [], proposals: [], authorship: [span] }).authorship).toEqual([])
    expect(out.styleNote).toBe('Plain.')
  })

  it('counts words like the status bar', () => {
    expect(countWordsIn("It's a mark — two words, not 12.")).toBe(7)
  })
})

describe('default style note', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'writing-style-')) })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('starts from my rules, saves, and goes back to them when emptied', async () => {
    expect(await readDefaultStyleNote(root)).toBe(DEFAULT_STYLE_NOTE)
    expect(DEFAULT_STYLE_NOTE).toContain('First person')
    await writeDefaultStyleNote(root, 'Short sentences.')
    expect(await readDefaultStyleNote(root)).toBe('Short sentences.')
    expect(await writeDefaultStyleNote(root, '  ')).toBe(DEFAULT_STYLE_NOTE)
  })
})
