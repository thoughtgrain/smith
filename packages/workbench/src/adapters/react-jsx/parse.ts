/**
 * React/JSX adapter — parse step.
 *
 * Reads a component file into Design IR nodes and keeps a side index from each
 * node id back to its Babel AST node, so `patch` can find exact byte ranges
 * without guessing. I walk the AST by hand instead of using @babel/traverse:
 * I only need JSX, and a hand walk keeps the sidecar binary small.
 */
import { parse as babelParse } from "@babel/parser";
import type * as t from "@babel/types";
import type { ClassSource, IRNode, ModuleClassRef, NodeKind, ParseResult, PropValue, SourceRef } from "../../ir/types";
import { SidecarError } from "../../edits";

export interface Located {
  ir: IRNode;
  node: t.JSXElement | t.JSXFragment | t.JSXText | t.JSXExpressionContainer | t.JSXSpreadChild;
}

export interface ParsedFile extends ParseResult {
  source: string;
  index: Map<string, Located>;
}

const SKIP_KEYS = new Set([
  "loc", "start", "end", "range", "extra", "leadingComments", "trailingComments", "innerComments",
]);
const RESERVED_ATTRS = new Set(["className", "class", "style", "key"]);

export function parseJsx(source: string, file: string): ParsedFile {
  let ast: t.File;
  try {
    ast = babelParse(source, {
      sourceType: "module",
      plugins: ["jsx", "typescript"],
      errorRecovery: false,
    }) as unknown as t.File;
  } catch (err) {
    const e = err as Error & { loc?: { line: number; column: number } };
    throw new SidecarError("PARSE_FAILED", `Could not parse ${file}: ${e.message}`, { loc: e.loc });
  }

  const index = new Map<string, Located>();
  const roots: IRNode[] = [];

  // Find outermost JSX nodes anywhere in the file; nested JSX is handled by buildNode.
  collectJsx(ast.program, (jsx) => {
    roots.push(buildNode(jsx, `r${roots.length}`, source, file, index));
  });

  const cssModules = readCssModuleImports(ast.program);
  keepKnownModuleRefs(roots, cssModules);
  return { file, source, roots, index, ...(Object.keys(cssModules).length ? { cssModules } : {}) };
}

/** `import styles from "./Card.module.css"` (default or namespace) → `{ styles: "./Card.module.css" }` */
export function readCssModuleImports(program: t.Program): Record<string, string> {
  const out: Record<string, string> = {};
  for (const stmt of program.body) {
    if (stmt.type !== "ImportDeclaration" || !/\.module\.css$/.test(stmt.source.value)) continue;
    for (const spec of stmt.specifiers) {
      if (spec.type === "ImportDefaultSpecifier" || spec.type === "ImportNamespaceSpecifier") {
        out[spec.local.name] = stmt.source.value;
      }
    }
  }
  return out;
}

/**
 * A member read like `theme.card` only counts as a module class when `theme` is an imported CSS
 * module; anything else goes back to being an expression the bridge won't edit.
 */
function keepKnownModuleRefs(nodes: IRNode[], modules: Record<string, string>): void {
  for (const n of nodes) {
    if (n.moduleClasses) {
      if (n.moduleClasses.every((r) => r.binding in modules)) {
        // keep
      } else if (n.classSource === "module") {
        delete n.moduleClasses;
        n.classes = [];
        n.classSource = "expression";
      } else {
        n.moduleClasses = n.moduleClasses.filter((r) => r.binding in modules);
        if (!n.moduleClasses.length) delete n.moduleClasses;
      }
    }
    keepKnownModuleRefs(n.children, modules);
  }
}

/** Calls `onJsx` for every JSX element/fragment that isn't inside another one. */
function collectJsx(node: unknown, onJsx: (n: t.JSXElement | t.JSXFragment) => void): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) collectJsx(child, onJsx);
    return;
  }
  const n = node as { type?: string };
  if (n.type === "JSXElement" || n.type === "JSXFragment") {
    onJsx(n as t.JSXElement | t.JSXFragment);
    return;
  }
  for (const [key, value] of Object.entries(n)) {
    if (!SKIP_KEYS.has(key)) collectJsx(value, onJsx);
  }
}

