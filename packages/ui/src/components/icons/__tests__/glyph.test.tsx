import { describe, it, expect } from 'bun:test'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Glyph, glyphSvg, sizeFromClassName } from '../Glyph'
import { GLYPHS, GLYPHS_SMALL, GLYPH_NAMES, GLYPH_SMALL_MAX_PX, glyphStroke } from '../glyphs.generated'

const render = (el: React.ReactElement) => renderToStaticMarkup(el)

describe('glyph table', () => {
  it('has every name, closed markup and pixel strokes', () => {
    expect(GLYPH_NAMES.length).toBeGreaterThan(200)
    for (const name of GLYPH_NAMES) {
      const markup = GLYPHS[name]
      expect(markup.length).toBeGreaterThan(0)
      expect(markup).not.toContain('/>') // every element closed, as render() writes it
      expect(markup).not.toContain('#000') // fills follow currentColor
    }
    expect(GLYPHS.check).toContain('vector-effect="non-scaling-stroke"')
  })

  it("follows the library's stroke rule", () => {
    expect(glyphStroke(12)).toBe(1)
    expect(glyphStroke(16)).toBe(1)
    expect(glyphStroke(20)).toBe(1.25)
    expect(glyphStroke(24)).toBe(1.5)
  })
})

describe('sizeFromClassName', () => {
  it('reads Tailwind sizes, the last one winning', () => {
    expect(sizeFromClassName('size-4')).toBe(16)
    expect(sizeFromClassName('h-3.5 w-3.5 text-tertiary')).toBe(14)
    expect(sizeFromClassName('size-[18px]')).toBe(18)
    expect(sizeFromClassName('size-4 md:size-6')).toBe(24)
    expect(sizeFromClassName('text-sm shrink-0')).toBeNull()
    expect(sizeFromClassName('max-h-4')).toBeNull()
    expect(sizeFromClassName(undefined)).toBeNull()
  })
})

describe('<Glyph>', () => {
  it('is decorative by default', () => {
    const html = render(<Glyph name="check" />)
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('width="16"')
    expect(html).toContain('stroke-width="1"')
    expect(html).toContain('data-glyph="check"')
  })

  it('takes a label as its accessible name', () => {
    const html = render(<Glyph name="trash" label="Delete" />)
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="Delete"')
    expect(html).not.toContain('aria-hidden')
  })

  it('sizes from className and picks the stroke for that size', () => {
    expect(render(<Glyph name="plus" className="size-6" />)).toContain('stroke-width="1.5"')
    expect(render(<Glyph name="plus" className="size-5" />)).toContain('stroke-width="1.25"')
    expect(render(<Glyph name="plus" size={24} className="size-4" />)).toContain('height="24"')
  })

  it('keeps wide glyphs in proportion', () => {
    const html = render(<Glyph name="key-escape" size={24} />)
    expect(html).toContain('viewBox="0 0 32 24"')
    expect(html).toContain('width="32"')
  })

  it('renders nothing for an unknown name', () => {
    // @ts-expect-error: not a glyph name
    expect(render(<Glyph name="no-such-glyph" />)).toBe('')
  })
})

describe('small drawings', () => {
  const small = GLYPHS_SMALL.pattern!
  const marks = (markup: string) => (markup.match(/<(path|circle|rect)/g) ?? []).length

  it('has fewer marks than the full drawing', () => {
    expect(small).toBeDefined()
    expect(marks(small)).toBeLessThan(marks(GLYPHS.pattern))
  })

  it('switches at the small size and back above it', () => {
    expect(render(<Glyph name="pattern" size={13} />)).toContain(small)
    expect(render(<Glyph name="pattern" size={GLYPH_SMALL_MAX_PX} />)).toContain(small)
    expect(render(<Glyph name="pattern" size={20} />)).toContain(GLYPHS.pattern)
    expect(render(<Glyph name="pattern" className="size-3.5" />)).toContain(small)
    expect(glyphSvg('pattern', 12)).toContain(small)
    expect(glyphSvg('pattern', 24)).toContain(GLYPHS.pattern)
  })

  it('leaves glyphs without one alone', () => {
    expect(render(<Glyph name="check" size={12} />)).toContain(GLYPHS.check)
  })
})
