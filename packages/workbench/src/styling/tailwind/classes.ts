/**
 * Tailwind class editing that keeps diffs minimal.
 *
 * Re-sorting or reprinting a class string turns a one-token change into a
 * whole-line diff, which makes reviews miserable. Instead I edit tokens in
 * place: a new class replaces the first existing class it conflicts with,
 * other conflicting classes are removed, and anything new is appended.
 * Conflict detection is delegated to tailwind-merge, which already knows
 * that `p-6` beats `px-4` and that `md:p-2` doesn't conflict with `p-6`.
 * Pass a project-aware merge (see theme.ts) so custom names like `text-body`
 * resolve to the right scale.
 */
import { twMerge } from "tailwind-merge";
import type { TextEdit } from "../../edits";
import type { ClassMerge } from "./theme";

interface Token {
  value: string;
  /** Absolute offset of the token in the file. */
  start: number;
  end: number;
}

/** Splits class text into tokens with their absolute offsets. */
export function tokenize(text: string, baseOffset: number): Token[] {
  const tokens: Token[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    tokens.push({ value: m[0], start: baseOffset + m.index, end: baseOffset + m.index + m[0].length });
  }
  return tokens;
}

/** True when `incoming` would override `existing` (they set the same CSS property under the same variants). */
export function conflicts(existing: string, incoming: string, merge: ClassMerge = twMerge): boolean {
  if (existing === incoming) return false;
  return merge(`${existing} ${incoming}`) === incoming;
}

export interface ClassChange {
  add: readonly string[];
  remove?: readonly string[];
}

/**
 * Plans token-level edits for a class string that lives at `contentStart` in the
 * file. `text` is the string's content without quotes.
 */
export function planClassEdits(
  text: string,
  contentStart: number,
  change: ClassChange,
  merge: ClassMerge = twMerge,
): TextEdit[] {
  const tokens = tokenize(text, contentStart);
  const removeSet = new Set(change.remove ?? []);
  const replaced = new Map<number, string>(); // token index → new value
  const removed = new Set<number>();
  const appended: string[] = [];

  tokens.forEach((tok, i) => {
    if (removeSet.has(tok.value)) removed.add(i);
  });

  for (const incoming of change.add) {
    const alreadyPresent = tokens.some((tok, i) => tok.value === incoming && !removed.has(i));
    const pendingAppend = appended.includes(incoming) || [...replaced.values()].includes(incoming);
    if (alreadyPresent || pendingAppend) continue;

    const hits = tokens
      .map((tok, i) => ({ tok, i }))
      .filter(({ tok, i }) => !removed.has(i) && !replaced.has(i) && conflicts(tok.value, incoming, merge));

    if (hits.length === 0) {
      appended.push(incoming);
      continue;
    }
    replaced.set(hits[0]!.i, incoming);
    for (const extra of hits.slice(1)) removed.add(extra.i);
  }

  const edits: TextEdit[] = [];
  for (const [i, value] of replaced) {
    const tok = tokens[i]!;
    edits.push({ start: tok.start, end: tok.end, text: value });
  }
  edits.push(...removalEdits(tokens, removed, contentStart, text));

  if (appended.length) {
    const survivors = tokens.filter((_, i) => !removed.has(i));
    const anchor = survivors.at(-1);
    if (anchor) {
      // Inserted after the last surviving token, which may already hold a replacement.
      edits.push({ start: anchor.end, end: anchor.end, text: ` ${appended.join(" ")}` });
    } else {
      // Every token removed (or the string was empty): write at the start of the content.
      edits.push({ start: contentStart, end: contentStart, text: appended.join(" ") });
    }
  }
  return edits;
}

/**
 * Removes each run of consecutive removed tokens plus one whitespace gap, so
 * `"a b c"` minus `b` becomes `"a c"`, never `"a  c"` or `" c"`. Working in runs
 * means two removed neighbours never produce overlapping ranges.
 */
function removalEdits(tokens: Token[], removed: Set<number>, contentStart: number, text: string): TextEdit[] {
  const edits: TextEdit[] = [];
  const sorted = [...removed].sort((a, b) => a - b);
  let k = 0;
  while (k < sorted.length) {
    const first = sorted[k]!;
    let last = first;
    while (sorted[k + 1] === last + 1) {
      last++;
      k++;
    }
    k++;
    const before = tokens[first - 1];
    const after = tokens[last + 1];
    if (before) {
      // Take the gap in front of the run: "a [b c]" → "a".
      edits.push({ start: before.end, end: tokens[last]!.end, text: "" });
    } else if (after) {
      // Run starts the string: take the gap behind it.
      edits.push({ start: tokens[first]!.start, end: after.start, text: "" });
    } else {
      // Everything removed: clear the content, stray whitespace included.
      edits.push({ start: contentStart, end: contentStart + text.length, text: "" });
    }
  }
  return edits;
}
