/**
 * Phase 0, Spike 4 gate: "Threads stay attached to the right layers through
 * agent edits, edits made outside the app, a history rewrite, and a lost database."
 *
 * Builds a throwaway colocated jj/Git project from the sidecar fixtures and
 * walks one realistic session through it. Every step asserts something a user
 * would notice if it broke.
 *
 * Run: bun src/gate.ts      (needs `jj` on PATH, or WORKBENCH_JJ=/path/to/jj)
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseJsx } from "../src/adapters/react-jsx/parse";
import { Jj } from "../src/history/jj";
import { LayerHistory } from "../src/history/session";
import { ThreadStore } from "../src/history/store";

const FIXTURES = path.resolve(import.meta.dir, "../test/fixtures");
const CARD = "src/components/Card.tsx";
const HERO = "src/components/Hero.tsx";

interface Check {
  step: string;
  claim: string;
  pass: boolean;
  detail?: string;
}

export interface GateResult {
  checks: Check[];
  pass: boolean;
  root: string;
  jjVersion: string;
}

/** Finds a layer by tag and a class it carries, so steps don't hard-code ids that the edits will move. */
function findNode(source: string, file: string, tag: string, cls?: string): string {
  const parsed = parseJsx(source, file);
  for (const [id, { ir }] of parsed.index) {
    if (ir.tag === tag && (!cls || ir.classes.includes(cls))) return id;
  }
  throw new Error(`No <${tag}${cls ? `.${cls}` : ""}> in ${file}`);
}

function git(cwd: string, args: string[]): string {
  const r = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "Me", GIT_AUTHOR_EMAIL: "me@example.com", GIT_COMMITTER_NAME: "Me", GIT_COMMITTER_EMAIL: "me@example.com" },
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

