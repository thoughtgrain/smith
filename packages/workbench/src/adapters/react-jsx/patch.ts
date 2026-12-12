/**
 * React/JSX adapter — patch step.
 *
 * Turns canvas operations into the smallest possible text edits on existing
 * source. Each op is applied against a fresh parse of the previous result, so
 * ops in one patch can touch the same node without fighting over byte ranges.
 * Anything I can't edit safely throws a typed error the agent can pick up,
 * instead of producing a "best guess" that mangles someone's code.
 */
import { parse as babelParse } from "@babel/parser";
import type * as t from "@babel/types";
import { applyEdits, SidecarError, type TextEdit } from "../../edits";
import { planClassEdits, type ClassChange } from "../../styling/tailwind/classes";
import { createClassMerge, type ClassMerge, type TailwindTheme } from "../../styling/tailwind/theme";
import { attrName, classLiteral, locate, parseJsx, propertyKey, type ParsedFile } from "./parse";

export type Scalar = string | number | boolean;

export type PatchOp =
  | { op: "setClasses"; id: string; add: string[]; remove?: string[] }
  | { op: "setStyle"; id: string; set: Record<string, Scalar | null> }
  | { op: "setText"; id: string; text: string }
  | { op: "setProp"; id: string; name: string; value: Scalar | null }
  /** Adds a CSS module class (`styles.card`) to an element's className */
  | { op: "addModuleClass"; id: string; binding: string; name: string }
  /** Adds `import <binding> from "<specifier>"` after the file's imports */
  | { op: "addCssModuleImport"; binding: string; specifier: string };

export interface PatchResult {
  source: string;
  /** Edits per op, each relative to the source as it stood before that op. */
  steps: { op: PatchOp; edits: TextEdit[] }[];
}

export interface PatchOptions {
  /** The project's Tailwind theme, so custom names like `text-body` resolve to the right scale. */
  theme?: TailwindTheme;
}

export function patchJsx(source: string, file: string, ops: readonly PatchOp[], opts: PatchOptions = {}): PatchResult {
  const merge = createClassMerge(opts.theme);
  let current = source;
  const steps: PatchResult["steps"] = [];
  for (const op of ops) {
    const parsed = parseJsx(current, file);
    const edits = planOp(parsed, op, merge);
    current = applyEdits(current, edits);
    steps.push({ op, edits });
  }
  // A patch that leaves the file unparseable is a bug; surface it here, not in the user's dev server.
  parseJsx(current, file);
  return { source: current, steps };
}

function planOp(parsed: ParsedFile, op: PatchOp, merge: ClassMerge): TextEdit[] {
  if (op.op === "addCssModuleImport") return planImport(parsed, op);
  const { node } = locate(parsed, op.id);
  switch (op.op) {
    case "addModuleClass":
      return planAddModuleClass(parsed, requireElement(node, op), `${op.binding}${/^[A-Za-z_$][\w$]*$/.test(op.name) ? `.${op.name}` : `[${JSON.stringify(op.name)}]`}`);
    case "setClasses":
      return planSetClasses(parsed, requireElement(node, op), { add: op.add, remove: op.remove }, merge);
    case "setStyle":
      return planSetStyle(parsed, requireElement(node, op), op.set);
    case "setText":
      return planSetText(parsed, node, op);
    case "setProp":
      return planSetProp(parsed, requireElement(node, op), op.name, op.value);
  }
}

function requireElement(node: unknown, op: Exclude<PatchOp, { op: "addCssModuleImport" }>): t.JSXElement {
  const n = node as { type?: string };
  if (n.type !== "JSXElement") {
    throw new SidecarError("UNSUPPORTED_TARGET", `${op.op} needs an element, but ${op.id} is ${n.type}`, { id: op.id });
  }
  return node as t.JSXElement;
}

function findAttr(el: t.JSXElement, ...names: string[]): t.JSXAttribute | undefined {
  return el.openingElement.attributes.find(
    (a): a is t.JSXAttribute => a.type === "JSXAttribute" && names.includes(attrName(a)),
  );
}

/** Where a brand-new attribute goes: right after the last attribute, or after the tag name. */
function newAttrPosition(el: t.JSXElement): number {
  const attrs = el.openingElement.attributes;
  const anchor = attrs.at(-1) ?? el.openingElement.name;
  return anchor.end ?? 0;
}

