/**
 * Margin threads in the writing column: each commented passage gets a dotted mark-blue underline
 * and a numbered pin after it (underline, number and frame, never colour alone). The ranges follow
 * every edit, so the sidecar always saves where each passage is now. Clicking a pin opens its
 * thread in the Margin; the open thread's passage gets a tinted background as well.
 */

import { Facet, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'

export interface ThreadRange {
  id: string
  /** The number on the pin, from 1 */
  n: number
  from: number
  to: number
}

export interface ThreadConfig {
  /** A pin was clicked */
  onPin(id: string): void
  /** "Comment 2" (the pin's accessible name) */
  pinLabel(n: number): string
}

export const threadConfig = Facet.define<ThreadConfig, ThreadConfig | null>({ combine: v => v[0] ?? null })

export const setThreads = StateEffect.define<ThreadRange[]>()
export const setActiveThread = StateEffect.define<string | null>()

export const threadField = StateField.define<{ list: ThreadRange[]; active: string | null }>({
  create: () => ({ list: [], active: null }),
  update(value, tr) {
    let list = tr.docChanged
      ? value.list.map(t => {
          const from = tr.changes.mapPos(t.from, 1)
          const to = Math.max(from, tr.changes.mapPos(t.to, -1))
          return { ...t, from, to }
        })
      : value.list
    let active = value.active
    for (const e of tr.effects) {
      if (e.is(setThreads)) list = e.value
      if (e.is(setActiveThread)) active = e.value
    }
    return list === value.list && active === value.active ? value : { list, active }
  },
})

class PinWidget extends WidgetType {
  constructor(readonly id: string, readonly n: number, readonly active: boolean) {
    super()
  }
  eq(other: PinWidget) {
    return other.id === this.id && other.n === this.n && other.active === this.active
  }
  toDOM(view: EditorView): HTMLElement {
    const config = view.state.facet(threadConfig)
    const pin = document.createElement('button')
    pin.type = 'button'
    pin.className = this.active ? 'cm-writing-pin cm-writing-pin-active' : 'cm-writing-pin'
    pin.textContent = String(this.n)
    pin.setAttribute('aria-label', config?.pinLabel(this.n) ?? `Comment ${this.n}`)
    pin.addEventListener('mousedown', e => e.preventDefault())
    pin.addEventListener('click', e => { e.preventDefault(); config?.onPin(this.id) })
    return pin
  }
  ignoreEvent() {
    return true
  }
}

const threadDecorations = EditorView.decorations.compute([threadField], state => {
  const { list, active } = state.field(threadField)
  const ranges = []
  for (const t of [...list].sort((a, b) => a.from - b.from)) {
    if (t.to > t.from) {
      ranges.push(Decoration.mark({ class: t.id === active ? 'cm-writing-anchor cm-writing-anchor-active' : 'cm-writing-anchor' }).range(t.from, t.to))
    }
    ranges.push(Decoration.widget({ widget: new PinWidget(t.id, t.n, t.id === active), side: 2 }).range(t.to))
  }
  return Decoration.set(ranges, true) as DecorationSet
})

export function threads(config: ThreadConfig): Extension {
  return [threadConfig.of(config), threadField, threadDecorations]
}