export function runGate(): GateResult {
  const checks: Check[] = [];
  let step = "";
  const check = (claim: string, pass: boolean, detail?: string) => checks.push({ step, claim, pass, detail });

  // ── 1. Set up a colocated project ─────────────────────────────────────────
  step = "1. Open project";
  const root = mkdtempSync(path.join(tmpdir(), "wb-layer-history-"));
  mkdirSync(path.join(root, "src/components"), { recursive: true });
  cpSync(path.join(FIXTURES, "Card.tsx"), path.join(root, CARD));
  cpSync(path.join(FIXTURES, "Hero.tsx"), path.join(root, HERO));
  mkdirSync(path.join(root, "src/styles"), { recursive: true });
  writeFileSync(
    path.join(root, "src/styles/theme.css"),
    `@import "tailwindcss";\n\n@theme {\n  --text-body: 15px;\n  --text-meta: 12px;\n  --color-ink: #23211d;\n  --color-ink-soft: #6b665c;\n  --color-paper: #f4f1ea;\n  --color-red: #c8402d;\n}\n`,
  );
  writeFileSync(path.join(root, ".gitignore"), "node_modules/\n");

  const jj = new Jj(root);
  const jjVersion = jj.run(["--version"]).trim();
  jj.initColocated();
  jj.describe("Initial import");
  jj.newChange();
  const store = new ThreadStore();
  const lh = new LayerHistory(root, jj, store);

  check("colocated: .git and .jj both exist", existsSync(path.join(root, ".git")) && existsSync(path.join(root, ".jj")));
  check("Git doesn't see .jj", !git(root, ["status", "--porcelain", "--ignored=no"]).includes(".jj"));

  // ── 2. Agent turns on two threads ─────────────────────────────────────────
  step = "2. Agent turns";
  const caption = findNode(lh.read(CARD)!, CARD, "p", "text-body");
  const t1 = lh.agentTurn({
    threadId: "th-clamp", title: "Clamp the card caption", prompt: "Truncate the description after 3 lines.",
    summary: "Clamp card caption to 3 lines", file: CARD, ops: [{ op: "setClasses", id: caption, add: ["line-clamp-3"] }],
  });
  const headline = findNode(lh.read(HERO)!, HERO, "h1");
  const t2 = lh.agentTurn({
    threadId: "th-hero", title: "Rework the hero headline", prompt: "Bigger, and say 'Find good design.'",
    summary: "Enlarge hero headline and change copy", file: HERO,
    ops: [{ op: "setClasses", id: headline, add: ["text-8xl"] }, { op: "setText", id: `${headline}.0`, text: "Find good design." }],
  });
  const t3 = lh.agentTurn({
    threadId: "th-clamp", title: "Clamp the card caption", prompt: "Make it a little softer too.",
    summary: "Soften card caption color", file: CARD, ops: [{ op: "setClasses", id: caption, add: ["text-ink-soft"] }],
  });

  check("color change kept the caption's custom font size", lh.read(CARD)!.includes(`className="text-body text-ink-soft line-clamp-3"`));
  check("each turn is its own jj change", new Set([t1.changeId, t2.changeId, t3.changeId]).size === 3);
  check("turn diff is retrievable by change id", jj.diff(t1.changeId).includes("line-clamp-3"));
  check("thread trailer lands in the change description", jj.changesForThread("th-clamp").length === 2);
  const h = store.historyFor(CARD, caption);
  check("selecting the caption shows its thread with 2 turns", h.length === 1 && h[0]!.thread.id === "th-clamp" && h[0]!.turns.length === 2);

  // ── 3. Outside edit, committed with plain git ─────────────────────────────
  step = "3. Edit in my editor, git commit";
  const card0 = lh.read(CARD)!;
  writeFileSync(
    path.join(root, CARD),
    card0.replace(`        <p className=`, `        <h3 className="text-lg font-semibold">{object.name}</h3>\n        <p className=`),
  );
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", "Add object name to card"]);
  const sync1 = lh.syncFile(CARD);
  const captionNow = findNode(lh.read(CARD)!, CARD, "p", "text-body");
  const a1 = store.anchorsForThread("th-clamp")[0]!;

  check("the caption's path id actually moved", captionNow !== caption, `${caption} → ${captionNow}`);
  check("thread followed it to the new id", a1.nodeId === captionNow && (a1.status === "exact" || a1.status === "moved"), `${a1.status} @ ${a1.nodeId}`);
  check("jj imported the git commit", jj.opDescriptions().some((d) => d.toLowerCase().includes("import git")));
  check("the new <h3> has no history", store.historyFor(CARD, findNode(lh.read(CARD)!, CARD, "h3")).length === 0);
  const article = findNode(lh.read(CARD)!, CARD, "article");
  const viaParent = store.historyFor(CARD, article);
  check("selecting the card shows the caption's thread as a child", viaParent.length === 1 && viaParent[0]!.via === "child");
  check("sync was fast", sync1.ms < 250, `${sync1.ms.toFixed(1)} ms`);

  // ── 4. History rewrite ────────────────────────────────────────────────────
  step = "4. Rewrite history";
  const before = jj.rev(t1.changeId).commitId;
  // Insert a change before the first agent turn; it and everything after it gets rebased.
  jj.run(["new", "--no-edit", "--insert-before", t1.changeId, "-m", "Add theme tokens"]);
  const after = jj.rev(t1.changeId).commitId;
  check("rebase rewrote the commit hash", before !== after, `${before.slice(0, 8)} → ${after.slice(0, 8)}`);
  check("the turn's change id still resolves to the same diff", jj.diff(t1.changeId).includes("line-clamp-3"));
  check("working copy untouched by the rebase", lh.read(CARD)!.includes("line-clamp-3") && lh.read(CARD)!.includes("<h3"));

  // Another outside edit, so the next sync has to read the anchor's base commit, which the rebase just hid.
  writeFileSync(path.join(root, CARD), lh.read(CARD)!.replace(`<article className=`, `<article data-testid="card" className=`));
  lh.syncFile(CARD);
  const a1b = store.anchorsForThread("th-clamp")[0]!;
  check("anchors still resolve after the rewrite", a1b.nodeId === findNode(lh.read(CARD)!, CARD, "p", "text-body"), `${a1b.status} @ ${a1b.nodeId}`);

  // ── 5. Deleted layer → Orphaned tray → re-attached ────────────────────────
  step = "5. Delete and re-attach";
  const date = findNode(lh.read(CARD)!, CARD, "span", "ml-auto");
  lh.agentTurn({
    threadId: "th-date", title: "Align the date", prompt: "Make the date tabular.", summary: "Use tabular numbers for date",
    file: CARD, ops: [{ op: "setClasses", id: date, add: ["tabular-nums"] }],
  });
  writeFileSync(path.join(root, CARD), lh.read(CARD)!.replace(/\n\s*<span className="ml-auto tabular-nums">.*<\/span>/, ""));
  lh.syncFile(CARD);
  const orphan = store.anchorsForThread("th-date")[0]!;
  check("deleting the layer orphans its thread", orphan.status === "orphaned" && orphan.nodeId === null, orphan.status);
  check("orphaned thread shows in the Orphaned tray", store.orphans().some((o) => o.threadId === "th-date"));
  check("the clamp thread didn't jump to a look-alike", store.anchorsForThread("th-clamp")[0]!.status !== "orphaned");
  const meta = findNode(lh.read(CARD)!, CARD, "div", "text-meta");
  lh.reattach(orphan.id, meta);
  check("dropping it on the meta row re-attaches it", store.historyFor(CARD, meta).some((e) => e.thread.id === "th-date"));

  // ── 6. Revert one turn in the middle of history ───────────────────────────
  step = "6. Revert a turn";
  lh.revertTurn(t2.id);
  const hero = lh.read(HERO)!;
  check("reverting the hero turn restores the original headline", hero.includes("Spot good design.") && !hero.includes("text-8xl"));
  check("later work survives the revert", lh.read(CARD)!.includes("line-clamp-3"));
  const heroAnchor = store.anchorsForThread("th-hero")[0]!;
  check("the reverted thread stays on its layer", heroAnchor.nodeId === findNode(hero, HERO, "h1"), `${heroAnchor.status} @ ${heroAnchor.nodeId}`);
  check("its turn is marked reverted", store.turns("th-hero")[0]!.reverted);

  // ── 7. Lose the database, rebuild from jj ─────────────────────────────────
  step = "7. Rebuild from jj";
  const fresh = new ThreadStore();
  const lh2 = new LayerHistory(root, jj, fresh);
  const rebuilt = lh2.rebuildFromJj();
  const captionFinal = findNode(lh.read(CARD)!, CARD, "p", "text-body");
  const recovered = fresh.historyFor(CARD, captionFinal);
  check("threads recovered from change trailers", fresh.threads().some((t) => t.id === "th-clamp") && fresh.threads().some((t) => t.id === "th-date"), `${rebuilt.threads} threads, ${rebuilt.turns} turns`);
  check("the abandoned hero turn isn't resurrected", !fresh.threads().some((t) => t.id === "th-hero"));
  check("caption history rebuilt with both turns", recovered.some((e) => e.thread.id === "th-clamp" && e.turns.length === 2));
  check("Git log carries the trailers too", git(root, ["log", "--all", "--format=%B"]).includes("Workbench-Thread: th-clamp"));

  return { checks, pass: checks.every((c) => c.pass), root, jjVersion };
}

if (import.meta.main) {
  let result: GateResult;
  try {
    result = runGate();
  } catch (err) {
    console.error(`Spike 4 gate crashed: ${(err as Error).message}`);
    process.exit(2);
  }
  const w = Math.max(...result.checks.map((c) => c.claim.length));
  let last = "";
  for (const c of result.checks) {
    if (c.step !== last) {
      console.log(`\n${c.step}`);
      last = c.step;
    }
    console.log(`  ${c.pass ? "PASS" : "FAIL"}  ${c.claim.padEnd(w)}${c.detail ? `  (${c.detail})` : ""}`);
  }
  console.log(`\n${result.jjVersion} · project at ${result.root}`);
  console.log(result.pass ? "\nSpike 4 gate: PASS" : `\nSpike 4 gate: FAIL (${result.checks.filter((c) => !c.pass).length} check(s))`);
  process.exit(result.pass ? 0 : 1);
}
