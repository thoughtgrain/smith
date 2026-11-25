import { describe, expect, it } from 'bun:test'
import { ChangeSet } from '@codemirror/state'
import { mapProposal, overlapsProposal, pickProposal, type Proposal } from '../proposals'

const p = (from: number, to: number, id = 'a'): Proposal => ({ id, from, to, text: 'new', label: 'Shorten', model: 'm' })
const DOC = 100

describe('mapProposal', () => {
  it('follows edits before it', () => {
    const changes = ChangeSet.of({ from: 0, insert: 'abc' }, DOC)
    expect(mapProposal(p(10, 20), changes)).toMatchObject({ from: 13, to: 23 })
  })

  it('survives typing right before or right after it', () => {
    expect(mapProposal(p(10, 20), ChangeSet.of({ from: 10, insert: 'x' }, DOC))).toMatchObject({ from: 11, to: 21 })
    expect(mapProposal(p(10, 20), ChangeSet.of({ from: 20, insert: 'x' }, DOC))).toMatchObject({ from: 10, to: 20 })
  })

  it('is dropped when the text it replaces is edited', () => {
    expect(mapProposal(p(10, 20), ChangeSet.of({ from: 15, to: 16 }, DOC))).toBeNull()
    expect(mapProposal(p(10, 20), ChangeSet.of({ from: 5, to: 12, insert: 'q' }, DOC))).toBeNull()
  })

  it('keeps an insertion unless something replaces the spot it sits in', () => {
    expect(mapProposal(p(10, 10), ChangeSet.of({ from: 10, insert: 'x' }, DOC))).toMatchObject({ from: 11, to: 11 })
    expect(mapProposal(p(10, 10), ChangeSet.of({ from: 8, to: 12 }, DOC))).toBeNull()
  })
})

describe('pickProposal', () => {
  const list = [p(50, 60, 'b'), p(10, 20, 'a')]
  it('takes the one the cursor is in, else the next, else the last', () => {
    expect(pickProposal(list, 15)!.id).toBe('a')
    expect(pickProposal(list, 30)!.id).toBe('b')
    expect(pickProposal(list, 90)!.id).toBe('b')
    expect(pickProposal([], 0)).toBeNull()
  })
})

describe('overlapsProposal', () => {
  it('refuses a second proposal on the same text', () => {
    const list = [p(10, 20)]
    expect(overlapsProposal(list, 15, 25)).toBe(true)
    expect(overlapsProposal(list, 20, 30)).toBe(false)
    expect(overlapsProposal(list, 12, 12)).toBe(true)
    expect(overlapsProposal([p(15, 15)], 10, 20)).toBe(true)
  })
})
