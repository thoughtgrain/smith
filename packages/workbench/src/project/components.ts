/**
 * Where a component is defined, so an edit can be made to the component itself rather than one
 * instance of it. The inspector's choice for a component instance (docs/workbench/plan.md →
 * The code bridge): changes there go to this instance's call site; "Edit the component" opens the
 * file that defines it, with the component's root layer selected, so a change reaches every use.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseJsx } from '../adapters/react-jsx/parse'
import { enclosingName } from '../render/html'
import { frameRoots } from './document'

export interface ComponentDefinition {
  name: string
  file: string
  line: number
  /** The layer the component renders at its root */
  rootId: string
}

const NAME = /^[A-Z][A-Za-z0-9_]*$/

/**
 * Searches the project's canvas files for the one that defines `name` (a function or const whose
 * JSX root is named so). Files that don't mention the name aren't parsed. Null when none does,
 * as with a component from a library.
 */
export async function findComponent(root: string, files: readonly string[], name: string): Promise<ComponentDefinition | null> {
  const bare = name.split('.').pop() ?? name
  if (!NAME.test(bare)) return null
  const declares = new RegExp(`(function\\s+${bare}\\b|(const|let)\\s+${bare}\\s*[=:])`)
  for (const file of files) {
    let source: string
    try {
      source = await readFile(path.join(root, file), 'utf8')
    } catch {
      continue
    }
    if (!declares.test(source)) continue
    let parsed
    try {
      parsed = parseJsx(source, file)
    } catch {
      continue
    }
    for (const r of frameRoots(parsed.roots)) {
      if (enclosingName(source, r.sourceRef.start) === bare) return { name: bare, file, line: r.sourceRef.line, rootId: r.id }
    }
  }
  return null
}
