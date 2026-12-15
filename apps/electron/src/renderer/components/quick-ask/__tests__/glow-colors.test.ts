import { describe, expect, it } from 'bun:test'
import { quickAskGlowColors, FALLBACK_GLOW_COLORS } from '../glow-colors'

describe('quickAskGlowColors', () => {
  it('three vivid colors around the accent\'s hue', () => {
    const colors = quickAskGlowColors('#6f49ca')
    expect(colors).toHaveLength(3)
    for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/)
    expect(new Set(colors).size).toBe(3)
  })

  it('Ultrathink\'s palette for a greyscale accent or one it can\'t read', () => {
    expect(quickAskGlowColors('#808080')).toEqual(FALLBACK_GLOW_COLORS)
    expect(quickAskGlowColors('oklch(0.5 0.2 290)')).toEqual(FALLBACK_GLOW_COLORS)
    expect(quickAskGlowColors('')).toEqual(FALLBACK_GLOW_COLORS)
  })

  it('reads the CSS value with its whitespace', () => {
    expect(quickAskGlowColors(' #6f49ca ')).toEqual(quickAskGlowColors('#6f49ca'))
  })
})
