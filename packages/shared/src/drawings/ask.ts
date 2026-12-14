/**
 * The message the AI panel sends a chat about the open drawing: where it is, what's selected, the
 * request, and how to work in Draw. The chat changes the drawing only through Draw's session tools,
 * so every edit is an undo step in the open editor.
 */

import type { DrawAskRequest } from './types.ts'

export function buildDrawAskMessage(slug: string, name: string, req: DrawAskRequest, outline: string): string {
  const scope = req.selection.length
    ? `Selected layers: ${req.selection.join(', ')} (their outline is below). "This" and "these" mean them.`
    : `Nothing is selected; the page in view is ${req.pageId}.`
  return [
    `I'm designing in Draw, Smith's design canvas, in the drawing "${name}" (slug ${slug}).`,
    scope,
    '',
    `Request: ${req.text.trim()}`,
    '',
    'How to work:',
    '- Read with draw_get, change with draw_add, draw_update and draw_remove. Don\'t write files; the drawing is open and shows each change as you make it.',
    '- Build with auto layout (frames with "layout"), so things stay aligned and the HTML export is real flexbox. Phone screens are 390×844, desktop 1440×900. New screens go beside the existing ones on the page (to the right), never on top of them.',
    '- Make it accessible: text at least 4.5:1 against what\'s behind it (3:1 at 24 px or bold 19 px), touch targets at least 44 px, a "label" on screens and meaningful images, and "tag" on buttons, links and headings. Never carry meaning by color alone.',
    '- Give layers clear names. Use real-sounding content, not lorem ipsum.',
    '- Keep to one or a few tool calls per screen: a whole screen can be one draw_add with nested children.',
    '- When you\'re done, say in one or two sentences what you made or changed.',
    '',
    req.selection.length ? 'Outline of the selection:' : 'Outline of the page:',
    outline,
  ].join('\n')
}