function sourceRef(node: t.Node, file: string): SourceRef {
  return {
    file,
    start: node.start ?? 0,
    end: node.end ?? 0,
    line: node.loc?.start.line ?? 0,
    column: node.loc?.start.column ?? 0,
  };
}

function emptyNode(id: string, kind: NodeKind, ref: SourceRef): IRNode {
  return { id, kind, classes: [], classSource: "none", style: {}, props: {}, children: [], sourceRef: ref };
}

function buildNode(
  node: t.JSXElement | t.JSXFragment,
  id: string,
  source: string,
  file: string,
  index: Map<string, Located>,
): IRNode {
  let ir: IRNode;
  if (node.type === "JSXFragment") {
    ir = emptyNode(id, "fragment", sourceRef(node, file));
  } else {
    const tag = tagName(node.openingElement.name);
    const isComponent = /^[A-Z]/.test(tag) || tag.includes(".");
    ir = emptyNode(id, isComponent ? "component" : "element", sourceRef(node, file));
    ir.tag = tag;
    readAttributes(node.openingElement.attributes, ir, source);
  }
  index.set(id, { ir, node });

  let childIndex = 0;
  for (const child of node.children) {
    const childId = `${id}.${childIndex}`;
    switch (child.type) {
      case "JSXText": {
        const text = child.value.replace(/\s+/g, " ").trim();
        if (!text) continue; // formatting whitespace isn't a node
        const textNode = emptyNode(childId, "text", sourceRef(child, file));
        textNode.text = text;
        ir.children.push(textNode);
        index.set(childId, { ir: textNode, node: child });
        break;
      }
      case "JSXElement":
      case "JSXFragment":
        ir.children.push(buildNode(child, childId, source, file, index));
        break;
      case "JSXExpressionContainer": {
        if (child.expression.type === "JSXEmptyExpression") continue; // {/* comment */}
        if (child.expression.type === "StringLiteral") {
          // {"Design {good}"} is text that needed escaping, not logic.
          const textNode = emptyNode(childId, "text", sourceRef(child, file));
          textNode.text = child.expression.value;
          ir.children.push(textNode);
          index.set(childId, { ir: textNode, node: child });
          break;
        }
        const exprNode = emptyNode(childId, "expression", sourceRef(child, file));
        // JSX inside expressions (e.g. `items.map(i => <li/>)`) still shows up on the canvas.
        let inner = 0;
        collectJsx(child.expression, (jsx) => {
          exprNode.children.push(buildNode(jsx, `${childId}.${inner++}`, source, file, index));
        });
        ir.children.push(exprNode);
        index.set(childId, { ir: exprNode, node: child });
        break;
      }
      case "JSXSpreadChild": {
        const spread = emptyNode(childId, "expression", sourceRef(child, file));
        ir.children.push(spread);
        index.set(childId, { ir: spread, node: child });
        break;
      }
    }
    childIndex++;
  }
  return ir;
}

export function tagName(name: t.JSXOpeningElement["name"]): string {
  switch (name.type) {
    case "JSXIdentifier":
      return name.name;
    case "JSXNamespacedName":
      return `${name.namespace.name}:${name.name.name}`;
    case "JSXMemberExpression":
      return `${tagName(name.object as t.JSXOpeningElement["name"])}.${name.property.name}`;
  }
}

export function attrName(attr: t.JSXAttribute): string {
  return attr.name.type === "JSXIdentifier" ? attr.name.name : `${attr.name.namespace.name}:${attr.name.name.name}`;
}

