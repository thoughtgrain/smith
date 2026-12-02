/**
 * What's New, Smith edition.
 *
 * Upstream's What's New shows Craft Agents' release notes (`resources/release-notes/X.Y.Z.md`,
 * read by `./index.ts`, which stays as upstream has it). Smith's own notes live beside them in
 * `resources/smith-notes/YYYY-MM-DD.md`, one file per day something changed. The page shows
 * Smith's notes first, then upstream's under their own heading, so it's clear which project each
 * change came from.
 *
 * The sidebar's "unseen" dot compares a key with the last one the person saw; the key here
 * changes when either side gets a new note.
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { getBundledAssetsDir } from '../utils/paths.ts';
import { getCombinedReleaseNotes, getLatestReleaseVersion } from './index.ts';

const SMITH_NOTE_FILENAME = /^(\d{4})-(\d{2})-(\d{2})\.md$/;

/** How many of Smith's notes the page shows, newest first. */
const MAX_SMITH_NOTES = 12;

export interface SmithNote {
  /** YYYY-MM-DD, from the file name */
  date: string;
  content: string;
}

function smithNotesDir(): string | undefined {
  return getBundledAssetsDir('smith-notes')
    ?? [join(process.cwd(), 'resources', 'smith-notes')].find((dir) => existsSync(dir));
}

/** Smith's notes, newest first. A missing folder (an old build, a bare server) is an empty list. */
export function getSmithNotes(dir = smithNotesDir()): SmithNote[] {
  if (!dir || !existsSync(dir)) return [];
  let files: string[];
  try {
    files = readdirSync(dir).filter((name) => SMITH_NOTE_FILENAME.test(name));
  } catch {
    return [];
  }
  const notes: SmithNote[] = [];
  for (const name of files) {
    try {
      notes.push({ date: name.replace(/\.md$/, ''), content: readFileSync(join(dir, name), 'utf-8') });
    } catch {
      // An unreadable file is left out rather than failing the page
    }
  }
  // ISO dates sort as text
  return notes.sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_SMITH_NOTES);
}

/** "2026-12-02" → "December 2, 2026", the same in every locale on purpose: notes are written in English. */
function formatDate(date: string): string {
  const match = SMITH_NOTE_FILENAME.exec(`${date}.md`);
  if (!match) return date;
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${months[Number(match[2]) - 1]} ${Number(match[3])}, ${match[1]}`;
}

/** The whole What's New page: Smith's notes, then upstream's. */
export function getWhatsNewPage(dir?: string): string {
  const smith = getSmithNotes(dir).map((note) =>
    // A note may bring its own top heading; otherwise it gets the date
    note.content.trimStart().startsWith('# ') ? note.content.trim() : `# Smith, ${formatDate(note.date)}\n\n${note.content.trim()}`,
  );
  const upstream = getCombinedReleaseNotes();
  const upstreamVersion = getLatestReleaseVersion();
  const parts = [...smith];
  if (upstream.trim()) {
    parts.push(
      `# From Craft Agents\n\nSmith is built on Craft Agents${upstreamVersion ? ` ${upstreamVersion}` : ''}. These are its release notes as Craft wrote them, so they use Craft's names: Craft is Smith and Crafty is Quick Ask. Anything that talks to Craft's servers (updates, sharing, the sign-in relay) is off or behind a switch in Smith.`,
      upstream,
    );
  }
  return parts.join('\n\n---\n\n');
}

/** What the sidebar's "unseen" dot compares: changes when either side has a new note. */
export function getWhatsNewKey(dir?: string): string | undefined {
  const smith = getSmithNotes(dir)[0]?.date;
  const upstream = getLatestReleaseVersion();
  if (!smith && !upstream) return undefined;
  return `smith-${smith ?? 'none'}+${upstream ?? 'none'}`;
}
