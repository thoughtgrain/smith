/**
 * React/JSX adapter — print step.
 *
 * Generates JSX for brand-new designs (nodes with no sourceRef yet). The agent
 * gets this as a starting draft and fits it into the codebase; existing code
 * is never reprinted, only patched.
 */
import type { IRNode, PropValue } from "../../ir/types";
import { SidecarError } from "../../edits";
import { printJsxText, printKey } from "./patch";

export interface PrintOptions {
  indent?: string;
  quote?: '"' | "'";
}

export function printJsx(node: IRNode, opts: PrintOptions = {}, depth = 0): string {
  const unit = opts.indent ?? "  ";
  const pad = unit.repeat(depth);

  if (node.kind === "text") return pad + printJsxText(node.text ?? "");
  if (node.kind === "expression") {
    throw new SidecarError("INVALID_PARAMS", `Node ${node.id} is a runtime expression and can't be printed from IR`);
  }

  const tag = node.kind === "fragment" ? "" : (node.tag ?? "div");
  const attrs = node.kind === "fragment" ? [] : printAttrs(node, opts.quote ?? '"');
  const open = attrs.length ? `<${tag} ${attrs.join(" ")}` : `<${tag}`;

  if (node.children.length === 0) return `${pad}${open} />`.replace("< />", "<></>");

  const onlyText = node.children.length === 1 && node.children[0]!.kind === "text";
  if (onlyText) {
    return `${pad}${open}>${printJsxText(node.children[0]!.text ?? "")}</${tag}>`;
  }
  const kids = node.children.map((c) => printJsx(c, opts, depth + 1)).join("\n");
  return `${pad}${open}>\n${kids}\n${pad}</${tag}>`;
}

function printAttrs(node: IRNode, quote: string): string[] {
  const out: string[] = [];
  if (node.classes.length) out.push(`className="${node.classes.join(" ")}"`);
  for (const [name, value] of Object.entries(node.props)) {
    if (name.startsWith("...")) {
      out.push(`{...${(value as Extract<PropValue, { kind: "expression" }>).source}}`);
    } else {
      out.push(printProp(name, value));
    }
  }
  const style = Object.entries(node.style);
  if (style.length) {
    out.push(`style={{ ${style.map(([k, v]) => `${printKey(k)}: ${printValue(v, quote)}`).join(", ")} }}`);
  }
  return out;
}

function printProp(name: string, value: PropValue): string {
  switch (value.kind) {
    case "string":
      return value.value.includes('"') ? `${name}={${JSON.stringify(value.value)}}` : `${name}="${value.value}"`;
    case "boolean":
      return value.value ? name : `${name}={false}`;
    case "number":
      return `${name}={${value.value}}`;
    case "expression":
      return `${name}={${value.source}}`;
  }
}

function printValue(value: PropValue, quote: string): string {
  switch (value.kind) {
    case "string":
      return quote === "'" ? `'${value.value.replace(/'/g, "\\'")}'` : JSON.stringify(value.value);
    case "number":
    case "boolean":
      return String(value.value);
    case "expression":
      return value.source;
  }
}
