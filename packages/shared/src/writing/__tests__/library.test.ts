import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  countWords,
  createWritingDraft,
  dailyNotePath,
  fileNameForTitle,
  hashContent,
  loadWritingLibrary,
  moveWritingFile,
  readWritingFile,
  readWritingLog,
  resolveInLibrary,
  setWritingFlags,
  summarize,
  trashWritingFile,
  writeWritingFile,
  WritingPathError,
} from '../library'
import { ensureFrontMatterId, parseFrontMatter, setFrontMatterValue } from '../front-matter'

let root: string
let outside: string
const day = new Date(2026, 10, 25, 9, 30)

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'writing-lib-'))
  outside = mkdtempSync(join(tmpdir(), 'writing-out-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

describe('paths', () => {
  it('keeps every path inside the library', () => {
    expect(resolveInLibrary(root, 'Essays/a.md')).toBe(join(root, 'Essays', 'a.md'))
    for (const bad of ['', '/etc/passwd', '../x.md', 'a/../../x.md', '.writing/flags.json', 'a//b.md', 'C:\\x.md', 'a\0.md', '.git/config']) {
      expect(() => resolveInLibrary(root, bad)).toThrow(WritingPathError)
    }
  })

  it('refuses a symlink that leads out of the library', () => {
    symlinkSync(outside, join(root, 'escape'))
    expect(() => resolveInLibrary(root, 'escape/secret.md')).toThrow(WritingPathError)
  })

  it('names daily notes by day', () => {
    expect(dailyNotePath('2026-11-25')).toBe('daily/2026-11-25.md')
    expect(() => dailyNotePath('25/11/2026')).toThrow(WritingPathError)
  })
})

describe('text', () => {
  it('counts words without front matter, CJK included', () => {
    expect(countWords('---\nid: x\n---\n# Hello there\n\nOne two three.')).toBe(5)
    expect(countWords('')).toBe(0)
    expect(countWords('今日は良い天気です')).toBeGreaterThan(1)
  })

  it('takes the title from the first heading and an excerpt from the first paragraph', () => {
    expect(summarize('# A lighter Today\n\nWriting is the **part** of the app I use every day.\n\nMore.', 'x.md'))
      .toEqual({ title: 'A lighter Today', excerpt: 'Writing is the part of the app I use every day.' })
    expect(summarize('Just text', 'notes on glass.md').title).toBe('notes on glass')
    expect(summarize(`# T\n\n${'word '.repeat(80)}`, 't.md').excerpt.endsWith('…')).toBe(true)
  })

  it('makes safe file names from titles', () => {
    expect(fileNameForTitle('A lighter Today')).toBe('A lighter Today.md')
    expect(fileNameForTitle('Why/how: a #test?')).toBe('Why how a test.md')
    expect(fileNameForTitle('   ')).toBe('Untitled.md')
    expect(fileNameForTitle('..hidden')).toBe('hidden.md')
  })
})

describe('front matter', () => {
  it('reads simple key: value lines', () => {
    const fm = parseFrontMatter('---\ntitle: "Hi"\nid: abc\n---\nBody')
    expect(fm.data).toEqual({ title: 'Hi', id: 'abc' })
    expect(fm.body).toBe('Body')
  })

  it('adds an id once and leaves everything else alone', () => {
    const fresh = ensureFrontMatterId('# T\n', () => 'n1')
    expect(fresh).toEqual({ text: '---\nid: n1\n---\n# T\n', id: 'n1', added: true })
    const existing = ensureFrontMatterId('---\ntags: a\n---\nX', () => 'n2')
    expect(existing.text).toBe('---\nid: n2\ntags: a\n---\nX')
    expect(ensureFrontMatterId(existing.text, () => 'n3')).toEqual({ text: existing.text, id: 'n2', added: false })
  })
})

describe('saving', () => {
  it('creates, reads and saves against the hash it started from', async () => {
    const path = await createWritingDraft(root, 'A lighter Today', '', day)
    expect(path).toBe('A lighter Today.md')
    const file = (await readWritingFile(root, path))!
    expect(file.content).toBe('# A lighter Today\n\n')
    const saved = await writeWritingFile(root, path, file.content + 'One two three.', file.hash, day)
    expect(saved.ok).toBe(true)
    expect((await readWritingFile(root, path))!.content).toContain('One two three.')
  })

  it('refuses to write over a change made on disk, and writes nothing', async () => {
    const path = await createWritingDraft(root, 'Draft', '', day)
    const file = (await readWritingFile(root, path))!
    writeFileSync(join(root, path), '# Draft\n\nEdited in another app.\n')
    const result = await writeWritingFile(root, path, '# Draft\n\nMine.\n', file.hash, day)
    expect(result).toEqual({ ok: false, conflict: { content: '# Draft\n\nEdited in another app.\n', hash: hashContent('# Draft\n\nEdited in another app.\n') } })
    expect(readFileSync(join(root, path), 'utf8')).toContain('another app')
  })

  it('refuses to create over an existing file', async () => {
    writeFileSync(join(root, 'x.md'), 'there')
    const result = await writeWritingFile(root, 'x.md', 'new', null, day)
    expect(result.ok).toBe(false)
  })

  it('only saves Markdown', async () => {
    await expect(writeWritingFile(root, 'x.txt', 'a', null, day)).rejects.toThrow(WritingPathError)
  })

  it('logs words added per local day, never words removed', async () => {
    const path = await createWritingDraft(root, 'Log', '', day)
    let file = (await readWritingFile(root, path))!
    await writeWritingFile(root, path, '# Log\n\none two three four', file.hash, day)
    file = (await readWritingFile(root, path))!
    await writeWritingFile(root, path, '# Log\n\none', file.hash, day)
    expect(await readWritingLog(root)).toEqual({ '2026-11-25': 5 })
  })

  it('logs each draft\'s words per day, and keeps them with the draft when it moves', async () => {
    const a = await createWritingDraft(root, 'A', '', day)
    const b = await createWritingDraft(root, 'B', '', day)
    await writeWritingFile(root, a, '# A\n\none two', (await readWritingFile(root, a))!.hash, day)
    await writeWritingFile(root, b, '# B\n\nthree', (await readWritingFile(root, b))!.hash, day)
    expect((await loadWritingLibrary(root)).fileLog).toEqual({ '2026-11-25': { 'A.md': 3, 'B.md': 2 } }) // titles count: a new draft starts as `# A`
    await moveWritingFile(root, a, 'Essays/A.md')
    const lib = await loadWritingLibrary(root)
    expect(lib.fileLog).toEqual({ '2026-11-25': { 'Essays/A.md': 3, 'B.md': 2 } })
    expect(lib.log).toEqual({ '2026-11-25': 5 })
  })

  it('names a new draft so it never replaces one', async () => {
    await createWritingDraft(root, 'Same', '', day)
    expect(await createWritingDraft(root, 'Same', '', day)).toBe('Same 2.md')
  })
})

describe('the library', () => {
  it('lists drafts, folders, daily notes and flags, skipping hidden things', async () => {
    mkdirSync(join(root, 'Essays'))
    mkdirSync(join(root, 'daily'))
    mkdirSync(join(root, '.git'))
    writeFileSync(join(root, 'Essays', 'Glass.md'), '# On glass\n\nContrast first.')
    writeFileSync(join(root, 'daily', '2026-11-25.md'), 'Today I wrote.')
    writeFileSync(join(root, '.git', 'x.md'), 'hidden')
    writeFileSync(join(root, 'notes.txt'), 'not markdown')
    await setWritingFlags(root, 'Essays/Glass.md', { starred: true })

    const lib = await loadWritingLibrary(root)
    expect(lib.folders).toEqual(['Essays'])
    expect(lib.entries.map(e => e.path).sort()).toEqual(['Essays/Glass.md', 'daily/2026-11-25.md'])
    const glass = lib.entries.find(e => e.path === 'Essays/Glass.md')!
    expect(glass).toMatchObject({ title: 'On glass', excerpt: 'Contrast first.', folder: 'Essays', starred: true, pinned: false, words: 4 })
    expect(lib.entries.find(e => e.day)?.day).toBe('2026-11-25')
    expect(lib.truncated).toBe(false)
  })

  it('makes a missing library folder', async () => {
    const fresh = join(root, 'not-yet')
    expect((await loadWritingLibrary(fresh)).entries).toEqual([])
    expect(existsSync(fresh)).toBe(true)
  })

  it('moves a draft and keeps its flags', async () => {
    const path = await createWritingDraft(root, 'Move me', '', day)
    await setWritingFlags(root, path, { pinned: true })
    await moveWritingFile(root, path, 'Essays/Moved.md')
    const lib = await loadWritingLibrary(root)
    expect(lib.entries.map(e => [e.path, e.pinned])).toEqual([['Essays/Moved.md', true]])
    await expect(moveWritingFile(root, 'Essays/Moved.md', 'Essays/Moved.md')).rejects.toThrow()
  })

  it('moves a trashed draft out of the library, never deletes it', async () => {
    const path = await createWritingDraft(root, 'Bin', '', day)
    const trash = join(outside, 'Trash')
    const dest = await trashWritingFile(root, path, trash)
    expect(existsSync(join(root, path))).toBe(false)
    expect(readFileSync(dest, 'utf8')).toBe('# Bin\n\n')
  })
})

describe('the chat a draft came from', () => {
  it('sets one front matter line and leaves the rest alone', () => {
    expect(setFrontMatterValue('# Hi\n', 'session', 's1')).toBe('---\nsession: s1\n---\n# Hi\n')
    const withBlock = '---\nid: abc\nsource: https://x.test\n---\n# Hi\n'
    expect(setFrontMatterValue(withBlock, 'session', 's1')).toBe('---\nid: abc\nsource: https://x.test\nsession: s1\n---\n# Hi\n')
    expect(setFrontMatterValue('---\nsession: old\n---\nBody', 'session', 'new\nline')).toBe('---\nsession: new line\n---\nBody')
    expect(setFrontMatterValue('---\r\nid: a\r\n---\r\nBody', 'session', 's1')).toBe('---\r\nid: a\r\nsession: s1\r\n---\r\nBody')
    expect(parseFrontMatter(setFrontMatterValue(withBlock, 'session', 's1')).data).toEqual({ id: 'abc', source: 'https://x.test', session: 's1' })
  })

  it('lists the session a draft names', async () => {
    await createWritingDraft(root, 'From a chat', '', day, setFrontMatterValue('# From a chat\n\nHello\n', 'session', 'abc-123'))
    await createWritingDraft(root, 'By hand', '', day)
    const lib = await loadWritingLibrary(root)
    const byTitle = Object.fromEntries(lib.entries.map(e => [e.title, e]))
    expect(byTitle['From a chat']?.sessionId).toBe('abc-123')
    expect(byTitle['By hand']?.sessionId).toBeUndefined()
  })
})
