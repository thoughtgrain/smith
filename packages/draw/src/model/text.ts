/**
 * How a text layer's look changes the characters and where its lines sit.
 *
 * Case is a display setting, like Figma's: the layer keeps what was typed, and
 * every renderer shows it through `casedText`, so the canvas, the SVG export
 * and text measuring agree. The HTML export uses CSS `text-transform` instead,
 * so a copy-paste from the page still gets the typed text.
 */

import type { TextCase, TextNode } from './types.ts';

/** The characters a renderer draws for this case (small caps is a font feature, not a change) */
export function casedText(text: string, textCase: TextCase | undefined): string {
  switch (textCase) {
    case 'upper': return text.toUpperCase();
    case 'lower': return text.toLowerCase();
    // Like CSS `capitalize`: the first letter of each word goes up, the rest stay as typed
    case 'title': return text.replace(/(^|[\s\-/([{"“‘])(\p{L})/gu, (_, lead: string, letter: string) => lead + letter.toUpperCase());
    default: return text;
  }
}

/** How far down the first line starts, for a fixed box taller (or shorter) than its lines */
export function textOffsetY(node: Pick<TextNode, 'sizing' | 'verticalAlign' | 'height'>, linesHeight: number): number {
  if (node.sizing !== 'fixed' || !node.verticalAlign || node.verticalAlign === 'top') return 0;
  const room = node.height - linesHeight;
  return node.verticalAlign === 'middle' ? room / 2 : room;
}

/** SVG and CSS values for the decoration and small caps */
export function textDecorationValue(node: Pick<TextNode, 'decoration'>): string | undefined {
  return node.decoration === 'underline' ? 'underline' : node.decoration === 'strike' ? 'line-through' : undefined;
}
