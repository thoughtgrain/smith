import { describe, expect, test } from "bun:test";
import { parseJsx } from "../src/adapters/react-jsx/parse";
import { patchJsx } from "../src/adapters/react-jsx/patch";
import { fingerprint } from "../src/anchors/fingerprint";
import { buildLineMap } from "../src/anchors/linemap";
import { indexFile, resolveAnchor, type Resolution } from "../src/anchors/resolve";
import { fixture } from "./helpers";

/** Anchors `nodeId` in `before`, then resolves it in `after`, the way the app does after a file change. */
function follow(file: string, before: string, after: string, nodeId: string, withLineMap = true): Resolution {
  const fp = fingerprint(parseJsx(before, file), nodeId);
  return resolveAnchor(fp, parseJsx(after, file), withLineMap ? { lineMap: buildLineMap(before, after) } : {});
}

const card = fixture("Card.tsx");
const hero = fixture("Hero.tsx");

describe("line map", () => {
  test("maps unchanged lines exactly and rewritten lines approximately", () => {
    const map = buildLineMap("a\nb\nc\nd\n", "a\nNEW\nb\nX\nd\n");
    expect(map(1)).toEqual({ line: 1, exact: true });
    expect(map(2)).toEqual({ line: 3, exact: true }); // pushed down by the insert
    expect(map(3)).toEqual({ line: 4, exact: false }); // "c" was rewritten to "X"
    expect(map(4)).toEqual({ line: 5, exact: true });
  });
});

describe("re-anchoring", () => {
  test("an unchanged file resolves exactly to the same id", () => {
    const r = follow("Card.tsx", card, card, "r0.1.0");
    expect(r).toMatchObject({ status: "exact", nodeId: "r0.1.0" });
  });

  test("follows a layer whose path id shifted because a sibling was inserted before it", () => {
    const after = card.replace(
      `        <p className="text-body text-ink">`,
      `        <h3 className="text-lg">{object.name}</h3>\n        <p className="text-body text-ink">`,
    );
    const r = follow("Card.tsx", card, after, "r0.1.0");
    expect(r).toMatchObject({ status: "exact", nodeId: "r0.1.1" });
  });

  test("follows a layer through an agent's class edit", () => {
    const { source: after } = patchJsx(card, "Card.tsx", [{ op: "setClasses", id: "r0.1.0", add: ["line-clamp-3"] }]);
    const r = follow("Card.tsx", card, after, "r0.1.0");
    expect(r).toMatchObject({ status: "moved", nodeId: "r0.1.0", changed: ["classes"] });
  });

  test("follows a heading whose copy and size both changed in one edit", () => {
    const after = hero
      .replace("text-7xl", "text-8xl")
      .replace("Spot good design.", "Find great things.");
    const r = follow("Hero.tsx", hero, after, "r0.0");
    expect(r).toMatchObject({ status: "moved", nodeId: "r0.0" });
    if (r.status === "moved") expect(r.changed.sort()).toEqual(["classes", "text"]);
  });

  test("follows a layer that got wrapped in a new container", () => {
    const after = card
      .replace(`        <p className="text-body text-ink">`, `        <div className="relative">\n        <p className="text-body text-ink">`)
      .replace(`{object.description}</p>\n`, `{object.description}</p>\n        </div>\n`);
    const r = follow("Card.tsx", card, after, "r0.1.0");
    expect(r).toMatchObject({ status: "moved", nodeId: "r0.1.0.0", changed: ["ancestry"] });
  });

  test("follows a tag rename", () => {
    const after = hero.replace("<h1 ", "<h2 ").replace("</h1>", "</h2>");
    const r = follow("Hero.tsx", hero, after, "r0.0");
    expect(r).toMatchObject({ status: "moved", nodeId: "r0.0", changed: ["tag"] });
  });

  test("follows a component through a prop change", () => {
    const { source: after } = patchJsx(hero, "Hero.tsx", [{ op: "setProp", id: "r0.2.1", name: "variant", value: "secondary" }]);
    expect(follow("Hero.tsx", hero, after, "r0.2.1")).toMatchObject({ status: "moved", nodeId: "r0.2.1", changed: ["props"] });
  });

  test("orphans a deleted layer instead of attaching to a look-alike sibling", () => {
    const after = card.replace(`          <span className="ml-auto">{formatDate(object.savedAt)}</span>\n`, "");
    const r = follow("Card.tsx", card, after, "r0.1.1.2");
    expect(r.status).toBe("orphaned");
  });

  describe("identical siblings", () => {
    const list = (items: string[]) =>
      `export const L = () => (\n  <ul>\n${items.map((t) => `    <li className="py-2">${t}</li>`).join("\n")}\n  </ul>\n);\n`;
    const before = list(["Item", "Item"]);
    const after = list(["New", "Item", "Item"]);

    test("the line map tells them apart", () => {
      // Second "Item" was r0.1; after inserting "New" at the top it is r0.2.
      expect(follow("L.tsx", before, after, "r0.1")).toMatchObject({ status: "exact", nodeId: "r0.2" });
      expect(follow("L.tsx", before, after, "r0.0")).toMatchObject({ status: "exact", nodeId: "r0.1" });
    });

    test("without a line map, I ask instead of guessing", () => {
      const r = follow("L.tsx", before, after, "r0.1", false);
      expect(r.status).toBe("ambiguous");
      if (r.status === "ambiguous") expect(r.candidates.map((c) => c.nodeId).sort()).toEqual(["r0.1", "r0.2"]);
    });
  });

  test("resolves 200 anchors in a 600-node file within budget", () => {
    const cards = Array.from(
      { length: 120 },
      (_, i) => `    <article className="card gap-3 p-4">\n      <h3 className="text-lg">Object ${i}</h3>\n      <p className="text-sm">Note ${i}</p>\n    </article>`,
    ).join("\n");
    const before = `export const G = () => (\n  <section className="grid">\n${cards}\n  </section>\n);\n`;
    const parsedBefore = parseJsx(before, "G.tsx");
    const ids = [...parsedBefore.index.keys()].filter((id) => id.split(".").length === 3).slice(0, 200);
    const fps = ids.map((id) => fingerprint(parsedBefore, id));

    const after = before.replace(`  <section className="grid">\n`, `  <section className="grid">\n    <header className="sticky">Top</header>\n`);
    const t0 = performance.now();
    const parsedAfter = parseJsx(after, "G.tsx");
    const index = indexFile(parsedAfter);
    const lineMap = buildLineMap(before, after);
    const results = fps.map((fp) => resolveAnchor(fp, parsedAfter, { lineMap, index }));
    const ms = performance.now() - t0;

    expect(results.every((r) => r.status === "exact")).toBe(true);
    // Every anchor moved down one sibling slot: r0.N.k → r0.(N+1).k
    results.forEach((r, i) => {
      const [, n, k] = ids[i]!.split(".");
      if (r.status === "exact") expect(r.nodeId).toBe(`r0.${Number(n) + 1}.${k}`);
    });
    expect(ms).toBeLessThan(150);
  });
});
