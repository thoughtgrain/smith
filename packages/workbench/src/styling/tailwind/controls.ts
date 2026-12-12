/**
 * The inspector's Design controls for a Tailwind project. Each one reads the class it owns from a
 * layer and writes a new one, and says which class that is, so the inspector can show it next to
 * the control. Plain CSS projects use styling/css/controls.ts instead.
 *
 * Only unprefixed classes count as a control's value: `md:p-8` belongs to a breakpoint, and the
 * inspector edits the base size until the Sizes view arrives. Changing a control produces both the
 * class list for an instant preview and the `setClasses` op the code bridge writes.
 *
 * Pure, so the renderer can use it and it's testable.
 */

import { extendTailwindMerge, twMerge } from 'tailwind-merge'
import type { PatchOp } from '../../adapters/react-jsx/patch'
import type { TailwindTheme } from './theme'

export type Merge = (classes: string) => string

/**
 * tailwind-merge taught the project's custom names (so `text-body` is a size, not a colour). The
 * same rule the code bridge's patch uses, so the preview drops exactly what the write drops.
 */
export function createMerge(theme: TailwindTheme = {}): Merge {
  if (Object.keys(theme).length === 0) return twMerge
  return extendTailwindMerge({ extend: { theme: theme as never } })
}

/** Shared by both adapters' controls, so labels and the edit queue's groups don't depend on styling */
export type ControlId =
  | 'display' | 'direction' | 'gap' | 'padding' | 'paddingX' | 'paddingY'
  | 'textSize' | 'weight' | 'textColor' | 'fill' | 'radius'

export interface ControlOption {
  /** The class it writes; empty means "none set" */
  value: string
  label: string
}

export interface Control {
  id: ControlId
  label: string
  section: 'Layout' | 'Text' | 'Fill' | 'Corners'
  options: ControlOption[]
  /** Does this class belong to the control? */
  owns: (cls: string) => boolean
  /** Shown only when this is true for the layer */
  appliesTo?: (classes: readonly string[]) => boolean
}

const SPACING = ['0', '0.5', '1', '1.5', '2', '2.5', '3', '4', '5', '6', '8', '10', '12', '16', '20', '24']
const TEXT_SIZES = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl']
const WEIGHTS = ['thin', 'light', 'normal', 'medium', 'semibold', 'bold', 'extrabold', 'black']
const RADII = ['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full']
/** A few of Tailwind's own colours, for projects without a theme */
const STOCK_COLORS = ['white', 'black', 'neutral-50', 'neutral-100', 'neutral-500', 'neutral-900', 'red-600', 'blue-600', 'green-700']

const unset: ControlOption = { value: '', label: 'Not set' }
const spacingOptions = (prefix: string) => [unset, ...SPACING.map(s => ({ value: `${prefix}-${s}`, label: s }))]
const matches = (prefix: string, values: readonly string[]) => {
  const set = new Set(values.map(v => `${prefix}-${v}`))
  return (cls: string) => set.has(cls)
}

/** Builds the controls for a project, adding its theme's custom names to each scale */
export function buildControls(theme: TailwindTheme = {}): Control[] {
  const textSizes = [...(theme.text ?? []), ...TEXT_SIZES]
  const colors = [...(theme.color ?? []), ...STOCK_COLORS]
  const radii = [...(theme.radius ?? []), ...RADII]
  const isFlex = (classes: readonly string[]) => classes.includes('flex') || classes.includes('inline-flex')
  const isFlexOrGrid = (classes: readonly string[]) => isFlex(classes) || classes.includes('grid') || classes.includes('inline-grid')
  return [
    {
      id: 'direction', label: 'Direction', section: 'Layout', appliesTo: isFlex,
      options: [{ value: '', label: 'Row' }, { value: 'flex-col', label: 'Column' }, { value: 'flex-row-reverse', label: 'Row, reversed' }, { value: 'flex-col-reverse', label: 'Column, reversed' }],
      owns: cls => ['flex-row', 'flex-col', 'flex-row-reverse', 'flex-col-reverse'].includes(cls),
    },
    { id: 'gap', label: 'Gap', section: 'Layout', appliesTo: isFlexOrGrid, options: spacingOptions('gap'), owns: matches('gap', SPACING) },
    { id: 'padding', label: 'Padding', section: 'Layout', options: spacingOptions('p'), owns: matches('p', SPACING) },
    { id: 'paddingX', label: 'Padding, sides', section: 'Layout', options: spacingOptions('px'), owns: matches('px', SPACING) },
    { id: 'paddingY', label: 'Padding, top and bottom', section: 'Layout', options: spacingOptions('py'), owns: matches('py', SPACING) },
    { id: 'textSize', label: 'Size', section: 'Text', options: [unset, ...textSizes.map(s => ({ value: `text-${s}`, label: s }))], owns: matches('text', textSizes) },
    { id: 'weight', label: 'Weight', section: 'Text', options: [unset, ...WEIGHTS.map(w => ({ value: `font-${w}`, label: w }))], owns: matches('font', WEIGHTS) },
    { id: 'textColor', label: 'Colour', section: 'Text', options: [unset, ...colors.map(c => ({ value: `text-${c}`, label: c }))], owns: matches('text', colors) },
    { id: 'fill', label: 'Fill', section: 'Fill', options: [unset, ...colors.map(c => ({ value: `bg-${c}`, label: c }))], owns: matches('bg', colors) },
    {
      id: 'radius', label: 'Radius', section: 'Corners',
      options: [unset, { value: 'rounded', label: 'default' }, ...radii.map(r => ({ value: `rounded-${r}`, label: r }))],
      owns: cls => cls === 'rounded' || matches('rounded', radii)(cls),
    },
  ]
}

/** The control's current class on a layer, or '' when none is set */
export function currentValue(control: Control, classes: readonly string[]): string {
  return classes.find(c => control.owns(c)) ?? ''
}

export interface ControlChange {
  /** The layer's whole class list after the change, for the instant preview */
  classes: string[]
  /** What the code bridge writes */
  op: PatchOp
}

/**
 * Sets a control on a layer. Returns null when nothing would change. A new class also drops any
 * unprefixed class it overrides, the way the write does: `py-6` replaces `pt-20` and `pb-16`.
 */
export function changeControl(control: Control, id: string, classes: readonly string[], value: string, merge: Merge = twMerge): ControlChange | null {
  const current = currentValue(control, classes)
  if (current === value) return null
  let removed = classes.filter(c => control.owns(c))
  if (value) {
    const kept = new Set(merge([...classes, value].join(' ')).split(/\s+/))
    removed = [...new Set([...removed, ...classes.filter(c => !kept.has(c) && !c.includes(':'))])]
  }
  const next = classes.filter(c => !removed.includes(c))
  if (value) next.push(value)
  return {
    classes: next,
    op: { op: 'setClasses', id, add: value ? [value] : [], remove: removed },
  }
}
