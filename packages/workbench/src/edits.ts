/**
 * Text edits are the only way the sidecar changes source. Every patch becomes a
 * list of byte-range replacements, so formatting, comments, and unrelated code
 * stay exactly as the author left them.
 */

export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

export class SidecarError extends Error {
  constructor(
    public readonly code:
      | "PARSE_FAILED"
      | "NODE_NOT_FOUND"
      | "UNRESOLVABLE_CLASSNAME"
      | "UNRESOLVABLE_STYLE"
      | "UNSUPPORTED_TARGET"
      | "OVERLAPPING_EDITS"
      | "INVALID_PARAMS"
      | "PATH_OUTSIDE_ROOT"
      | "IO_FAILED"
      | "UNSUPPORTED_FILE"
      | "FILE_CHANGED"
      | "UNSTYLABLE",
    message: string,
    public readonly data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "SidecarError";
  }
}

/** Applies edits in one pass. Rejects overlaps instead of silently corrupting text. */
export function applyEdits(source: string, edits: readonly TextEdit[]): string {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i]!;
    if (e.start < 0 || e.end > source.length || e.start > e.end) {
      throw new SidecarError("OVERLAPPING_EDITS", `Edit range ${e.start}-${e.end} is out of bounds`);
    }
    const next = sorted[i + 1];
    if (next && next.start < e.end) {
      throw new SidecarError("OVERLAPPING_EDITS", `Edits overlap at ${next.start}`, { a: e, b: next });
    }
  }
  let out = "";
  let cursor = 0;
  for (const e of sorted) {
    out += source.slice(cursor, e.start) + e.text;
    cursor = e.end;
  }
  return out + source.slice(cursor);
}
