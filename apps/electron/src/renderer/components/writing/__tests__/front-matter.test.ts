import { describe, expect, it } from 'bun:test'
import { EditorSelection, EditorState } from '@codemirror/state'
import { findFrontMatter, frontMatterChip, isOpen } from '../front-matter'

const DOC = '---\nid: 15a1f4ef\ntags: essay, draft\n---\n# A lighter Today\n\nText.'

describe('findFrontMatter', () => {
  it('finds the block, its fields and where they end', () => {
    const block = findFrontMatter(DOC)!
    expect(block.from).toBe(0)
    expect(DOC.slice(0, block.to)).toBe('---\nid: 15a1f4ef\ntags: essay, draft\n---')
    expect(DOC.slice(0, block.lastField).endsWith('tags: essay, draft')).toBe(true)
    expect(block.keys).toEqual(['id', 'tags'])
  })

  it('handles Windows line breaks and a file that is only front matter', () => {
    const crlf = '---\r\nid: a\r\n---\r\nText'
    expect(findFrontMatter(crlf)!.keys).toEqual(['id'])
    expect(crlf.slice(0, findFrontMatter(crlf)!.to)).toBe('---\r\nid: a\r\n---')
    expect(findFrontMatter('---\nid: a\n---')!.keys).toEqual(['id'])
  })

  it('ignores a rule that is not at the very top, and nested values', () => {
    expect(findFrontMatter('# Title\n---\nid: a\n---')).toBeNull()
    expect(findFrontMatter('---\nlist:\n  - one\n---\n')!.keys).toEqual(['list'])
  })
})

describe('the chip', () => {
  const state = (head: number) => EditorState.create({ doc: DOC, selection: { anchor: head }, extensions: [frontMatterChip()] })
  const block = findFrontMatter(DOC)!

  it('is open only with the cursor inside the block', () => {
    expect(isOpen(state(block.lastField), block)).toBe(true)
    expect(isOpen(state(block.to), block)).toBe(true)
    expect(isOpen(state(block.to + 1), block)).toBe(false)
  })

  it('moves a cursor set at the very start to the line under the block', () => {
    const next = state(block.to + 5).update({ selection: EditorSelection.cursor(0) }).state
    expect(next.selection.main.head).toBe(block.to + 1)
  })

  it('leaves a selection that starts at 0 alone (select all)', () => {
    const next = state(block.to + 5).update({ selection: EditorSelection.range(0, DOC.length) }).state
    expect(next.selection.main.from).toBe(0)
  })

  it('does nothing without front matter', () => {
    const plain = EditorState.create({ doc: '# Title', selection: { anchor: 3 }, extensions: [frontMatterChip()] })
    expect(plain.update({ selection: EditorSelection.cursor(0) }).state.selection.main.head).toBe(0)
  })
})
