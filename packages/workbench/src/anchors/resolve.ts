/**
 * Re-anchoring: finds where a fingerprinted layer lives in a new parse of its file.
 *
 * The rule I care most about: a wrong match is worse than no match. A thread
 * that silently attaches to the wrong layer misleads; a thread that lands in
 * the Orphaned tray just asks to be dropped somewhere. So every fuzzy match
 * needs real evidence and a clear lead over the runner-up.
 */
import type { ParsedFile } from "../adapters/react-jsx/parse";
import { fingerprintOf, walk, type Fingerprint } from "./fingerprint";
import type { LineMap } from "./linemap";

export type Resolution =
  /** Same layer, unchanged. Its path id may have moved. */
  | { status: "exact"; nodeId: string; score: number; fingerprint: Fingerprint }
  /** Same layer, edited (classes, text, props, tag, or wrapping changed). */
  | { status: "moved"; nodeId: string; score: number; fingerprint: Fingerprint; changed: string[] }
  /** Several layers fit about equally well; the user picks. */
  | { status: "ambiguous"; candidates: Candidate[] }
  /** Nothing fits; the thread goes to the Orphaned tray. */
  | { status: "orphaned"; nearest?: Candidate };

export interface Candidate {
  nodeId: string;
  score: number;
}

export interface ResolveOptions {
  /** Old-line → new-line mapping, built from the file as it was when the anchor was last resolved. */
  lineMap?: LineMap;
  /** Precomputed fingerprints of the file; pass one index when resolving many anchors. */
  index?: Fingerprint[];
}

/** Fingerprints every node once, so N anchors cost one walk instead of N. */
export function indexFile(parsed: ParsedFile): Fingerprint[] {
  return walk(parsed).map((w) => fingerprintOf(w, parsed.file));
}

/** Weights sum to 10, so scores read as "out of 10". */
const W = { tag: 1.5, ancestry: 1.5, classes: 2, text: 2, props: 1, position: 2 } as const;
/** Minimum score for a fuzzy match. */
export const MATCH_THRESHOLD = 6.5;
/** Minimum lead over the runner-up before I'll pick one without asking. */
export const MATCH_MARGIN = 1.0;

function jaccard(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}

/** Similarity of two ancestry chains, weighted toward the nearest parents. */
function ancestrySim(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  let i = a.length - 1;
  let j = b.length - 1;
  let matched = 0;
  // Walk up both chains; skipping one level on either side lets a new wrapper div count as a partial match.
  while (i >= 0 && j >= 0) {
    if (a[i] === b[j]) {
      matched++;
      i--;
      j--;
    } else if (j > 0 && a[i] === b[j - 1]) {
      j--;
    } else if (i > 0 && a[i - 1] === b[j]) {
      i--;
    } else {
      i--;
      j--;
    }
  }
  return matched / Math.max(a.length, b.length);
}

function words(s: string): string[] {
  return s.toLowerCase().split(/\W+/).filter(Boolean);
}

interface Scored {
  nodeId: string;
  score: number;
  fp: Fingerprint;
  /** At least one strong, content-level reason to believe this is the same layer. */
  evidence: boolean;
  changed: string[];
}

function score(old: Fingerprint, cand: Fingerprint, lineMap?: LineMap): Scored {
  const changed: string[] = [];
  let total = 0;
  let evidence = false;

  if (cand.tag === old.tag) total += W.tag;
  else changed.push("tag");

  const anc = ancestrySim(old.ancestry, cand.ancestry);
  total += W.ancestry * anc;
  if (anc < 1) changed.push("ancestry");

  const cls = jaccard(old.classes, cand.classes);
  // Two class-less layers prove nothing, so they score neutral and count as no evidence.
  total += W.classes * (old.classes.length || cand.classes.length ? cls : 0.5);
  if (old.classes.length && cls >= 0.5) evidence = true;
  if (cls < 1) changed.push("classes");

  if (old.text || cand.text) {
    const t = old.text === cand.text ? 1 : jaccard(words(old.text), words(cand.text));
    total += W.text * t;
    if (old.text && t >= 0.5) evidence = true;
    if (t < 1) changed.push("text");
  } else {
    total += W.text * 0.5;
  }

  const pk = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => `${k}=${v}`);
  const hasProps = Object.keys(old.props).length || Object.keys(cand.props).length;
  const pr = jaccard(pk(old.props), pk(cand.props));
  total += W.props * (hasProps ? pr : 0.5);
  if (Object.keys(old.props).length && pr >= 0.5) evidence = true;
  if (pr < 1) changed.push("props");

  const mapped = lineMap?.(old.line);
  if (mapped) {
    const d = Math.abs(cand.line - mapped.line);
    total += W.position * Math.exp(-d / 3);
    // A layer that starts on a line diff says is untouched is the same layer.
    if (mapped.exact && d === 0) evidence = true;
  } else {
    // Without a line map, sibling order is a weak hint: enough to nudge, never enough to break a tie alone.
    total += W.position * (cand.siblingIndex === old.siblingIndex ? 0.25 : 0);
  }

  return { nodeId: cand.nodeId, score: Math.round(total * 100) / 100, fp: cand, evidence, changed };
}

const propsKey = (p: Record<string, string>) => JSON.stringify(Object.entries(p).sort(([a], [b]) => a.localeCompare(b)));

function sameContent(a: Fingerprint, b: Fingerprint): boolean {
  return (
    a.kind === b.kind &&
    a.tag === b.tag &&
    a.text === b.text &&
    a.ancestry.join("/") === b.ancestry.join("/") &&
    a.classes.join(" ") === b.classes.join(" ") &&
    propsKey(a.props) === propsKey(b.props)
  );
}

export function resolveAnchor(old: Fingerprint, parsed: ParsedFile, opts: ResolveOptions = {}): Resolution {
  const all = (opts.index ?? indexFile(parsed)).filter((fp) => fp.kind === old.kind);

  // 1. Exact content match. Unique → done; several (identical siblings) → let position decide below.
  const exact = all.filter((fp) => sameContent(old, fp));
  if (exact.length === 1) {
    const fp = exact[0]!;
    return { status: "exact", nodeId: fp.nodeId, score: 10, fingerprint: fp };
  }

  // 1b. Identical siblings: if the diff says the anchor's line survived untouched,
  //     the copy sitting on its new line is the one. Scores can't separate
  //     look-alikes one line apart, but the diff can.
  if (exact.length > 1) {
    const mapped = opts.lineMap?.(old.line);
    const onLine = mapped?.exact ? exact.filter((fp) => fp.line === mapped.line) : [];
    if (onLine.length === 1) {
      const fp = onLine[0]!;
      return { status: "exact", nodeId: fp.nodeId, score: 10, fingerprint: fp };
    }
  }

  // 2. Score everything of the same kind.
  const pool = exact.length > 1 ? exact : all;
  const ranked = pool.map((fp) => score(old, fp, opts.lineMap)).sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  if (!best) return { status: "orphaned" };

  const nearest = { nodeId: best.nodeId, score: best.score };
  if (best.score < MATCH_THRESHOLD || !best.evidence) return { status: "orphaned", nearest };

  if (second && best.score - second.score < MATCH_MARGIN) {
    return {
      status: "ambiguous",
      candidates: ranked.filter((r) => best.score - r.score < MATCH_MARGIN).map((r) => ({ nodeId: r.nodeId, score: r.score })),
    };
  }

  if (exact.length > 1) return { status: "exact", nodeId: best.nodeId, score: 10, fingerprint: best.fp };
  return { status: "moved", nodeId: best.nodeId, score: best.score, fingerprint: best.fp, changed: best.changed };
}
