import { describe, expect, test } from "bun:test";
import { parseJsx } from "../src/adapters/react-jsx/parse";
import { fingerprint } from "../src/anchors/fingerprint";
import { trailers } from "../src/history/jj";
import { layersTouched } from "../src/anchors/touched";
import { ThreadStore } from "../src/history/store";

const SRC = `export const C = () => (
  <article className="card">
    <div className="body">
      <p className="text-body">Hello</p>
      <span className="meta">Aug 3</span>
    </div>
  </article>
);
`;

function setup() {
  let t = 1000;
  const store = new ThreadStore(":memory:", () => t++);
  const parsed = parseJsx(SRC, "C.tsx");
  const anchor = (threadId: string, nodeId: string, status: "exact" | "orphaned" = "exact") =>
    store.upsertAnchor({ threadId, file: "C.tsx", fingerprint: fingerprint(parsed, nodeId), nodeId: status === "orphaned" ? null : nodeId, status, baseCommit: "abc" });
  return { store, anchor };
}

describe("ThreadStore.historyFor", () => {
  test("own threads first, then threads on layers inside, newest first within each", () => {
    const { store, anchor } = setup();
    store.createThread("a", "Caption");
    store.addTurn({ threadId: "a", prompt: "p", summary: "s", changeId: "c1", opBefore: "" });
    anchor("a", "r0.0.0");
    store.createThread("b", "Card shell");
    anchor("b", "r0");
    store.createThread("c", "Meta");
    anchor("c", "r0.0.1");

    const h = store.historyFor("C.tsx", "r0");
    expect(h.map((e) => [e.thread.id, e.via])).toEqual([["b", "self"], ["c", "child"], ["a", "child"]]);
    expect(store.historyFor("C.tsx", "r0.0.0").map((e) => e.thread.id)).toEqual(["a"]);
  });

  test("a thread on several layers shows once, preferring the direct anchor", () => {
    const { store, anchor } = setup();
    store.createThread("a", "Both");
    anchor("a", "r0.0.0");
    anchor("a", "r0.0");
    expect(store.historyFor("C.tsx", "r0.0")).toMatchObject([{ thread: { id: "a" }, via: "self" }]);
  });

  test("orphaned anchors don't show on any layer, only in the tray", () => {
    const { store, anchor } = setup();
    store.createThread("a", "Gone");
    anchor("a", "r0.0.1", "orphaned");
    expect(store.historyFor("C.tsx", "r0")).toEqual([]);
    expect(store.orphans().map((o) => o.threadId)).toEqual(["a"]);
  });

  test("ids that look alike don't leak: r0.1 is not inside r0.10", () => {
    const { store } = setup();
    store.createThread("x", "x");
    store.upsertAnchor({ threadId: "x", file: "C.tsx", fingerprint: fingerprint(parseJsx(SRC, "C.tsx"), "r0"), nodeId: "r0.10", status: "exact", baseCommit: "abc" });
    expect(store.historyFor("C.tsx", "r0.1")).toEqual([]);
  });

  test("upserting the same layer refreshes instead of duplicating", () => {
    const { store, anchor } = setup();
    store.createThread("a", "x");
    anchor("a", "r0.0.0");
    anchor("a", "r0.0.0");
    expect(store.anchorsForThread("a")).toHaveLength(1);
  });
});

describe("helpers", () => {
  test("trailers come from the last paragraph only", () => {
    expect(trailers("Clamp caption\n\nWorkbench-Thread: th-1\nOther: x")).toEqual({ "Workbench-Thread": "th-1", Other: "x" });
    expect(trailers("Title: not a trailer\n\nbody")).toEqual({});
  });

  test("layersTouched finds the layers whose opening line changed", () => {
    const after = SRC.replace(`<p className="text-body">`, `<p className="text-body line-clamp-3">`);
    expect(layersTouched(SRC, after, "C.tsx").map((f) => f.nodeId)).toEqual(["r0.0.0"]);
  });
});
