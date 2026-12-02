/**
 * Upstream's code imports its icons from `lucide-react`. Smith's workspace package
 * `packages/lucide-glyphs` takes that name, so those imports draw the Lookout glyphs without
 * editing upstream's files (docs/writing/icons-plan.md). This checks the name resolves there, and
 * that every manifest depends on it rather than the real Lucide, so a merge that brings back an
 * npm version shows up here instead of as Lucide icons in the app.
 */
import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import { Check, type LucideIcon } from 'lucide-react'

const ROOT = join(import.meta.dir, '../../../../../..')
const manifest = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'))

describe('lucide-react draws the Lookout glyphs', () => {
  it('resolves to the glyph set', () => {
    const icon: LucideIcon = Check
    expect(renderToStaticMarkup(<Check />)).toContain('data-glyph="check"')
    expect(icon.displayName).toBe('Check')
  })

  it('is the workspace package, never the real Lucide', () => {
    expect(manifest('packages/lucide-glyphs/package.json').name).toBe('lucide-react')
    for (const path of ['package.json', 'apps/electron/package.json', 'apps/webui/package.json', 'apps/viewer/package.json', 'packages/ui/package.json']) {
      const pkg = manifest(path)
      for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        const version = pkg[section]?.['lucide-react']
        if (version !== undefined) expect(`${path} ${section}: ${version}`).toBe(`${path} ${section}: workspace:*`)
      }
    }
  })
})
