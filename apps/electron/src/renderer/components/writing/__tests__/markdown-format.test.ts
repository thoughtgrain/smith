import { describe, it, expect } from 'bun:test'
import { applyEdit, blockStyleAt, insertBlock, insertLink, idInsertion, libraryLink, relativeLibraryPath, titleTarget, setBlockStyle, toggleInlineMark, type FormatEdit } from '../markdown-format'

const run = (text: string, edit: FormatEdit) => ({ text: applyEdit(text, edit), sel: edit.selection })

describe('inline marks', () => {
  it('wraps, then unwraps from inside or outside the marks', () => {
    const a = run('one two', toggleInlineMark('one two', { from: 4, to: 7 }, 'bold'))
    expect(a.text).toBe('one **two**')
    expect(a.text.slice(a.sel.from, a.sel.to)).toBe('two')
    const b = run(a.text, toggleInlineMark(a.text, a.sel, 'bold'))
    expect(b.text).toBe('one two')
    expect(b.text.slice(b.sel.from, b.sel.to)).toBe('two')
    const c = run('one **two**', toggleInlineMark('one **two**', { from: 4, to: 11 }, 'bold'))
    expect(c.text).toBe('one two')
  })

  it('puts the cursor between the marks with nothing selected', () => {
    const r = run('ab', toggleInlineMark('ab', { from: 1, to: 1 }, 'code'))
    expect(r.text).toBe('a``b')
    expect(r.sel).toEqual({ from: 2, to: 2 })
  })

  it('uses _ for italic and ~~ for strikethrough', () => {
    expect(applyEdit('x', toggleInlineMark('x', { from: 0, to: 1 }, 'italic'))).toBe('_x_')
    expect(applyEdit('x', toggleInlineMark('x', { from: 0, to: 1 }, 'strikethrough'))).toBe('~~x~~')
  })
})

describe('links', () => {
  it('turns text into a link and selects the url', () => {
    const r = run('see docs', insertLink('see docs', { from: 4, to: 8 }))
    expect(r.text).toBe('see [docs](url)')
    expect(r.text.slice(r.sel.from, r.sel.to)).toBe('url')
  })

  it('turns a selected url into the target and puts the cursor in the label', () => {
    const r = run('https://example.com', insertLink('https://example.com', { from: 0, to: 19 }))
    expect(r.text).toBe('[](https://example.com)')
    expect(r.sel).toEqual({ from: 1, to: 1 })
  })
})

describe('block styles', () => {
  it('switches between headings, lists and body, keeping indents', () => {
    const text = '## Title\n- one\n  - two\n\nPlain'
    expect(applyEdit(text, setBlockStyle(text, { from: 0, to: 0 }, 'h1'))).toBe('# Title\n- one\n  - two\n\nPlain')
    expect(applyEdit(text, setBlockStyle(text, { from: 10, to: 20 }, 'number'))).toBe('## Title\n1. one\n  2. two\n\nPlain')
    expect(applyEdit(text, setBlockStyle(text, { from: 0, to: text.length }, 'body'))).toBe('Title\none\n  two\n\nPlain')
    expect(applyEdit('- [x] done', setBlockStyle('- [x] done', { from: 7, to: 7 }, 'quote'))).toBe('> done')
  })

  it('keeps the cursor on the same word', () => {
    const r = run('Title', setBlockStyle('Title', { from: 2, to: 2 }, 'h2'))
    expect(r.text).toBe('## Title')
    expect(r.text.slice(r.sel.from)).toBe('tle')
  })

  it('reports the style at a position', () => {
    const text = '# A\n> q\n- [ ] t\n3. n\nbody'
    expect([0, 5, 9, 16, 21].map(p => blockStyleAt(text, p))).toEqual(['h1', 'quote', 'task', 'number', 'body'])
  })
})

describe('insert', () => {
  it('puts blocks on their own lines after the current one', () => {
    const r = run('Para', insertBlock('Para', { from: 2, to: 2 }, 'codeBlock'))
    expect(r.text).toBe('Para\n\n```\n\n```\n')
    expect(r.sel.from).toBe('Para\n\n```\n'.length)
    expect(applyEdit('', insertBlock('', { from: 0, to: 0 }, 'divider'))).toBe('---\n')
  })

  it('numbers footnotes after the highest one', () => {
    const text = 'One[^1] two.\n\n[^1]: first'
    const r = run(text, insertBlock(text, { from: 11, to: 11 }, 'footnote'))
    expect(r.text).toBe('One[^1] two[^2].\n\n[^1]: first\n\n[^2]: ')
    expect(r.sel.from).toBe(r.text.length)
  })
})

describe('library links', () => {
  it('finds the relative path between library files', () => {
    expect(relativeLibraryPath('daily/2026-11-25.md', 'daily/2026-11-24.md')).toBe('2026-11-24.md')
    expect(relativeLibraryPath('daily/2026-11-25.md', 'Essays/A lighter Today.md')).toBe('../Essays/A lighter Today.md')
    expect(relativeLibraryPath('Top.md', 'daily/2026-11-25.md')).toBe('daily/2026-11-25.md')
    expect(relativeLibraryPath('Essays/Deep/X.md', 'Essays/Y.md')).toBe('../Y.md')
  })

  it('writes a plain Markdown link with brackets escaped and spaces kept', () => {
    expect(libraryLink('A [draft]', 'daily/2026-11-25.md', 'Essays/A lighter Today.md'))
      .toBe('[A \\[draft\\]](<../Essays/A lighter Today.md>)')
  })
})

describe('titleTarget', () => {
  it("replaces the first heading's text, or adds a heading at the top", () => {
    const text = 'intro\n# Old title\n\nBody'
    const t = titleTarget(text)
    expect(text.slice(t.from, t.to)).toBe('Old title')
    expect(titleTarget('No heading here.')).toEqual({ from: 0, to: 0, prefix: '# ', suffix: '\n\n' })
  })
})

describe('idInsertion', () => {
  it('adds a block at the top and keeps the selection on its text', () => {
    const text = 'Hello world'
    const next = '---\nid: abc123\n---\nHello world'
    const edit = idInsertion(text, next, { from: 6, to: 11 })
    expect(applyEdit(text, edit)).toBe(next)
    expect(next.slice(edit.selection.from, edit.selection.to)).toBe('world')
  })

  it('adds the line inside an existing block', () => {
    const text = '---\ntitle: A\n---\nBody'
    const next = '---\nid: abc123\ntitle: A\n---\nBody'
    const edit = idInsertion(text, next, { from: 17, to: 21 })
    expect(applyEdit(text, edit)).toBe(next)
    expect(next.slice(edit.selection.from, edit.selection.to)).toBe('Body')
  })
})