// ─── className ──────────────────────────────────────────────────────────────

function planSetClasses(parsed: ParsedFile, el: t.JSXElement, change: ClassChange, merge: ClassMerge): TextEdit[] {
  const attr = findAttr(el, "className", "class");
  if (!attr) {
    if (change.add.length === 0) return [];
    const at = newAttrPosition(el);
    return [{ start: at, end: at, text: ` className="${change.add.join(" ")}"` }];
  }

  const { kind, literal } = classLiteral(attr);
  if (!literal) {
    if (kind === "call" && attr.value?.type === "JSXExpressionContainer") {
      // cn(cond && "x") with no base string: add one as the first argument.
      const call = attr.value.expression as t.CallExpression;
      const at = call.arguments[0]?.start ?? (call.end ?? 0) - 1;
      const sep = call.arguments.length ? ", " : "";
      return change.add.length ? [{ start: at, end: at, text: `"${change.add.join(" ")}"${sep}` }] : [];
    }
    throw new SidecarError(
      "UNRESOLVABLE_CLASSNAME",
      `className on line ${attr.loc?.start.line} is a runtime expression; I can't edit it statically`,
      { line: attr.loc?.start.line, source: parsed.source.slice(attr.start ?? 0, attr.end ?? 0) },
    );
  }

  const raw = parsed.source.slice(literal.start ?? 0, literal.end ?? 0);
  // StringLiteral ranges include the quotes; TemplateElement ranges don't include backticks.
  const contentStart = (literal.start ?? 0) + (literal.type === "StringLiteral" ? 1 : 0);
  const content = literal.type === "StringLiteral" ? raw.slice(1, -1) : raw;
  if (content.includes("\\")) {
    throw new SidecarError("UNRESOLVABLE_CLASSNAME", "className contains escape sequences; refusing to edit");
  }
  return planClassEdits(content, contentStart, change, merge);
}

// ─── CSS modules ────────────────────────────────────────────────────────────

/**
 * Adds a module read to a className in the shape it already has: none → `className={styles.x}`,
 * a plain string → a template with the read at the end, one read → a template of both, a template
 * → one more `${…}`, a cn()/clsx() call → one more argument. Anything else is refused.
 */
function planAddModuleClass(parsed: ParsedFile, el: t.JSXElement, read: string): TextEdit[] {
  const attr = findAttr(el, "className", "class");
  if (!attr) {
    const at = newAttrPosition(el);
    return [{ start: at, end: at, text: ` className={${read}}` }];
  }
  const v = attr.value;
  const src = parsed.source;
  const escapeTemplate = (text: string) => text.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
  if (v?.type === "StringLiteral") {
    const text = v.value.trim();
    return [{ start: v.start ?? 0, end: v.end ?? 0, text: `{\`${text ? `${escapeTemplate(text)} ` : ""}\${${read}}\`}` }];
  }
  if (v?.type === "JSXExpressionContainer") {
    const e = v.expression;
    if (e.type === "StringLiteral") {
      const text = e.value.trim();
      return [{ start: e.start ?? 0, end: e.end ?? 0, text: `\`${text ? `${escapeTemplate(text)} ` : ""}\${${read}}\`` }];
    }
    if (e.type === "MemberExpression") {
      return [{ start: e.start ?? 0, end: e.end ?? 0, text: `\`\${${src.slice(e.start ?? 0, e.end ?? 0)}} \${${read}}\`` }];
    }
    if (e.type === "TemplateLiteral") {
      const end = (e.end ?? 0) - 1; // before the closing backtick
      const tail = e.quasis.at(-1)?.value.raw ?? "";
      return [{ start: end, end, text: `${/\s$/.test(tail) || (tail === "" && e.expressions.length === 0) ? "" : " "}\${${read}}` }];
    }
    if (e.type === "CallExpression") {
      const last = e.arguments.at(-1);
      if (last) return [{ start: last.end ?? 0, end: last.end ?? 0, text: `, ${read}` }];
      const at = (e.end ?? 0) - 1;
      return [{ start: at, end: at, text: read }];
    }
  }
  throw new SidecarError(
    "UNRESOLVABLE_CLASSNAME",
    `className on line ${attr.loc?.start.line} is a runtime expression; I can't add a class to it statically`,
    { line: attr.loc?.start.line, source: src.slice(attr.start ?? 0, attr.end ?? 0) },
  );
}

