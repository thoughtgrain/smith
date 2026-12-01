/**
 * Project theme detection for Tailwind v4.
 *
 * tailwind-merge only knows Tailwind's built-in scales. A project class like
 * `text-body` is ambiguous without the theme: is it a font size or a color?
 * Guess wrong and "soften the caption color" deletes the caption's font size.
 * So I read the project's `@theme` blocks and teach tailwind-merge the custom
 * names, the same way Tailwind itself resolves them.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { extendTailwindMerge, twMerge } from "tailwind-merge";

/** tailwind-merge theme scale → custom value names (e.g. color: ["ink", "ink-soft"]). */
export type TailwindTheme = Record<string, string[]>;

/** Tailwind v4 theme variable namespaces and the tailwind-merge scale each one feeds. Longest first. */
const NAMESPACES: [prefix: string, scale: string][] = [
  ["inset-shadow", "inset-shadow"],
  ["drop-shadow", "drop-shadow"],
  ["text-shadow", "text-shadow"],
  ["font-weight", "font-weight"],
  ["perspective", "perspective"],
  ["breakpoint", "breakpoint"],
  ["container", "container"],
  ["tracking", "tracking"],
  ["leading", "leading"],
  ["animate", "animate"],
  ["spacing", "spacing"],
  ["shadow", "shadow"],
  ["radius", "radius"],
  ["aspect", "aspect"],
  ["color", "color"],
  ["text", "text"],
  ["font", "font"],
  ["blur", "blur"],
  ["ease", "ease"],
];

/** Pulls custom theme names out of every `@theme { … }` block in a stylesheet. */
export function parseThemeCss(css: string): TailwindTheme {
  const theme: TailwindTheme = {};
  const blocks = css.matchAll(/@theme\b[^{]*\{([\s\S]*?)\n?\}/g);
  for (const [, body] of blocks) {
    for (const [, name] of (body ?? "").matchAll(/--([a-z0-9-]+)\s*:/gi)) {
      if (!name || name.includes("--")) continue; // --text-body--line-height is a sub-property, not a new size
      const ns = NAMESPACES.find(([prefix]) => name.startsWith(`${prefix}-`));
      if (!ns) continue;
      const value = name.slice(ns[0].length + 1);
      if (!value || value === "*") continue;
      (theme[ns[1]] ??= []).includes(value) || theme[ns[1]]!.push(value);
    }
  }
  return theme;
}

export function mergeThemes(...themes: TailwindTheme[]): TailwindTheme {
  const out: TailwindTheme = {};
  for (const t of themes) for (const [k, v] of Object.entries(t)) out[k] = [...new Set([...(out[k] ?? []), ...v])];
  return out;
}

export type ClassMerge = (classes: string) => string;

/** A tailwind-merge that knows the project's custom scales. No theme → stock tailwind-merge. */
export function createClassMerge(theme?: TailwindTheme): ClassMerge {
  if (!theme || Object.keys(theme).length === 0) return twMerge;
  // tailwind-merge's theme keys are typed as a fixed union; the scales above are all members of it.
  return extendTailwindMerge({ extend: { theme: theme as never } });
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".jj", "dist", "build", ".next", "out", "coverage"]);

/**
 * Finds and parses every stylesheet with an `@theme` block, up to `maxDepth`
 * levels under the project root. Bounded so a huge repo can't stall the sidecar.
 */
export function loadProjectTheme(root: string, maxDepth = 5, maxFiles = 400): { theme: TailwindTheme; files: string[] } {
  const found: string[] = [];
  let scanned = 0;
  const visit = (dir: string, depth: number) => {
    if (depth > maxDepth || scanned >= maxFiles) return;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
      const abs = path.join(dir, name);
      let st;
      try {
        st = statSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) visit(abs, depth + 1);
      else if (name.endsWith(".css") && ++scanned <= maxFiles) {
        const css = readFileSync(abs, "utf8");
        if (css.includes("@theme")) found.push(abs);
      }
    }
  };
  visit(root, 0);
  const theme = mergeThemes(...found.map((f) => parseThemeCss(readFileSync(f, "utf8"))));
  return { theme, files: found.map((f) => path.relative(root, f)) };
}
