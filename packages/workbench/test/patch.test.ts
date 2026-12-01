import { describe, expect, test } from "bun:test";
import { patchJsx } from "../src/adapters/react-jsx/patch";
import { SidecarError } from "../src/edits";
import { fixture, patchAndCheck } from "./helpers";

/** Every patch must keep the tree's shape and leave untouched nodes alone. */
function expectClean(r: ReturnType<typeof patchAndCheck>) {
  expect(r.sameShape).toBe(true);
  expect(r.collateral).toEqual([]);
}

describe("setClasses (Tailwind)", () => {
  test("replaces a conflicting utility in place", () => {
    const r = patchAndCheck("Card.tsx", [{ op: "setClasses", id: "r0.1", add: ["p-6"] }]);
    expectClean(r);
    expect(r.node("r0.1").classes).toEqual(["flex", "flex-col", "gap-3", "p-6"]);
    expect(r.lines).toEqual({ removed: 1, added: 1 });
  });

  test("edits the base string inside cn() and leaves conditional classes alone", () => {
    const r = patchAndCheck("Card.tsx", [{ op: "setClasses", id: "r0", add: ["rounded-3xl"] }]);
    expectClean(r);
    expect(r.after).toContain(`cn("flex flex-col overflow-hidden rounded-3xl bg-paper", featured && "ring-2 ring-red")`);
    expect(r.lines).toEqual({ removed: 1, added: 1 });
  });

  test("appends a class that conflicts with nothing", () => {
    const r = patchAndCheck("Card.tsx", [{ op: "setClasses", id: "r0.1.0", add: ["line-clamp-3"] }]);
    expectClean(r);
    expect(r.after).toContain(`<p className="text-body text-ink line-clamp-3">`);
  });

  test("keeps a multi-line className's layout and only touches the lines that change", () => {
    const r = patchAndCheck("Hero.tsx", [{ op: "setClasses", id: "r0", add: ["gap-8", "px-16", "md:gap-16"] }]);
    expectClean(r);
    expect(r.after).toContain("        gap-8 px-16 pt-20\n        md:flex-row md:gap-16\n");
    expect(r.lines).toEqual({ removed: 2, added: 2 });
  });

  test("treats responsive variants as separate from the base utility", () => {
    const r = patchAndCheck("Hero.tsx", [{ op: "setClasses", id: "r0", add: ["flex-row"] }]);
    // flex-row replaces flex-col, but md:flex-row stays.
    expect(r.node("r0").classes).toEqual([
      "flex", "flex-row", "items-start", "gap-6", "px-12", "pt-20", "md:flex-row", "md:gap-12",
    ]);
  });

  test("removes a run of classes without leaving double spaces", () => {
    const r = patchAndCheck("Card.tsx", [
      { op: "setClasses", id: "r0.1.1", add: [], remove: ["items-center", "gap-1.5"] },
    ]);
    expectClean(r);
    expect(r.after).toContain(`<div className="flex text-meta text-ink-soft">`);
  });

  test("removes leading classes without leaving a leading space", () => {
    const r = patchAndCheck("Card.tsx", [{ op: "setClasses", id: "r0.1", add: [], remove: ["flex", "flex-col"] }]);
    expect(r.after).toContain(`<div className="gap-3 p-4">`);
  });

  test("replaces everything when every class is removed and new ones added", () => {
    const r = patchAndCheck("Card.tsx", [
      { op: "setClasses", id: "r0.1.1.2", add: ["mr-auto", "tabular-nums"], remove: ["ml-auto"] },
    ]);
    expect(r.after).toContain(`<span className="mr-auto tabular-nums">`);
  });

  test("is a no-op when the class is already there", () => {
    const r = patchAndCheck("Card.tsx", [{ op: "setClasses", id: "r0.1", add: ["gap-3"] }]);
    expect(r.after).toBe(r.before);
  });

  test("adds a className attribute when there isn't one", () => {
    const r = patchAndCheck("Hero.tsx", [{ op: "setClasses", id: "r0.1", add: ["text-lg"] }]);
    expectClean(r);
    expect(r.node("r0.1").classes).toEqual(["text-lg"]);
    expect(r.lines).toEqual({ removed: 1, added: 1 });
  });

  test("refuses runtime className expressions instead of guessing", () => {
    expect(() => patchJsx(fixture("Hero.tsx"), "Hero.tsx", [{ op: "setClasses", id: "r0.2", add: ["gap-2"] }]))
      .toThrow(expect.objectContaining({ code: "UNRESOLVABLE_CLASSNAME" }));
  });
});

