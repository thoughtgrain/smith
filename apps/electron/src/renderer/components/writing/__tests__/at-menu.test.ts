import { describe, expect, it } from 'bun:test'
import { AT_MENU_DRAFT_LIMIT, atMenuOptions, paragraphAt, type AtMenuContext } from '../at-menu'

const ctx = (drafts: AtMenuContext['drafts'] = []): AtMenuContext => ({
  docPath: 'daily/2026-11-25.md',
  drafts,
  today: '2026-11-25',
  locale: 'en-US',
  labels: { dates: 'Dates', drafts: 'Drafts', today: 'Today', yesterday: 'Yesterday', tomorrow: 'Tomorrow', draftDetail: e => `Draft · edited ${e}` },
})

describe('atMenuOptions', () => {
  it('offers the three days first, then drafts, newest first', () => {
    const opts = atMenuOptions(ctx([
      { path: 'Old.md', title: 'Old', modifiedAt: 1 },
      { path: 'Essays/A lighter Today.md', title: 'A lighter Today', modifiedAt: 2 },
    ]), '')
    expect(opts.map(o => o.label)).toEqual(['Today', 'Yesterday', 'Tomorrow', 'A lighter Today', 'Old'])
    expect(opts[1]!.detail).toBe('Tuesday, November 24, 2026')
    expect(opts[3]!.section).toEqual({ name: 'Drafts', rank: 1 })
  })

  it('filters by what follows the @, on labels, dates and titles', () => {
    const opts = atMenuOptions(ctx([{ path: 'Glass.md', title: 'On glass', modifiedAt: 1 }]), 'gla')
    expect(opts.map(o => o.label)).toEqual(['On glass'])
    expect(atMenuOptions(ctx(), 'yest').map(o => o.label)).toEqual(['Yesterday'])
    expect(atMenuOptions(ctx(), 'monday').map(o => o.label)).toEqual([])
    expect(atMenuOptions(ctx(), 'tuesday').map(o => o.label)).toEqual(['Yesterday'])
  })

  it('never offers the open file, and lists at most the newest few drafts', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ path: `D${i}.md`, title: `D${i}`, modifiedAt: i }))
    const opts = atMenuOptions(ctx([...many, { path: 'daily/2026-11-25.md', title: 'Self', modifiedAt: 99 }]), 'd')
    expect(opts.filter(o => o.type === 'draft')).toHaveLength(AT_MENU_DRAFT_LIMIT)
    expect(opts.some(o => o.label === 'Self')).toBe(false)
  })
})

describe('Ask for help', () => {
  const help = { section: 'Writing helper', label: 'Ask for help', detail: 'A Margin thread on this paragraph', ask: () => {} }

  it('comes first, and only when the Margin offers it', () => {
    expect(atMenuOptions(ctx(), '').some(o => o.type === 'help')).toBe(false)
    const options = atMenuOptions({ ...ctx(), help }, '')
    expect(options[0]!.label).toBe('Ask for help')
    expect(atMenuOptions({ ...ctx(), help }, 'he')[0]!.type).toBe('help')
    expect(atMenuOptions({ ...ctx(), help }, 'yest').some(o => o.type === 'help')).toBe(false)
  })
})

describe('paragraphAt', () => {
  const doc = '---\nid: a\n---\n# Title\n\nFirst line\nsecond line\n\n\nLast.'
  const body = doc.indexOf('# Title')

  it('takes the run of lines around the cursor', () => {
    const at = doc.indexOf('second')
    const r = paragraphAt(doc, at, body)!
    expect(doc.slice(r.from, r.to)).toBe('First line\nsecond line')
  })

  it('takes the paragraph above from a blank line', () => {
    const blank = doc.indexOf('\n\n\nLast') + 2
    const r = paragraphAt(doc, blank, body)!
    expect(doc.slice(r.from, r.to)).toBe('First line\nsecond line')
  })

  it('never reaches into the front matter, and gives null with nothing to comment on', () => {
    const r = paragraphAt(doc, body, body)!
    expect(doc.slice(r.from, r.to)).toBe('# Title')
    expect(paragraphAt('\n\n', 1)).toBeNull()
    expect(paragraphAt(doc, 2, body)).toBeNull()
  })
})