function readAttributes(attrs: t.JSXOpeningElement["attributes"], ir: IRNode, source: string): void {
  attrs.forEach((attr, i) => {
    if (attr.type === "JSXSpreadAttribute") {
      ir.props[`...${i}`] = { kind: "expression", source: slice(source, attr.argument) };
      return;
    }
    const name = attrName(attr);
    if (name === "className" || name === "class") {
      const { classes, kind } = readClassName(attr);
      ir.classes = classes;
      ir.classSource = kind;
      const modular = readModuleClasses(attr);
      if (modular) {
        ir.moduleClasses = modular.refs;
        if (kind === "expression") {
          ir.classSource = "module";
          ir.classes = modular.statics;
        }
      }
    } else if (name === "style") {
      ir.style = readStyle(attr, source);
    } else if (!RESERVED_ATTRS.has(name)) {
      ir.props[name] = readValue(attr.value, source);
    }
  });
}

/** Finds the string literal that holds the class list, if there is one we can safely edit. */
export function classLiteral(
  attr: t.JSXAttribute,
): { kind: ClassSource; literal?: t.StringLiteral | t.TemplateElement } {
  const v = attr.value;
  if (!v) return { kind: "expression" };
  if (v.type === "StringLiteral") return { kind: "literal", literal: v };
  if (v.type !== "JSXExpressionContainer") return { kind: "expression" };
  const e = v.expression;
  if (e.type === "StringLiteral") return { kind: "literal", literal: e };
  if (e.type === "TemplateLiteral" && e.expressions.length === 0 && e.quasis[0]) {
    return { kind: "template", literal: e.quasis[0] };
  }
  if (e.type === "CallExpression") {
    // cn("…", cond && "…"), clsx(…), twMerge(…): the first plain string arg is the base class list.
    const first = e.arguments.find((a): a is t.StringLiteral => a.type === "StringLiteral");
    return { kind: "call", literal: first };
  }
  return { kind: "expression" };
}

function readClassName(attr: t.JSXAttribute): { classes: string[]; kind: ClassSource } {
  const { kind, literal } = classLiteral(attr);
  if (!literal) return { classes: [], kind };
  const text = literal.type === "StringLiteral" ? literal.value : (literal.value.cooked ?? "");
  return { classes: text.split(/\s+/).filter(Boolean), kind };
}

/** `styles.card` or `styles["card-x"]` */
export function moduleRef(e: t.Node): ModuleClassRef | null {
  if (e.type !== "MemberExpression" || e.object.type !== "Identifier") return null;
  if (!e.computed && e.property.type === "Identifier") return { binding: e.object.name, name: e.property.name };
  if (e.computed && e.property.type === "StringLiteral") return { binding: e.object.name, name: e.property.value };
  return null;
}

/**
 * Module reads in an expression: a read, a template of reads, a condition between reads
 * (`on ? styles.a : styles.b`, `on && styles.a`). Reads behind a condition are `sometimes`,
 * unless both branches have them. Null when the expression holds anything else.
 */
function refsOf(e: t.Node): ModuleClassRef[] | null {
  const single = moduleRef(e);
  if (single) return [single];
  if (e.type === "StringLiteral") return [];
  if (e.type === "TemplateLiteral") {
    const parts = e.expressions.map((x) => refsOf(x as t.Node));
    return parts.some((p) => !p) ? null : (parts as ModuleClassRef[][]).flat();
  }
  if (e.type === "ConditionalExpression") {
    const a = refsOf(e.consequent);
    const b = refsOf(e.alternate);
    if (!a || !b) return null;
    const key = (r: ModuleClassRef) => `${r.binding}.${r.name}`;
    const inB = new Set(b.map(key));
    const both = a.filter((r) => inB.has(key(r)) && !r.sometimes).map(({ binding, name }) => ({ binding, name }));
    const bothKeys = new Set(both.map(key));
    const rest = [...a, ...b].filter((r) => !bothKeys.has(key(r))).map((r) => ({ binding: r.binding, name: r.name, sometimes: true as const }));
    return dedupeRefs([...both, ...rest]);
  }
  if (e.type === "LogicalExpression" && e.operator === "&&") {
    const right = refsOf(e.right);
    return right ? right.map((r) => ({ binding: r.binding, name: r.name, sometimes: true as const })) : null;
  }
  return null;
}