describe("setStyle", () => {
  test("replaces, appends, and removes in a multi-line object, keeping its indent and trailing comma", () => {
    const r = patchAndCheck("Hero.tsx", [
      { op: "setStyle", id: "r0.1", set: { maxWidth: 560, lineHeight: 1.5, color: null } },
    ]);
    expectClean(r);
    expect(r.after).toContain("        style={{\n          maxWidth: 560,\n          lineHeight: 1.5,\n        }}");
    expect(r.node("r0.1").style).toEqual({
      maxWidth: { kind: "number", value: 560 },
      lineHeight: { kind: "number", value: 1.5 },
    });
  });

  test("appends to a single-line object in the file's quote style", () => {
    const r = patchAndCheck("Plain.jsx", [{ op: "setStyle", id: "r0.0", set: { borderRadius: "8px" } }]);
    expectClean(r);
    expect(r.after).toContain(`style={{ padding: 16, background: 'white', borderRadius: '8px' }}`);
    expect(r.lines).toEqual({ removed: 1, added: 1 });
  });

  test("adds a style attribute when there isn't one", () => {
    const r = patchAndCheck("Card.tsx", [{ op: "setStyle", id: "r0.1.0", set: { WebkitLineClamp: 3 } }]);
    expect(r.after).toContain(`<p className="text-body text-ink" style={{ WebkitLineClamp: 3 }}>`);
  });
});

describe("setText", () => {
  test("replaces text on a single line", () => {
    const r = patchAndCheck("Hero.tsx", [{ op: "setText", id: "r0.0.0", text: "Find good design." }]);
    expectClean(r);
    expect(r.after).toContain(">Find good design.</h1>");
  });

  test("keeps surrounding indentation for multi-line text", () => {
    const r = patchAndCheck("Hero.tsx", [{ op: "setText", id: "r0.2.1.0", text: "Browse all" }]);
    expect(r.after).toContain(`size="medium">\n          Browse all\n        </Button>`);
    expect(r.lines).toEqual({ removed: 1, added: 1 });
  });

  test("wraps text that JSX can't hold raw", () => {
    const r = patchAndCheck("Hero.tsx", [{ op: "setText", id: "r0.0.0", text: "Design {good} <things>" }]);
    expect(r.after).toContain(`>{"Design {good} <things>"}</h1>`);
  });

  test("escaped text stays a text node and unwraps when it no longer needs escaping", () => {
    const r = patchAndCheck("Hero.tsx", [
      { op: "setText", id: "r0.0.0", text: "Design {good}" },
      { op: "setText", id: "r0.0.0", text: "Plain again" },
    ]);
    expectClean(r);
    expect(r.after).toContain(">Plain again</h1>");
  });

  test("rejects setText on an element", () => {
    expect(() => patchJsx(fixture("Hero.tsx"), "Hero.tsx", [{ op: "setText", id: "r0.0", text: "x" }]))
      .toThrow(SidecarError);
  });
});

describe("setProp", () => {
  test("changes, adds, and removes attributes", () => {
    const r = patchAndCheck(
      "Card.tsx",
      [
        { op: "setProp", id: "r0.1.1.0", name: "aria-hidden", value: null },
        { op: "setProp", id: "r0.0", name: "loading", value: "lazy" },
        { op: "setProp", id: "r0.0", name: "width", value: 320 },
      ],
    );
    expectClean(r);
    expect(r.after).toContain(`<span className="h-1.5 w-1.5 rounded-full bg-red" />`);
    expect(r.after).toContain(`alt={object.alt} loading="lazy" width={320} />`);
  });

  test("changes a component's variant prop", () => {
    const r = patchAndCheck("Hero.tsx", [{ op: "setProp", id: "r0.2.1", name: "variant", value: "secondary" }]);
    expectClean(r);
    expect(r.after).toContain(`<Button variant="secondary" size="medium">`);
  });
});

describe("errors and safety", () => {
  test("fails loudly on a stale id", () => {
    expect(() => patchJsx(fixture("Card.tsx"), "Card.tsx", [{ op: "setText", id: "r9", text: "x" }]))
      .toThrow(expect.objectContaining({ code: "NODE_NOT_FOUND" }));
  });

  test("reports parse errors with a location", () => {
    expect(() => patchJsx("const x = <div>", "Broken.tsx", [])).toThrow(
      expect.objectContaining({ code: "PARSE_FAILED" }),
    );
  });

  test("leaves comments and unrelated code byte-for-byte identical", () => {
    const r = patchAndCheck("Hero.tsx", [
      { op: "setClasses", id: "r0.0", add: ["text-8xl"] },
      { op: "setText", id: "r0.0.0", text: "Spot great design." },
    ]);
    expect(r.after).toContain("{/* Headline stays on two lines at desktop widths */}");
    expect(r.after).toContain(`import styles from "./Hero.module.css";`);
    expect(r.lines).toEqual({ removed: 1, added: 1 });
  });
});
