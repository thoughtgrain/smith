/**
 * Design IR — the stack-neutral node model the canvas, browser capture, and
 * agent all read and write. This is the Phase 0 subset: enough to prove that
 * a JSX file can be parsed into nodes and patched back without collateral damage.
 */

export interface SourceRef {
  file: string;
  /** Byte offset of the node's first character in the source. */
  start: number;
  /** Byte offset one past the node's last character. */
  end: number;
  /** 1-based line, matching what editors and `data-src` stamps show. */
  line: number;
  /** 0-based column. */
  column: number;
}

export type PropValue =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  /** Anything we can't represent statically, kept as raw source so nothing is lost. */
  | { kind: "expression"; source: string };

/**
 * How the className was written. Only `literal`, `template`, and `call` can be
 * patched safely; `expression` (e.g. `styles.card`) is reported as unresolvable
 * so the caller can escalate to the agent instead of guessing.
 */
export type ClassSource = "none" | "literal" | "template" | "call" | "module" | "expression";

/** A class from an imported CSS module: `styles.card` is `{ binding: "styles", name: "card" }`. */
export interface ModuleClassRef {
  binding: string;
  name: string;
  /** Applied only under a condition (`featured && styles.featured`); the canvas leaves it off */
  sometimes?: true;
}

export type NodeKind = "element" | "component" | "text" | "expression" | "fragment";

export interface IRNode {
  /** Path id, e.g. `r0.1.2` = root 0 → child 1 → child 2. Stable across non-structural edits. */
  id: string;
  kind: NodeKind;
  /** `div`, `Card`, `Card.Header`. Absent for text/expression/fragment. */
  tag?: string;
  classes: string[];
  classSource: ClassSource;
  /**
   * Classes from imported CSS modules (`className={styles.card}`), in the order written. Present
   * only when the className reads one; `classes` then holds any plain classes written beside it.
   */
  moduleClasses?: ModuleClassRef[];
  /** Static entries of an inline `style={{…}}` object. */
  style: Record<string, PropValue>;
  /** Every other attribute, excluding className/class/style/key. */
  props: Record<string, PropValue>;
  /** Trimmed text for `text` nodes. */
  text?: string;
  children: IRNode[];
  sourceRef: SourceRef;
}

export interface ParseResult {
  file: string;
  roots: IRNode[];
  /** CSS modules the file imports, by local name: `{ styles: "./Card.module.css" }`. */
  cssModules?: Record<string, string>;
}
