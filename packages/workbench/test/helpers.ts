import { readFileSync } from "node:fs";
import path from "node:path";
import { diffLines } from "diff";
import { parseJsx } from "../src/adapters/react-jsx/parse";
import { patchJsx, type PatchOp } from "../src/adapters/react-jsx/patch";
import type { IRNode } from "../src/ir/types";

export const FIXTURES = path.join(import.meta.dir, "fixtures");

export function fixture(name: string): string {
  return readFileSync(path.join(FIXTURES, name), "utf8");
}

/** Lines removed + lines added. A one-token class change should score 2 (one line out, one in). */
export function changedLines(before: string, after: string): { removed: number; added: number } {
  let removed = 0;
  let added = 0;
  for (const part of diffLines(before, after)) {
    if (part.removed) removed += part.count ?? 0;
    if (part.added) added += part.count ?? 0;
  }
  return { removed, added };
}

/** Flattens a tree into id → node-without-children-or-positions, for "nothing else moved" checks. */
export function flatten(roots: IRNode[]): Map<string, Omit<IRNode, "children" | "sourceRef">> {
  const out = new Map<string, Omit<IRNode, "children" | "sourceRef">>();
  const walk = (n: IRNode) => {
    const { children, sourceRef: _ref, ...rest } = n;
    out.set(n.id, rest);
    children.forEach(walk);
  };
  roots.forEach(walk);
  return out;
}

/**
 * Applies ops and checks the invariant the whole canvas depends on: after a
 * patch, the tree has the same shape and every node outside `touched` is identical.
 */
export function patchAndCheck(file: string, ops: PatchOp[], touched: string[] = ops.flatMap((o) => ("id" in o ? [o.id] : []))) {
  const before = fixture(file);
  const result = patchJsx(before, file, ops);
  const a = flatten(parseJsx(before, file).roots);
  const b = flatten(parseJsx(result.source, file).roots);
  const sameShape = [...a.keys()].join() === [...b.keys()].join();
  const collateral = [...a.keys()].filter(
    (id) => !touched.includes(id) && JSON.stringify(a.get(id)) !== JSON.stringify(b.get(id)),
  );
  return {
    before,
    after: result.source,
    steps: result.steps,
    node: (id: string) => b.get(id)!,
    sameShape,
    collateral,
    lines: changedLines(before, result.source),
  };
}
