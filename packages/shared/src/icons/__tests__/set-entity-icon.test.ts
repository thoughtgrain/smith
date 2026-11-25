import { describe, expect, it } from 'bun:test'
import { assertPickableIcon, setFrontMatterField } from '../set-entity-icon.ts'

describe('setFrontMatterField', () => {
  const skill = '---\nname: Review\ndescription: "Checks a PR"\nicon: 🔍\n---\n\n# Review\n'

  it('replaces only the icon line', () => {
    expect(setFrontMatterField(skill, 'icon', 'glyph:search'))
      .toBe('---\nname: Review\ndescription: "Checks a PR"\nicon: "glyph:search"\n---\n\n# Review\n')
  })

  it('removes the line when cleared, leaving the rest byte for byte', () => {
    expect(setFrontMatterField(skill, 'icon', null)).toBe('---\nname: Review\ndescription: "Checks a PR"\n---\n\n# Review\n')
  })

  it('adds the line at the end of the block when missing', () => {
    expect(setFrontMatterField('---\nname: A\n---\nbody', 'icon', 'glyph:spark')).toBe('---\nname: A\nicon: "glyph:spark"\n---\nbody')
  })

  it('takes an indented block value with its key', () => {
    expect(setFrontMatterField('---\nicon:\n  - x\nname: A\n---\n', 'icon', 'glyph:tag')).toBe('---\nicon: "glyph:tag"\nname: A\n---\n')
  })

  it('keeps CRLF line endings', () => {
    expect(setFrontMatterField('---\r\nname: A\r\n---\r\nbody', 'icon', 'glyph:tag')).toBe('---\r\nname: A\r\nicon: "glyph:tag"\r\n---\r\nbody')
  })

  it('does not match a key that only starts with the name', () => {
    expect(setFrontMatterField('---\niconSize: 2\n---\n', 'icon', null)).toBe('---\niconSize: 2\n---\n')
  })

  it('adds a block to a file without one', () => {
    expect(setFrontMatterField('# Hi\n', 'icon', 'glyph:tag')).toBe('---\nicon: "glyph:tag"\n---\n# Hi\n')
  })
})

describe('assertPickableIcon', () => {
  it('takes glyph names and null only', () => {
    expect(() => assertPickableIcon('glyph:check-circle')).not.toThrow()
    expect(() => assertPickableIcon(null)).not.toThrow()
    expect(() => assertPickableIcon('🔍')).toThrow()
    expect(() => assertPickableIcon('glyph:../x')).toThrow()
    expect(() => assertPickableIcon('https://x/y.svg')).toThrow()
  })
})
