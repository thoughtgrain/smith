/**
 * Phase 0, Spike 3 gate: "A JSX patch round-trips a style change with a clean, minimal diff."
 *
 * For each scenario I check three things and fail the run if any slips:
 *   1. The patched file still parses and the tree keeps its shape.
 *   2. No node other than the target changed (no collateral edits).
 *   3. The line diff is exactly the size the change needs, nothing more.
 * Then I time parse + patch on a generated 500-node file, since the canvas
 * will re-parse on every save.
 *
 * Run: bun bench/gate.ts
 */
import { parseJsx } from "../src/adapters/react-jsx/parse";
import { patchJsx, type PatchOp } from "../src/adapters/react-jsx/patch";
import { patchAndCheck } from "../test/helpers";

interface Scenario {
  name: string;
  file: string;
  ops: PatchOp[];
  /** Lines removed + added that the change genuinely needs. */
  expectLines: number;
}

const scenarios: Scenario[] = [
  { name: "Swap padding token", file: "Card.tsx", ops: [{ op: "setClasses", id: "r0.1", add: ["p-6"] }], expectLines: 2 },
  { name: "Edit base class inside cn()", file: "Card.tsx", ops: [{ op: "setClasses", id: "r0", add: ["rounded-3xl"] }], expectLines: 2 },
  { name: "Clamp caption to 3 lines", file: "Card.tsx", ops: [{ op: "setClasses", id: "r0.1.0", add: ["line-clamp-3"] }], expectLines: 2 },
  { name: "Multi-line className, 3 tokens", file: "Hero.tsx", ops: [{ op: "setClasses", id: "r0", add: ["gap-8", "px-16", "md:gap-16"] }], expectLines: 4 },
  { name: "Inline style edit (multi-line object)", file: "Hero.tsx", ops: [{ op: "setStyle", id: "r0.1", set: { maxWidth: 560 } }], expectLines: 2 },
  { name: "Inline style add (single-line object)", file: "Plain.jsx", ops: [{ op: "setStyle", id: "r0.0", set: { borderRadius: "8px" } }], expectLines: 2 },
  { name: "Change component variant", file: "Hero.tsx", ops: [{ op: "setProp", id: "r0.2.1", name: "variant", value: "secondary" }], expectLines: 2 },
  { name: "Edit headline copy + size", file: "Hero.tsx", ops: [{ op: "setClasses", id: "r0.0", add: ["text-8xl"] }, { op: "setText", id: "r0.0.0", text: "Spot great design." }], expectLines: 2 },
];

let failures = 0;
const rows: string[][] = [["Scenario", "Lines (want)", "Collateral", "Shape kept", "Result"]];

for (const s of scenarios) {
  const r = patchAndCheck(s.file, s.ops);
  const lines = r.lines.removed + r.lines.added;
  const pass = r.sameShape && r.collateral.length === 0 && lines === s.expectLines;
  if (!pass) failures++;
  rows.push([s.name, `${lines} (${s.expectLines})`, String(r.collateral.length), r.sameShape ? "yes" : "NO", pass ? "PASS" : "FAIL"]);
}

// ─── Performance on a large file ────────────────────────────────────────────
function bigFile(nodes: number): string {
  const cards = Array.from({ length: nodes / 5 }, (_, i) =>
    `      <article className="flex flex-col gap-3 p-4 rounded-2xl">\n` +
    `        <img className="w-full object-cover" src="/${i}.webp" alt="" />\n` +
    `        <h3 className="text-lg font-semibold">Object ${i}</h3>\n` +
    `        <p style={{ maxWidth: 320 }}>Description ${i}</p>\n` +
    `      </article>`,
  ).join("\n");
  return `export function Grid() {\n  return (\n    <section className="grid grid-cols-3 gap-6">\n${cards}\n    </section>\n  );\n}\n`;
}

const big = bigFile(500);
const t0 = performance.now();
const parsed = parseJsx(big, "Grid.tsx");
const t1 = performance.now();
patchJsx(big, "Grid.tsx", [{ op: "setClasses", id: "r0.57", add: ["p-6"] }]);
const t2 = performance.now();
const nodeCount = parsed.index.size;
const parseMs = t1 - t0;
const patchMs = t2 - t1;
const perfPass = parseMs < 50 && patchMs < 100;
if (!perfPass) failures++;

// ─── Report ─────────────────────────────────────────────────────────────────
const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => r[c]!.length)));
for (const r of rows) console.log(r.map((cell, c) => cell.padEnd(widths[c]!)).join("  "));
console.log(
  `\nLarge file: ${nodeCount} nodes · parse ${parseMs.toFixed(1)} ms (budget 50) · ` +
    `patch incl. 2 re-parses ${patchMs.toFixed(1)} ms (budget 100) · ${perfPass ? "PASS" : "FAIL"}`,
);
console.log(failures === 0 ? "\nSpike 3 gate: PASS" : `\nSpike 3 gate: FAIL (${failures} check(s))`);
process.exit(failures === 0 ? 0 : 1);
