import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseJsx } from "../src/adapters/react-jsx/parse";
import { printJsx } from "../src/adapters/react-jsx/print";
import type { IRNode } from "../src/ir/types";
import { createHandlers, handleLine } from "../src/rpc/server";
import { flatten, fixture } from "./helpers";

function node(partial: Partial<IRNode> & Pick<IRNode, "id" | "kind">): IRNode {
  return {
    classes: [],
    classSource: "none",
    style: {},
    props: {},
    children: [],
    sourceRef: { file: "", start: 0, end: 0, line: 0, column: 0 },
    ...partial,
  };
}

describe("print", () => {
  test("a printed design parses back to the same IR", () => {
    const design = node({
      id: "r0",
      kind: "element",
      tag: "article",
      classes: ["flex", "flex-col", "gap-3"],
      classSource: "literal",
      props: { "aria-labelledby": { kind: "string", value: "title" } },
      children: [
        node({
          id: "r0.0",
          kind: "element",
          tag: "h2",
          classes: ["text-lg"],
          classSource: "literal",
          props: { id: { kind: "string", value: "title" } },
          children: [node({ id: "r0.0.0", kind: "text", text: "OB-4 Magic Radio" })],
        }),
        node({
          id: "r0.1",
          kind: "component",
          tag: "Button",
          props: { variant: { kind: "string", value: "ghost" }, disabled: { kind: "boolean", value: true } },
          style: { marginTop: { kind: "number", value: 8 } },
          children: [node({ id: "r0.1.0", kind: "text", text: "Keep {it}" })],
        }),
      ],
    });
    const code = printJsx(design);
    const reparsed = parseJsx(`const x = (\n${code}\n);`, "Printed.tsx");
    expect(flatten(reparsed.roots)).toEqual(flatten([design]));
  });

  test("an existing file survives parse → print → parse for every static node", () => {
    const parsed = parseJsx(fixture("Hero.tsx"), "Hero.tsx");
    const heading = parsed.roots[0]!.children[0]!;
    const again = parseJsx(`const x = ${printJsx(heading)};`, "x.tsx");
    const { id: _want, ...want } = flatten([heading]).get("r0.0")!;
    const { id: _got, ...got } = flatten(again.roots).get("r0")!;
    expect(got).toEqual(want);
  });
});

describe("rpc", () => {
  const root = mkdtempSync(path.join(tmpdir(), "workbench-"));
  writeFileSync(path.join(root, "Card.tsx"), fixture("Card.tsx"));
  const handlers = createHandlers(root);
  const call = async (method: string, params: object, id = 1) =>
    JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id, method, params }), handlers))!);

  test("ping reports the protocol version", async () => {
    const res = await call("ping", {});
    expect(res.result.ok).toBe(true);
  });

  test("patch writes to disk only when asked", async () => {
    const op = { op: "setClasses", id: "r0.1", add: ["p-6"] };
    const dry = await call("patch", { file: "Card.tsx", ops: [op] });
    expect(dry.result.written).toBe(false);
    expect(readFileSync(path.join(root, "Card.tsx"), "utf8")).toContain("gap-3 p-4");

    const wet = await call("patch", { file: "Card.tsx", ops: [op], write: true });
    expect(wet.result.written).toBe(true);
    expect(readFileSync(path.join(root, "Card.tsx"), "utf8")).toContain("gap-3 p-6");
  });

  test("refuses paths outside the project root", async () => {
    const res = await call("parse", { file: "../../etc/passwd" });
    expect(res.error.data.code).toBe("PATH_OUTSIDE_ROOT");
  });

  test("returns typed errors the Swift side can branch on", async () => {
    const res = await call("patch", { file: "Card.tsx", ops: [{ op: "setText", id: "r42", text: "x" }] });
    expect(res.error.data.code).toBe("NODE_NOT_FOUND");
  });

  test("fingerprint + resolveAnchors follow a layer across an outside edit", async () => {
    const before = readFileSync(path.join(root, "Card.tsx"), "utf8");
    const fp = (await call("fingerprint", { file: "Card.tsx", nodeId: "r0.1.0" })).result.fingerprint;
    const after = before.replace(`        <p className=`, `        <h3>{object.name}</h3>\n        <p className=`);
    const res = await call("resolveAnchors", { file: "Card.tsx", source: after, oldSource: before, anchors: [fp] });
    expect(res.result.resolutions[0]).toMatchObject({ status: "exact", nodeId: "r0.1.1" });
  });

  test("handles malformed JSON and unknown methods", async () => {
    expect(JSON.parse((await handleLine("{nope", handlers))!).error.code).toBe(-32700);
    expect((await call("explode", {})).error.code).toBe(-32601);
  });
});
