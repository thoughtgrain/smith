/**
 * Styling adapters. The canvas, the inspector and the write path ask the adapter for the
 * project's styling, so no part of Workbench assumes one way of writing CSS:
 *
 *   - `css` (plain CSS, the default): global stylesheets plus CSS modules; tokens are the
 *     project's custom properties; a change edits one declaration in the layer's own rule.
 *   - `tailwind` (v4): utility classes on the element; tokens come from `@theme`; a change edits
 *     the class list in place.
 *
 * A project is Tailwind only when it says so (an `@import "tailwindcss"` stylesheet, a v3 config
 * or the dependency). Everything else is plain CSS, including a project with no CSS yet.
 */

import type { ScanResult } from '../project/scan'

export type StylingKind = 'css' | 'tailwind'

export type StylingContext =
  | { kind: 'css'; sheets: string[] }
  | { kind: 'tailwind'; entry?: string }

export function stylingFromScan(scan: Pick<ScanResult, 'styling' | 'tailwindEntries' | 'stylesheets'>): StylingContext {
  if (scan.styling === 'tailwind-v4' || scan.styling === 'tailwind-v3') return { kind: 'tailwind', entry: scan.tailwindEntries[0] }
  return { kind: 'css', sheets: scan.stylesheets }
}