/** `import styles from "./Card.module.css"`, after the last import, in the file's own quotes and semicolons */
function planImport(parsed: ParsedFile, op: Extract<PatchOp, { op: "addCssModuleImport" }>): TextEdit[] {
  const src = parsed.source;
  const program = (babelParse(src, { sourceType: "module", plugins: ["jsx", "typescript"] }) as unknown as t.File).program;
  const imports = program.body.filter((n): n is t.ImportDeclaration => n.type === "ImportDeclaration");
  const already = imports.some((d) => d.source.value === op.specifier && d.specifiers.some((sp) => sp.local.name === op.binding));
  if (already) return [];
  const last = imports.at(-1);
  const lastText = last ? src.slice(last.start ?? 0, last.end ?? 0) : "";
  const quote = last ? src[(last.source.start ?? 0)] ?? '"' : preferredQuote(src);
  const semi = last ? (lastText.trimEnd().endsWith(";") ? ";" : "") : ";";
  const line = `import ${op.binding} from ${quote}${op.specifier}${quote}${semi}`;
  if (last) {
    const at = last.end ?? 0;
    return [{ start: at, end: at, text: `\n${line}` }];
  }
  // No imports: after any directive prologue ("use client")
  const directives = program.directives ?? [];
  const at = directives.length ? (directives.at(-1)!.end ?? 0) : 0;
  return [{ start: at, end: at, text: at === 0 ? `${line}\n\n` : `\n${line}` }];
}

// ─── style={{ … }} ──────────────────────────────────────────────────────────

function planSetStyle(parsed: ParsedFile, el: t.JSXElement, set: Record<string, Scalar | null>): TextEdit[] {
  const quote = preferredQuote(parsed.source);
  const entries = Object.entries(set);
  const attr = findAttr(el, "style");

  if (!attr) {
    const additions = entries.filter(([, v]) => v !== null);
    if (!additions.length) return [];
    const body = additions.map(([k, v]) => `${printKey(k)}: ${printScalar(v!, quote)}`).join(", ");
    const at = newAttrPosition(el);
    return [{ start: at, end: at, text: ` style={{ ${body} }}` }];
  }

  const value = attr.value;
  if (value?.type !== "JSXExpressionContainer" || value.expression.type !== "ObjectExpression") {
    throw new SidecarError("UNRESOLVABLE_STYLE", `style on line ${attr.loc?.start.line} isn't an object literal`);
  }
  const obj = value.expression;
  const props = obj.properties;
  const edits: TextEdit[] = [];
  const toAppend: [string, Scalar][] = [];

  for (const [key, v] of entries) {
    const idx = props.findIndex((p) => p.type === "ObjectProperty" && !p.computed && propertyKey(p) === key);
    const prop = idx >= 0 ? (props[idx] as t.ObjectProperty) : undefined;
    if (prop && v === null) {
      edits.push(removeProperty(props, idx));
    } else if (prop && v !== null) {
      edits.push({ start: prop.value.start ?? 0, end: prop.value.end ?? 0, text: printScalar(v, quote) });
    } else if (!prop && v !== null) {
      toAppend.push([key, v]);
    }
  }

  if (toAppend.length) edits.push(appendProperties(parsed.source, obj, toAppend, quote));
  return edits;
}

function removeProperty(props: t.ObjectExpression["properties"], idx: number): TextEdit {
  const prop = props[idx]!;
  const next = props[idx + 1];
  const prev = props[idx - 1];
  if (next) return { start: prop.start ?? 0, end: next.start ?? 0, text: "" };
  if (prev) return { start: prev.end ?? 0, end: prop.end ?? 0, text: "" };
  return { start: prop.start ?? 0, end: prop.end ?? 0, text: "" };
}

