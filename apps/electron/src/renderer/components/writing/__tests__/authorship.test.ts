import { describe, expect, it } from 'bun:test'
import { ChangeSet, EditorState } from '@codemirror/state'
import { authorshipField, mapSpans, normalizeSpans, setAuthorship, subtractRange } from '../authorship'

describe('spans', () => {
  it('merge when they touch and drop when empty', () => {
    expect(normalizeSpans([{ from: 5, to: 9 }, { from: 0, to: 5 }, { from: 12, to: 12 }])).toEqual([{ from: 0, to: 9 }])
  })

  it('split around a range taken out', () => {
    expect(subtractRange([{ from: 0, to: 10 }], 3, 5)).toEqual([{ from: 0, to: 3 }, { from: 5, to: 10 }])
    expect(subtractRange([{ from: 0, to: 10 }], 0, 10)).toEqual([])
  })
})

describe('mapSpans', () => {
  const DOC = 40
  it('follows edits before a span', () => {
    const c = ChangeSet.of({ from: 0, insert: 'abc' }, DOC)
    expect(mapSpans([{ from: 10, to: 20 }], c, [{ from: 0, to: 3 }], false)).toEqual([{ from: 13, to: 23 }])
  })

  it('splits a span around text I type inside it', () => {
    const c = ChangeSet.of({ from: 15, insert: 'mine' }, DOC)
    expect(mapSpans([{ from: 10, to: 20 }], c, [{ from: 15, to: 19 }], false)).toEqual([{ from: 10, to: 15 }, { from: 19, to: 24 }])
  })

  it('never claims text I type right next to a span', () => {
    const c = ChangeSet.of({ from: 20, insert: 'x' }, DOC)
    expect(mapSpans([{ from: 10, to: 20 }], c, [{ from: 20, to: 21 }], false)).toEqual([{ from: 10, to: 20 }])
  })

  it('adds what an accepted proposal inserts', () => {
    const c = ChangeSet.of({ from: 5, to: 9, insert: 'helper' }, DOC)
    expect(mapSpans([], c, [{ from: 5, to: 11 }], true)).toEqual([{ from: 5, to: 11 }])
  })
})

describe('authorshipField', () => {
  it('records accepted text and takes back what I retype', () => {
    let state = EditorState.create({ doc: 'Hello world', extensions: [authorshipField] })
    state = state.update({ changes: { from: 6, to: 11, insert: 'there friend' }, userEvent: 'input.proposal' }).state
    expect(state.field(authorshipField).spans).toEqual([{ from: 6, to: 18 }])
    state = state.update({ changes: { from: 12, to: 18, insert: 'pal' }, userEvent: 'input.type' }).state
    expect(state.field(authorshipField).spans).toEqual([{ from: 6, to: 12 }])
    state = state.update({ effects: setAuthorship.of([]) }).state
    expect(state.field(authorshipField).spans).toEqual([])
  })
})
