import { describe, expect, it } from 'bun:test'
import { CHECKED_BACKGROUNDS, THEMES, contrast, detectTheme, type ThemeName } from './theme.ts'

describe('palettes', () => {
  for (const name of ['dark', 'light'] as ThemeName[]) {
    const theme = THEMES[name]
    const textKeys = ['text', 'muted', 'accent', 'success', 'warning', 'danger', 'info', 'code', 'diffAdd', 'diffRemove'] as const
    for (const bg of CHECKED_BACKGROUNDS[name]) {
      it(`${name}: every text colour reaches 4.5:1 on ${bg}`, () => {
        for (const key of textKeys) {
          const ratio = contrast(theme[key], bg)
          if (ratio < 4.5) throw new Error(`${name}.${key} ${theme[key]} on ${bg} is ${ratio.toFixed(2)}:1`)
        }
      })
    }
  }
})

describe('detectTheme', () => {
  it('prefers an explicit choice, then the environment', () => {
    expect(detectTheme('light', { COLORFGBG: '15;0' })).toBe('light')
    expect(detectTheme(undefined, { CRAFT_TUI_THEME: 'dark', COLORFGBG: '0;15' })).toBe('dark')
  })
  it('reads COLORFGBG', () => {
    expect(detectTheme(undefined, { COLORFGBG: '0;15' })).toBe('light')
    expect(detectTheme(undefined, { COLORFGBG: '15;0' })).toBe('dark')
    expect(detectTheme(undefined, { COLORFGBG: '0;default;7' })).toBe('light')
  })
})
