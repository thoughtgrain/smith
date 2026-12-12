/**
 * The skill list the agent sees every turn, so it can use a skill when the request fits instead of
 * only when I mention one. Names and one-line descriptions only, grouped by folder so each path is
 * written once: the agent reads `<folder>/<slug>/SKILL.md` before following a skill.
 *
 * It lives in the stable context (prompt-builder.ts), so it's part of the cached prefix and costs
 * little after the first turn. Mentions (`[skill:slug]`) work as before and still make reading the
 * file a hard requirement; a skill the agent picks itself is its own call.
 */

import { dirname } from 'path';
import type { LoadedSkill, SkillSource } from './types.ts';

const MAX_SKILLS = 80;
const MAX_DESCRIPTION = 140;

const SOURCE_LABEL: Record<SkillSource, string> = {
  project: 'this project',
  workspace: 'this workspace',
  global: 'mine, in ~/.agents/skills',
  bundled: 'built into Smith',
};
const SOURCE_ORDER: SkillSource[] = ['project', 'workspace', 'global', 'bundled'];

function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > MAX_DESCRIPTION ? `${flat.slice(0, MAX_DESCRIPTION - 1)}…` : flat;
}

export function formatSkillIndex(skills: readonly LoadedSkill[]): string | null {
  if (skills.length === 0) return null;
  const shown = skills.slice(0, MAX_SKILLS);
  const groups = new Map<string, LoadedSkill[]>();
  for (const source of SOURCE_ORDER) {
    for (const skill of shown.filter(s => s.source === source)) {
      const folder = dirname(skill.path);
      const key = `${source}\u0000${folder}`;
      groups.set(key, [...(groups.get(key) ?? []), skill]);
    }
  }
  const lines = [
    '<available_skills>',
    'Skills are short instructions for one kind of job. When a request clearly fits one, read its SKILL.md first, then follow it. Mention which skill you used. Don\'t use one that doesn\'t fit.',
  ];
  for (const [key, list] of groups) {
    const [source, folder] = key.split('\u0000') as [SkillSource, string];
    lines.push('', `${SOURCE_LABEL[source]} (${folder}/<slug>/SKILL.md):`);
    for (const s of [...list].sort((a, b) => a.slug.localeCompare(b.slug))) {
      lines.push(`- ${s.slug}: ${oneLine(s.metadata.description || s.metadata.name)}`);
    }
  }
  if (skills.length > MAX_SKILLS) lines.push('', `(${skills.length - MAX_SKILLS} more not listed; the user can name them.)`);
  lines.push('</available_skills>');
  return lines.join('\n');
}
