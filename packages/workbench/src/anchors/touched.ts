/**
 * Which layers did an edit touch? Used to anchor a thread to the layers its
 * change modified, both live (when a turn edits through apply_patch instead of
 * canvas_patch) and when rebuilding history from jj after the database is lost.
 */
import { diffLines } from "diff";
import { parseJsx } from "../adapters/react-jsx/parse";
import { fingerprintOf, walk, type Fingerprint } from "./fingerprint";

/** Layers (elements and components) whose opening line changed between two copies of a file. */
export function layersTouched(before: string, after: string, file: string): Fingerprint[] {
  const changedLines = new Set<number>();
  let line = 1;
  for (const part of diffLines(before, after)) {
    const n = part.count ?? 0;
    if (part.added) for (let k = 0; k < n; k++) changedLines.add(line + k);
    if (!part.removed) line += n;
  }
  return walk(parseJsx(after, file))
    .filter((w) => (w.node.kind === "element" || w.node.kind === "component") && changedLines.has(w.node.sourceRef.line))
    .map((w) => fingerprintOf(w, file));
}
