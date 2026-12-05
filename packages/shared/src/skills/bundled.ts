/**
 * Smith: bundled skills.
 *
 * Small single-purpose skills that ship inside the app (design, accessibility
 * and writing passes) live in apps/electron/resources/skills/<slug>/SKILL.md.
 * They load as the lowest-priority source, so a global, workspace or project
 * skill with the same slug replaces one. They're read straight from the app
 * bundle and never copied to the user's folders, which keeps them read-only:
 * the UI only offers delete for workspace skills.
 *
 * Kept in its own file so storage.ts (upstream) changes by a few lines only.
 */

import { getBundledAssetsDir } from '../utils/paths.ts';

/** Test seam: override the bundled skills folder (null = none). */
let overrideDir: string | null | undefined;

export function setBundledSkillsDirForTests(dir: string | null | undefined): void {
  overrideDir = dir;
}

/** The folder holding Smith's bundled skills, or undefined when the app has none. */
export function getBundledSkillsDir(): string | undefined {
  if (overrideDir !== undefined) return overrideDir ?? undefined;
  return getBundledAssetsDir('skills');
}
