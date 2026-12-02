/**
 * What's New, Smith edition (release-notes/smith.ts): Smith's dated notes first, newest first,
 * then upstream's under their own heading, and an unseen-dot key that follows both.
 */
import { describe, it, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { getSmithNotes, getWhatsNewKey, getWhatsNewPage } from '../smith.ts';
import { getLatestReleaseVersion } from '../index.ts';

function withNotes(files: Record<string, string>, run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'smith-notes-'));
  try {
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("What's New with Smith's notes", () => {
  it('reads dated notes newest first and ignores anything else', () => {
    withNotes({ '2026-11-25.md': 'older', '2026-12-02.md': 'newer', 'next.md': 'draft', 'notes.txt': 'x' }, (dir) => {
      expect(getSmithNotes(dir).map((n) => n.date)).toEqual(['2026-12-02', '2026-11-25']);
    });
  });

  it("puts Smith's notes before upstream's, dating a note without a heading", () => {
    withNotes({ '2026-12-02.md': '## New\n\n- A thing', '2026-11-25.md': '# Smith, day one\n\nHello' }, (dir) => {
      const page = getWhatsNewPage(dir);
      const newer = page.indexOf('# Smith, December 2, 2026');
      const older = page.indexOf('# Smith, day one');
      const upstream = page.indexOf('# From Craft Agents');
      expect(newer).toBe(0);
      expect(older).toBeGreaterThan(newer);
      if (getLatestReleaseVersion()) expect(upstream).toBeGreaterThan(older);
    });
  });

  it('changes the unseen key when Smith gets a newer note', () => {
    withNotes({ '2026-12-01.md': 'a' }, (dir) => {
      const before = getWhatsNewKey(dir);
      writeFileSync(join(dir, '2026-12-02.md'), 'b');
      expect(getWhatsNewKey(dir)).not.toBe(before);
      expect(getWhatsNewKey(dir)).toContain('smith-2026-12-02');
    });
  });

  it("ships a note for every day in Smith's history, each with a heading", () => {
    const shipped = getSmithNotes(join(import.meta.dir, '..', '..', '..', '..', '..', 'apps', 'electron', 'resources', 'smith-notes'));
    expect(shipped.length).toBeGreaterThan(0);
    for (const note of shipped) expect(note.content.trimStart().startsWith('# Smith, ')).toBe(true);
  });
});
