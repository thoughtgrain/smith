import type { Pattern } from '@craft-agent/workbench/canvas'

/** The order patterns are listed in the component map (the kit's build order) */
export const PATTERN_ORDER: readonly Pattern[] = [
  'dialog', 'disclosure', 'tabs', 'menu', 'popover', 'tooltip', 'listbox', 'combobox', 'switch', 'slider', 'radio-group',
]

/** Canvas widths, by breakpoint */
export const BREAKPOINTS = [
  { id: 'phone', width: 390 },
  { id: 'tablet', width: 834 },
  { id: 'desktop', width: 1280 },
] as const

export type BreakpointId = (typeof BREAKPOINTS)[number]['id']

/** Pages open at desktop width; a component on its own opens at phone width, closer to its real size */
export function defaultBreakpoint(file: string | null): BreakpointId {
  return file && /(^|\/)(pages|app|routes|views|screens)\//.test(file) ? 'desktop' : 'phone'
}

const FRAMEWORKS: Record<string, string> = { react: 'React', vue: 'Vue', svelte: 'Svelte', html: 'HTML' }

/** A framework id as people write it */
export function frameworkName(id: string): string {
  return FRAMEWORKS[id] ?? id
}
