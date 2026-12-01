/**
 * Layer fingerprints.
 *
 * A chat thread anchors to a layer, but path ids like `r0.1.2` shift the moment
 * someone inserts a sibling, and edits made outside Workbench (an editor, a
 * `git pull`) give no notice at all. So an anchor stores *what the layer looked
 * like* — tag, where it sits, its classes, text, and props — and is re-matched
 * against a fresh parse whenever the file changes.
 */
import type { ParsedFile } from "../adapters/react-jsx/parse";
import type { IRNode, NodeKind, PropValue } from "../ir/types";
import { SidecarError } from "../edits";

export interface Fingerprint {
  v: 1;
  file: string;
  kind: NodeKind;
  /** Element or component name; "" for text and expression nodes. */
  tag: string;
  /** Tags from the root down to the parent, e.g. ["article", "div"]. */
  ancestry: string[];
  /** Sorted, de-duplicated static classes. */
  classes: string[];
  /** Normalized text the layer shows directly (its own text children, or itself for a text node). */
  text: string;
  /** Static props as strings; runtime values are kept as their source. */
  props: Record<string, string>;
  /** Position among parent's children that share this tag. Breaks ties between identical siblings. */
  siblingIndex: number;
  /** 1-based line where the layer started when this fingerprint was taken. */
  line: number;
  /** Path id at capture time. A hint only; never trusted on its own. */
  nodeId: string;
}

interface Walked {
  node: IRNode;
  ancestry: string[];
  siblingIndex: number;
}

/** Every node in the file with the context a fingerprint needs, in document order. */
export function walk(parsed: Pick<ParsedFile, "roots">): Walked[] {
  const out: Walked[] = [];
  const visit = (nodes: IRNode[], ancestry: string[]) => {
    const seen = new Map<string, number>();
    for (const node of nodes) {
      const key = `${node.kind}:${node.tag ?? ""}`;
      const siblingIndex = seen.get(key) ?? 0;
      seen.set(key, siblingIndex + 1);
      out.push({ node, ancestry, siblingIndex });
      // Expressions and fragments are transparent: their children render in the parent's place.
      const transparent = node.kind === "expression" || node.kind === "fragment";
      visit(node.children, transparent ? ancestry : [...ancestry, node.tag ?? node.kind]);
    }
  };
  visit(parsed.roots, []);
  return out;
}

function propString(v: PropValue): string {
  switch (v.kind) {
    case "string":
      return v.value;
    case "number":
    case "boolean":
      return String(v.value);
    case "expression":
      return `{${v.source}}`;
  }
}

export function normalizeText(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function ownText(node: IRNode): string {
  if (node.kind === "text") return normalizeText(node.text ?? "");
  return normalizeText(
    node.children
      .filter((c) => c.kind === "text")
      .map((c) => c.text ?? "")
      .join(" "),
  );
}

export function fingerprintOf(w: Walked, file: string): Fingerprint {
  const { node } = w;
  return {
    v: 1,
    file,
    kind: node.kind,
    tag: node.tag ?? "",
    ancestry: w.ancestry,
    classes: [...new Set(node.classes)].sort(),
    text: ownText(node),
    props: Object.fromEntries(
      Object.entries(node.props)
        .filter(([k]) => !k.startsWith("..."))
        .map(([k, v]) => [k, propString(v)]),
    ),
    siblingIndex: w.siblingIndex,
    line: node.sourceRef.line,
    nodeId: node.id,
  };
}

/** Fingerprints the layer with `nodeId` in a parsed file. */
export function fingerprint(parsed: ParsedFile, nodeId: string): Fingerprint {
  const w = walk(parsed).find((x) => x.node.id === nodeId);
  if (!w) throw new SidecarError("NODE_NOT_FOUND", `No node with id ${nodeId} in ${parsed.file}`, { id: nodeId });
  return fingerprintOf(w, parsed.file);
}
