import { describe, expect, it } from 'bun:test'
import { accentFromPixels } from '../picture-accent.ts'
import { deriveThemeRoles } from '../../config/theme-roles.ts'
import { resolveThemeRoleInput } from '../../config/theme.ts'

/** n pixels of one colour */
function fill(n: number, [r, g, b]: [number, number, number]): number[] {
  return Array.from({ length: n }, () => [r, g, b, 255]).flat()
}

describe('accentFromPixels', () => {
  it('takes the hue the picture has most of', () => {
    const forest = [...fill(700, [46, 110, 60]), ...fill(300, [200, 205, 210])]
    const a = accentFromPixels(forest)!
    expect(a.hue).toBeGreaterThan(120)
    expect(a.hue).toBeLessThan(160)
    const sea = [...fill(600, [30, 90, 160]), ...fill(200, [46, 110, 60])]
    const s = accentFromPixels(sea)!
    expect(s.hue).toBeGreaterThan(230)
    expect(s.hue).toBeLessThan(270)
  })

  it('returns null for a picture without colour', () => {
    expect(accentFromPixels(fill(1000, [128, 128, 128]))).toBeNull()
    expect(accentFromPixels([...fill(990, [240, 240, 240]), ...fill(10, [200, 40, 40])])).toBeNull()
    expect(accentFromPixels([])).toBeNull()
  })

  it('skips reds, so buttons never look like errors', () => {
    const sunset = [...fill(700, [190, 50, 40]), ...fill(300, [220, 160, 60])]
    const a = accentFromPixels(sunset)!
    expect(a.hue).toBeGreaterThanOrEqual(40)
    expect(accentFromPixels(fill(1000, [190, 50, 40]))).toBeNull()
  })

  it('every accent it can make passes contrast once solved', () => {
    for (let hue = 40; hue < 350; hue += 10) {
      for (const c of [0.09, 0.12, 0.15]) {
        for (const mode of ['light', 'dark'] as const) {
          const accent = mode === 'light' ? `oklch(0.52 ${c} ${hue})` : `oklch(0.72 ${c} ${hue})`
          const { report } = deriveThemeRoles(resolveThemeRoleInput({ accent, dark: { accent } }, mode === 'dark'), mode)
          expect([hue, c, mode, report.onAccent >= 4.5, report.accentText >= 4.5, report.focus >= 3]).toEqual([hue, c, mode, true, true, true])
        }
      }
    }
  })
})
