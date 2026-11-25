/**
 * The @ menu in the writing column (the Today board's Popovers): type `@` to link a date's daily
 * note or another draft. What it inserts is a plain Markdown link with a relative path
 * (`[Monday, November 23, 2026](<2026-11-23.md>)`), so the file reads the same in any editor and
 * the link still works outside Newt.
 *
 * It's CodeMirror's autocomplete, so the keyboard and VoiceOver come with it: the text keeps
 * focus, ↑/↓ move through the list (announced through aria-activedescendant), Enter picks,
 * Escape closes. "Ask for help" joins the list with the Margin (view plan, step 6).
 */

import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { libraryLink } from './markdown-format'

export interface AtMenuDraft {
  path: string
  title: string
  modifiedAt: number
}

export interface AtMenuContext {
  /** Library path of the open file, for relative links */
  docPath: string
  /** Drafts to offer (daily notes are offered as dates instead) */
  drafts: AtMenuDraft[]
  /** Today, local (yyyy-mm-dd) */
  today: string
  locale?: string
  /** Translated words: section names, the three relative days, and a draft's detail line */
  labels: {
    dates: string
    drafts: string
    today: string
    yesterday: string
    tomorrow: string
    draftDetail(edited: string): string
  }
}

/** How many drafts the menu lists at once (the newest that match) */
export const AT_MENU_DRAFT_LIMIT = 8

function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const at = new Date(y!, (m ?? 1) - 1, (d ?? 1) + delta)
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}

function longDate(day: string, locale?: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1).toLocaleDateString(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

function insertLink(text: string) {
  return (view: EditorView, _completion: Completion, from: number, to: number) => {
    view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.complete' })
  }
}

/** The options for a query (what's typed after `@`), dates first, then the newest matching drafts */
export function atMenuOptions(ctx: AtMenuContext, query: string): Completion[] {
  const q = query.trim().toLowerCase()
  const matches = (...words: string[]) => !q || words.some(w => w.toLowerCase().includes(q))
  const dates = { name: ctx.labels.dates, rank: 0 }
  const drafts = { name: ctx.labels.drafts, rank: 1 }

  const options: Completion[] = []
  for (const [label, delta] of [[ctx.labels.today, 0], [ctx.labels.yesterday, -1], [ctx.labels.tomorrow, 1]] as const) {
    const day = shiftDay(ctx.today, delta)
    const full = longDate(day, ctx.locale)
    if (!matches(label, full, day)) continue
    options.push({ label, detail: full, section: dates, type: 'date', apply: insertLink(libraryLink(full, ctx.docPath, `daily/${day}.md`)) })
  }

  const edited = new Intl.DateTimeFormat(ctx.locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  ctx.drafts
    .filter(d => d.path !== ctx.docPath && matches(d.title, d.path))
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .slice(0, AT_MENU_DRAFT_LIMIT)
    .forEach(d => options.push({
      label: d.title,
      detail: ctx.labels.draftDetail(edited.format(new Date(d.modifiedAt))),
      section: drafts,
      type: 'draft',
      apply: insertLink(libraryLink(d.title, ctx.docPath, d.path)),
    }))
  return options
}

/**
 * The extension. `getContext` is read each time the menu opens, so the drafts and labels stay
 * current without rebuilding the editor.
 */
export function atMenu(getContext: () => AtMenuContext | null): Extension {
  const source = (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/(?:^|[\s([])@[^\s@]{0,40}$/u)
    if (!word) return null
    const ctx = getContext()
    if (!ctx) return null
    const at = word.text.indexOf('@')
    const from = word.from + at
    const query = word.text.slice(at + 1)
    return {
      from,
      options: atMenuOptions(ctx, query),
      // Our own matching (titles, dates); CodeMirror shouldn't filter the labels again
      filter: false,
    }
  }
  return autocompletion({
    override: [source],
    icons: false,
    activateOnTyping: true,
    closeOnBlur: true,
    tooltipClass: () => 'newt-at-menu popover-styled',
    optionClass: () => 'newt-at-option',
  })
}
