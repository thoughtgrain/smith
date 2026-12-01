/**
 * Maps line numbers from an old version of a file to a new one.
 *
 * This is what lets an anchor follow its layer when code above it grows or
 * shrinks. Lines that survived unchanged map exactly. Lines inside a rewritten
 * hunk map to the start of the replacement, flagged as approximate, because the
 * layer may or may not still be there.
 */
import { diffLines } from "diff";

export interface MappedLine {
  line: number;
  /** True when the old line was itself unchanged; false when it sat in a removed or rewritten hunk. */
  exact: boolean;
}

export type LineMap = (oldLine: number) => MappedLine | undefined;

export function buildLineMap(oldSource: string, newSource: string): LineMap {
  const map = new Map<number, MappedLine>();
  let oldLine = 1;
  let newLine = 1;
  const parts = diffLines(oldSource, newSource);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const count = part.count ?? 0;
    if (!part.added && !part.removed) {
      for (let k = 0; k < count; k++) map.set(oldLine + k, { line: newLine + k, exact: true });
      oldLine += count;
      newLine += count;
    } else if (part.removed) {
      // Removed lines point at wherever the replacement (if any) starts.
      for (let k = 0; k < count; k++) map.set(oldLine + k, { line: newLine, exact: false });
      oldLine += count;
    } else {
      newLine += count;
    }
  }
  return (l) => map.get(l);
}
