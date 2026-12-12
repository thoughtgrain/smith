/**
 * Plans a plain CSS write: each `setDeclaration` finds the layer's own rule (project.ts) and
 * changes one declaration there. When the layer has no rule yet, it gets a new CSS module class:
 * the rule goes in the module next to the component, the className gains `styles.<name>`, and the
 * import is added when the file has none.
 *
 * Nothing touches the disk here. The result is the JSX file's new source and every stylesheet's
 * new text, which document.ts writes together.
 */

import { applyEdits, SidecarError } from '../../edits'
import { locate, parseJsx } from '../../adapters/react-jsx/parse'
import { patchJsx, type PatchOp } from '../../adapters/react-jsx/patch'
import { planDeclaration, planNewRule } from './edit'
import { parseCss, simpleClassRules } from './parse'
import { UNSTYLABLE_MESSAGES, type CssProject, type StyleTarget } from './project'

export interface DeclarationOp {
  op: 'setDeclaration'
  id: string
  /** A CSS property, like `padding` or `--accent` */
  property: string
  /** The value as written (`var(--space-4)`), or null to remove it */
  value: string | null
}

export interface CssWritePlan {
  /** The JSX file's new source (unchanged when no class or import was added) */
  source: string
  /** Stylesheets to write: project-relative path → whole new text */
  sheets: Map<string, string>
  /** Where each change went, for the edit queue's "Written" line */
  targets: StyleTarget[]
}

const PROPERTY = /^(--[\w-]+|-?[a-z][a-z-]*)$/
/** No block or statement breaks in a value: one declaration in, one declaration out */
const SAFE_VALUE = /^[^;{}<>]*$/

export function isDeclarationOp(op: unknown): op is DeclarationOp {
  const o = op as DeclarationOp
  return !!o && o.op === 'setDeclaration' && typeof o.id === 'string' && typeof o.property === 'string'
    && (o.value === null || typeof o.value === 'string')
}

export function planCssWrite(project: CssProject, jsxRel: string, source: string, ops: readonly DeclarationOp[]): CssWritePlan {
  let current = source
  const targets: StyleTarget[] = []
  for (const op of ops) {
    if (!PROPERTY.test(op.property)) throw new SidecarError('INVALID_PARAMS', `${op.property} isn't a CSS property`)
    if (op.value !== null && (!SAFE_VALUE.test(op.value) || !op.value.trim() || op.value.length > 500)) {
      throw new SidecarError('INVALID_PARAMS', `${op.value} isn't a single CSS value`)
    }
    const parsed = parseJsx(current, jsxRel)
    const { ir } = locate(parsed, op.id)
    const state = project.stateOf(ir, jsxRel, parsed.cssModules ?? {}, current)
    const target = state.target
    if (!target) throw new SidecarError('UNSTYLABLE', state.reason ? UNSTYLABLE_MESSAGES[state.reason] : `${op.id} can't be styled here`, { id: op.id })

    const sheet = project.sheet(target.file)
    if (target.exists && sheet) {
      const rule = simpleClassRules(sheet).get(target.className)!
      const edits = planDeclaration(sheet, rule, op.property, op.value)
      if (edits.length) project.stage(target.file, applyEdits(sheet.text, edits))
    } else {
      if (op.value === null) continue
      const text = sheet?.text ?? ''
      project.stage(target.file, applyEdits(text, [planNewRule(parseCss(text), target.className, { [op.property]: op.value })]))
      if (target.attach) {
        const jsxOps: PatchOp[] = []
        if (target.attach.addImport) jsxOps.push({ op: 'addCssModuleImport', binding: target.attach.binding, specifier: target.attach.specifier })
        jsxOps.push({ op: 'addModuleClass', id: op.id, binding: target.attach.binding, name: target.className })
        current = patchJsx(current, jsxRel, jsxOps).source
      }
    }
    targets.push(target)
  }
  return { source: current, sheets: project.staged(), targets }
}
