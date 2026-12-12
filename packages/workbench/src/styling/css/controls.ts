/**
 * The inspector's Design controls for a plain CSS project. Each one is one CSS property; its
 * options are the project's tokens of the right kind (`var(--space-4)` for padding), or a short
 * stock scale when the project has none. Reading a control reads the layer's own rule; changing
 * one gives the value for the instant preview (an inline style in the frame, dropped when the
 * write lands) and the `setDeclaration` op the write path turns into a CSS edit.
 *
 * Pure, so the renderer can use it and it's testable.
 */

import type { ControlId } from '../tailwind/controls'
import type { NodeCssState } from './project'
import type { CssToken, TokenKind } from './tokens'
import type { DeclarationOp } from './write'

export interface CssControlOption {
  /** The value it writes; empty means "not set" */
  value: string
  label: string
}

export interface CssControl {
  id: ControlId
  section: 'Layout' | 'Text' | 'Fill' | 'Corners'
  property: string
  options: CssControlOption[]
  /** Shown only when this is true for the layer's declarations */
  appliesTo?: (declarations: Readonly<Record<string, string>>) => boolean
}

const unset: CssControlOption = { value: '', label: '' }
const SPACE = ['0', '0.25rem', '0.5rem', '0.75rem', '1rem', '1.5rem', '2rem', '3rem', '4rem']
const SIZES = ['0.75rem', '0.875rem', '1rem', '1.125rem', '1.25rem', '1.5rem', '2rem', '2.5rem', '3rem']
const WEIGHTS = ['300', '400', '500', '600', '700', '800']
const RADII = ['0', '0.25rem', '0.5rem', '0.75rem', '1rem', '9999px']
const COLORS = ['currentColor', 'transparent', 'white', 'black']

const raw = (values: readonly string[]): CssControlOption[] => values.map(v => ({ value: v, label: v }))

/** Token options first (`var(--space-4)`, labelled `space-4`), then the stock scale when there are none */
function scale(tokens: readonly CssToken[], kind: TokenKind, stock: readonly string[]): CssControlOption[] {
  const own = tokens.filter(t => t.kind === kind).map(t => ({ value: `var(${t.name})`, label: t.name.slice(2) }))
  return [unset, ...(own.length ? own : raw(stock))]
}

const displayOf = (d: Readonly<Record<string, string>>) => (d.display ?? '').trim()
const isFlex = (d: Readonly<Record<string, string>>) => /^(inline-)?flex$/.test(displayOf(d))
const isFlexOrGrid = (d: Readonly<Record<string, string>>) => /^(inline-)?(flex|grid)$/.test(displayOf(d))

export function buildCssControls(tokens: readonly CssToken[] = []): CssControl[] {
  const colors = scale(tokens, 'color', COLORS)
  return [
    { id: 'display', section: 'Layout', property: 'display', options: [unset, ...raw(['block', 'flex', 'grid', 'inline', 'inline-block', 'inline-flex', 'none'])] },
    { id: 'direction', section: 'Layout', property: 'flex-direction', appliesTo: isFlex, options: [unset, ...raw(['row', 'column', 'row-reverse', 'column-reverse'])] },
    { id: 'gap', section: 'Layout', property: 'gap', appliesTo: isFlexOrGrid, options: scale(tokens, 'space', SPACE) },
    { id: 'padding', section: 'Layout', property: 'padding', options: scale(tokens, 'space', SPACE) },
    { id: 'paddingX', section: 'Layout', property: 'padding-inline', options: scale(tokens, 'space', SPACE) },
    { id: 'paddingY', section: 'Layout', property: 'padding-block', options: scale(tokens, 'space', SPACE) },
    { id: 'textSize', section: 'Text', property: 'font-size', options: scale(tokens, 'size', SIZES) },
    { id: 'weight', section: 'Text', property: 'font-weight', options: scale(tokens, 'weight', WEIGHTS) },
    { id: 'textColor', section: 'Text', property: 'color', options: colors },
    { id: 'fill', section: 'Fill', property: 'background-color', options: colors },
    { id: 'radius', section: 'Corners', property: 'border-radius', options: scale(tokens, 'radius', RADII) },
  ]
}

/** The control's value in the layer's own rule, or '' when it doesn't set it */
export function cssValue(control: CssControl, declarations: Readonly<Record<string, string>>): string {
  return declarations[control.property] ?? ''
}

export interface CssControlChange {
  /** For the instant preview */
  property: string
  value: string
  /** What the write path writes */
  op: DeclarationOp
}

/** Sets a control on a layer. Returns null when nothing would change or the layer can't be styled. */
export function changeCssControl(control: CssControl, id: string, state: NodeCssState | undefined, value: string): CssControlChange | null {
  if (!state?.target) return null
  if (cssValue(control, state.declarations) === value) return null
  return {
    property: control.property,
    value,
    op: { op: 'setDeclaration', id, property: control.property, value: value || null },
  }
}

/** The declarations a layer shows while previews are pending: its rule's, with the previews on top */
export function withPreviews(declarations: Readonly<Record<string, string>>, previews: Readonly<Record<string, string>> | undefined): Record<string, string> {
  const out = { ...declarations }
  for (const [p, v] of Object.entries(previews ?? {})) {
    if (v) out[p] = v
    else delete out[p]
  }
  return out
}