/** Appends properties in the object's own style: single-line stays single-line, multi-line keeps its indent. */
function appendProperties(
  source: string,
  obj: t.ObjectExpression,
  entries: [string, Scalar][],
  quote: string,
): TextEdit {
  const printed = entries.map(([k, v]) => `${printKey(k)}: ${printScalar(v, quote)}`);
  const last = obj.properties.at(-1);
  if (!last) {
    const at = (obj.start ?? 0) + 1;
    return { start: at, end: (obj.end ?? 0) - 1, text: ` ${printed.join(", ")} ` };
  }
  const lastEnd = last.end ?? 0;
  const between = source.slice(lastEnd, (obj.end ?? 0) - 1);
  const hasTrailingComma = between.trimStart().startsWith(",");
  const multiline = last.loc?.end.line !== obj.loc?.end.line;

  if (multiline) {
    const lineStart = source.lastIndexOf("\n", last.start ?? 0) + 1;
    const indent = source.slice(lineStart, last.start ?? 0);
    const insertAt = hasTrailingComma ? lastEnd + between.indexOf(",") + 1 : lastEnd;
    const lead = hasTrailingComma ? "" : ",";
    const tail = hasTrailingComma ? "," : "";
    return { start: insertAt, end: insertAt, text: `${lead}\n${indent}${printed.join(`,\n${indent}`)}${tail}` };
  }
  if (hasTrailingComma) {
    const commaAt = lastEnd + between.indexOf(",") + 1;
    return { start: commaAt, end: commaAt, text: ` ${printed.join(", ")},` };
  }
  return { start: lastEnd, end: lastEnd, text: `, ${printed.join(", ")}` };
}

// ─── text ───────────────────────────────────────────────────────────────────

function planSetText(parsed: ParsedFile, node: unknown, op: Extract<PatchOp, { op: "setText" }>): TextEdit[] {
  const container = node as t.JSXExpressionContainer;
  if (container.type === "JSXExpressionContainer" && container.expression.type === "StringLiteral") {
    // Escaped text: rewrite the whole {"…"}; it unwraps itself if the new text is plain.
    return [{ start: container.start ?? 0, end: container.end ?? 0, text: printJsxText(op.text) }];
  }
  const n = node as t.JSXText;
  if (n.type !== "JSXText") {
    throw new SidecarError("UNSUPPORTED_TARGET", `setText needs a text node, but ${op.id} is ${n.type}`);
  }
  const raw = parsed.source.slice(n.start ?? 0, n.end ?? 0);
  const lead = raw.length - raw.trimStart().length;
  const trail = raw.length - raw.trimEnd().length;
  const start = (n.start ?? 0) + lead;
  const end = (n.end ?? 0) - trail;
  return [{ start, end, text: printJsxText(op.text) }];
}

/** JSX text can't hold `{ } < >` raw; wrap in an expression when it does. */
export function printJsxText(text: string): string {
  return /[{}<>]/.test(text) ? `{${JSON.stringify(text)}}` : text;
}

// ─── props ──────────────────────────────────────────────────────────────────

function planSetProp(parsed: ParsedFile, el: t.JSXElement, name: string, value: Scalar | null): TextEdit[] {
  if (name === "className" || name === "class" || name === "style") {
    throw new SidecarError("INVALID_PARAMS", `Use setClasses/setStyle for ${name}`);
  }
  const attr = findAttr(el, name);
  if (value === null) {
    if (!attr) return [];
    // Remove the attribute together with the whitespace in front of it.
    let start = attr.start ?? 0;
    while (start > 0 && /\s/.test(parsed.source[start - 1]!)) start--;
    return [{ start, end: attr.end ?? 0, text: "" }];
  }
  const printed = printAttr(name, value, preferredQuote(parsed.source));
  if (attr) return [{ start: attr.start ?? 0, end: attr.end ?? 0, text: printed }];
  const at = newAttrPosition(el);
  return [{ start: at, end: at, text: ` ${printed}` }];
}

export function printAttr(name: string, value: Scalar, quote = '"'): string {
  if (value === true) return name;
  if (typeof value === "string") {
    return value.includes('"') ? `${name}={${printScalar(value, quote)}}` : `${name}="${value}"`;
  }
  return `${name}={${String(value)}}`;
}

// ─── printing helpers ───────────────────────────────────────────────────────

export function printScalar(v: Scalar, quote = '"'): string {
  if (typeof v !== "string") return String(v);
  if (quote === "'") return `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  return JSON.stringify(v);
}

export function printKey(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

/** Matches whichever quote the file uses most outside JSX attributes, so new code looks native. */
export function preferredQuote(source: string): string {
  const singles = (source.match(/(?<![=\w])'[^'\n]*'/g) ?? []).length;
  const doubles = (source.match(/(?<![=\w])"[^"\n]*"/g) ?? []).length;
  return singles > doubles ? "'" : '"';
}