function dedupeRefs(refs: ModuleClassRef[]): ModuleClassRef[] {
  const seen = new Set<string>();
  return refs.filter((r) => {
    const k = `${r.binding}.${r.name}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Always-applied reads first, so the first read with a rule is the one every render has */
function alwaysFirst(refs: ModuleClassRef[]): ModuleClassRef[] {
  return [...refs.filter((r) => !r.sometimes), ...refs.filter((r) => r.sometimes)];
}

/**
 * CSS module classes a className reads: `{styles.card}`, a template of reads and plain classes
 * (`{\`${styles.card} wide\`}`), a condition between reads, or arguments of a call
 * (`cn(styles.card, on && styles.on)`).
 */
function readModuleClasses(attr: t.JSXAttribute): { refs: ModuleClassRef[]; statics: string[] } | null {
  const v = attr.value;
  if (v?.type !== "JSXExpressionContainer" || v.expression.type === "JSXEmptyExpression") return null;
  const e = v.expression;
  if (e.type === "CallExpression") {
    const refs = dedupeRefs(e.arguments.flatMap((a) => refsOf(a as t.Node) ?? []));
    return refs.length ? { refs: alwaysFirst(refs), statics: [] } : null;
  }
  const refs = refsOf(e as t.Node);
  if (!refs?.length) return null;
  const statics = e.type === "TemplateLiteral" ? e.quasis.flatMap((q) => (q.value.cooked ?? "").split(/\s+/).filter(Boolean)) : [];
  return { refs: alwaysFirst(dedupeRefs(refs)), statics };
}

function readStyle(attr: t.JSXAttribute, source: string): Record<string, PropValue> {
  const out: Record<string, PropValue> = {};
  const v = attr.value;
  if (v?.type !== "JSXExpressionContainer" || v.expression.type !== "ObjectExpression") return out;
  for (const p of v.expression.properties) {
    if (p.type !== "ObjectProperty" || p.computed) continue;
    const key = propertyKey(p);
    if (key) out[key] = literalValue(p.value as t.Node, source);
  }
  return out;
}

export function propertyKey(p: t.ObjectProperty): string | undefined {
  if (p.key.type === "Identifier") return p.key.name;
  if (p.key.type === "StringLiteral") return p.key.value;
  return undefined;
}

function readValue(value: t.JSXAttribute["value"], source: string): PropValue {
  if (value == null) return { kind: "boolean", value: true }; // <input disabled />
  if (value.type === "StringLiteral") return { kind: "string", value: value.value };
  if (value.type === "JSXExpressionContainer") {
    if (value.expression.type === "JSXEmptyExpression") return { kind: "expression", source: "" };
    return literalValue(value.expression, source);
  }
  return { kind: "expression", source: slice(source, value) };
}

function literalValue(node: t.Node, source: string): PropValue {
  switch (node.type) {
    case "StringLiteral":
      return { kind: "string", value: node.value };
    case "NumericLiteral":
      return { kind: "number", value: node.value };
    case "BooleanLiteral":
      return { kind: "boolean", value: node.value };
    case "UnaryExpression":
      if (node.operator === "-" && node.argument.type === "NumericLiteral") {
        return { kind: "number", value: -node.argument.value };
      }
      return { kind: "expression", source: slice(source, node) };
    default:
      return { kind: "expression", source: slice(source, node) };
  }
}

function slice(source: string, node: t.Node): string {
  return source.slice(node.start ?? 0, node.end ?? 0);
}

/** Looks a node up by id and fails loudly if the id is stale or wrong. */
export function locate(parsed: ParsedFile, id: string): Located {
  const found = parsed.index.get(id);
  if (!found) {
    throw new SidecarError("NODE_NOT_FOUND", `No node with id ${id} in ${parsed.file}`, { id });
  }
  return found;
}
