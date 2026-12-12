/**
 * Smith: bundled skills (apps/electron/resources/skills/).
 *
 * Checks the loading order (bundled is the lowest source, so anything with the
 * same slug replaces it) and keeps the shipped skills small and well-formed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { loadAllSkills, loadSkillBySlug, invalidateSkillsCache } from '../storage.ts';
import { setBundledSkillsDirForTests } from '../bundled.ts';

const REPO_ROOT = resolve(import.meta.dir, '../../../../..');
const SHIPPED_DIR = join(REPO_ROOT, 'apps/electron/resources/skills');
const GLYPHS_DOC = join(REPO_ROOT, 'apps/electron/resources/docs/glyphs.md');

function writeSkill(dir: string, slug: string, name: string): void {
  mkdirSync(join(dir, slug), { recursive: true });
  writeFileSync(join(dir, slug, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name} skill\n---\n\nBody\n`);
}

let temp: string;
let bundledDir: string;
let workspaceRoot: string;

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'smith-bundled-skills-'));
  bundledDir = join(temp, 'bundled');
  workspaceRoot = join(temp, 'ws');
  mkdirSync(join(workspaceRoot, 'skills'), { recursive: true });
  setBundledSkillsDirForTests(bundledDir);
  invalidateSkillsCache();
});

afterEach(() => {
  setBundledSkillsDirForTests(undefined);
  invalidateSkillsCache();
  rmSync(temp, { recursive: true, force: true });
});

describe('bundled skills loading', () => {
  it('loads bundled skills with source "bundled"', () => {
    writeSkill(bundledDir, 'smith-test-only-pass', 'Bundled pass');
    const skill = loadAllSkills(workspaceRoot).find(s => s.slug === 'smith-test-only-pass');
    expect(skill?.source).toBe('bundled');
    expect(loadSkillBySlug(workspaceRoot, 'smith-test-only-pass')?.source).toBe('bundled');
  });

  it('lets a workspace skill with the same slug replace a bundled one', () => {
    writeSkill(bundledDir, 'smith-test-only-pass', 'Bundled pass');
    writeSkill(join(workspaceRoot, 'skills'), 'smith-test-only-pass', 'My pass');
    const skill = loadAllSkills(workspaceRoot).find(s => s.slug === 'smith-test-only-pass');
    expect(skill?.source).toBe('workspace');
    expect(skill?.metadata.name).toBe('My pass');
    expect(loadSkillBySlug(workspaceRoot, 'smith-test-only-pass')?.source).toBe('workspace');
  });

  it('works without a bundled folder', () => {
    setBundledSkillsDirForTests(null);
    invalidateSkillsCache();
    expect(loadAllSkills(workspaceRoot).some(s => s.source === 'bundled')).toBe(false);
    expect(loadSkillBySlug(workspaceRoot, 'design-polish')).toBeNull();
  });
});

describe('shipped bundled skills', () => {
  const glyphs = readFileSync(GLYPHS_DOC, 'utf8');
  const slugs = readdirSync(SHIPPED_DIR, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);

  it('ships the design, accessibility and writing passes', () => {
    expect(slugs.filter(s => s.startsWith('design-')).length).toBeGreaterThanOrEqual(10);
    expect(slugs.filter(s => s.startsWith('a11y-')).length).toBeGreaterThanOrEqual(13);
    expect(slugs.filter(s => s.startsWith('writing-')).length).toBeGreaterThanOrEqual(9);
  });

  it('every one loads, names an existing glyph and stays small', () => {
    setBundledSkillsDirForTests(SHIPPED_DIR);
    invalidateSkillsCache();
    const loaded = new Map(loadAllSkills(workspaceRoot).filter(s => s.source === 'bundled').map(s => [s.slug, s]));
    for (const slug of slugs) {
      const skill = loaded.get(slug);
      expect(skill, slug).toBeDefined();
      expect(skill!.metadata.description.length, slug).toBeGreaterThan(20);
      const icon = skill!.metadata.icon ?? '';
      expect(icon.startsWith('glyph:'), slug).toBe(true);
      expect(glyphs.includes(`\`${icon.slice('glyph:'.length)}\``), `${slug} ${icon}`).toBe(true);
      // Bite-size: one job each. A skill that outgrows this should be split.
      expect(skill!.content.split('\n').length, slug).toBeLessThanOrEqual(30);
      // Accessibility is built into every skill: the a11y ones are about it, the rest carry a section
      if (!slug.startsWith('a11y-')) expect(skill!.content.includes('## Accessibility'), `${slug} has no Accessibility section`).toBe(true);
    }
  });
});
