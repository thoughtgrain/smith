/**
 * Setting an entity's icon to a Lookout glyph, for the glyph picker (icons:set).
 *
 * The picker only ever writes `glyph:<name>` or clears the icon, so this module doesn't take
 * emoji or URLs: those still work when they're already in a config, they just can't be picked.
 * Clearing removes the field, which brings back whatever the entity had underneath (an
 * auto-discovered icon file, the service favicon, the status's default glyph).
 *
 * Where each icon lives:
 * - Source: `icon` in sources/<slug>/config.json, written through saveSourceConfig (validated)
 * - Status: `icon` on the status in statuses/config.json, through updateStatus
 * - Skill: `icon:` in SKILL.md's front matter. Only that one line changes; the rest of the file
 *   stays byte for byte, so a skill someone wrote by hand doesn't get reformatted
 *
 * Every write lands in the workspace folder, so the config watcher sends the usual
 * sources/statuses/skills changed events and the UI picks it up like any other edit.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isGlyphIcon } from '../utils/icon-constants.ts'

export type IconTargetKind = 'source' | 'skill' | 'status'

export interface IconTarget {
  kind: IconTargetKind
  /** Source slug, skill slug or status id */
  id: string
}

/** Rejects anything but `glyph:<name>` or null, before touching the disk */
export function assertPickableIcon(icon: string | null): void {
  if (icon === null) return
  if (!isGlyphIcon(icon)) throw new Error(`Icon must be glyph:<name> or null, got ${JSON.stringify(icon).slice(0, 60)}`)
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

/**
 * Sets (or with null, removes) one top-level `key: value` line in a Markdown file's front
 * matter, leaving every other byte alone. Adds the line at the end of the block when it's
 * missing, and adds a block when the file has none.
 */
export function setFrontMatterField(text: string, key: string, value: string | null): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const match = FRONT_MATTER.exec(text)
  const line = value === null ? null : `${key}: ${JSON.stringify(value)}`
  if (!match) return line === null ? text : `---${eol}${line}${eol}---${eol}${text}`

  const block = match[1] ?? ''
  const lines = block.split(/\r?\n/)
  const at = lines.findIndex(l => new RegExp(`^${key}:(\\s|$)`).test(l))
  if (at >= 0) {
    // A block value (`icon:` then indented lines) goes with its key
    let end = at + 1
    while (end < lines.length && /^\s+\S/.test(lines[end] ?? '')) end++
    if (line === null) lines.splice(at, end - at)
    else lines.splice(at, end - at, line)
  } else if (line !== null) {
    lines.push(line)
  } else {
    return text
  }
  const start = text.indexOf(block)
  return text.slice(0, start) + lines.join(eol) + text.slice(start + block.length)
}

/**
 * Writes the icon for one source, skill or status in a workspace. Returns the value now stored
 * (null when cleared). Throws when the entity doesn't exist or can't be edited here.
 */
export async function setEntityIcon(workspaceRoot: string, target: IconTarget, icon: string | null): Promise<string | null> {
  assertPickableIcon(icon)

  if (target.kind === 'source') {
    const { loadSourceConfig, saveSourceConfig } = await import('../sources/storage.ts')
    const config = loadSourceConfig(workspaceRoot, target.id)
    if (!config) throw new Error(`Source '${target.id}' not found`)
    if (icon === null) delete config.icon
    else config.icon = icon
    saveSourceConfig(workspaceRoot, config)
    return icon
  }

  if (target.kind === 'status') {
    const { loadStatusConfig, saveStatusConfig } = await import('../statuses/storage.ts')
    const config = loadStatusConfig(workspaceRoot)
    const status = config.statuses.find(s => s.id === target.id)
    if (!status) throw new Error(`Status '${target.id}' not found`)
    // updateStatus can't clear a field (undefined means "unchanged"), so edit the config directly
    if (icon === null) delete status.icon
    else status.icon = icon
    saveStatusConfig(workspaceRoot, config)
    return icon
  }

  // Skill: only workspace skills are this workspace's to edit; project and global ones
  // belong to a repo or to every workspace
  const { getWorkspaceSkillsPath } = await import('../workspaces/storage.ts')
  const file = join(getWorkspaceSkillsPath(workspaceRoot), target.id, 'SKILL.md')
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(target.id) || !existsSync(file)) {
    throw new Error(`Skill '${target.id}' isn't a workspace skill`)
  }
  const before = readFileSync(file, 'utf-8')
  const after = setFrontMatterField(before, 'icon', icon)
  if (after !== before) writeFileSync(file, after, 'utf-8')
  const { invalidateSkillsCache } = await import('../skills/storage.ts')
  invalidateSkillsCache()
  return icon
}
