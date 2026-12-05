/**
 * The inspector for the selected layer. Every Design control says which class it writes, a change
 * previews on the canvas at once, and the edit queue below says what's happening to it in words:
 * Queued, Writing, Written, or why it didn't land. Nothing here waits on the write.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildControls, changeControl, createMerge, currentValue, layerName,
  type ComponentDefinition, type Control, type IRNode, type TailwindTheme, type WorkbenchTurn,
} from '@craft-agent/workbench/canvas'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { EditItem } from './useWorkbench'

interface Props {
  node: IRNode | null
  file: string
  theme: TailwindTheme
  /** The layer's classes as the canvas shows them now, previews included */
  classes: string[]
  onChange: (control: Control, classes: string[], op: import('@craft-agent/workbench/canvas').PatchOp, label: string) => void
  items: EditItem[]
  onDismiss: (key: number) => void
  /** A local edit model is set, so classes built in code can be edited too */
  editModel: boolean
  /** Kept turns tied to this layer ('self') or a layer inside it ('child'), newest first */
  history: { turn: WorkbenchTurn; via: 'self' | 'child' }[]
  onShowTurn: (turnId: string) => void
  /** For a component instance: where it's defined in the project (null: a library's), and opening it */
  component?: { definition: ComponentDefinition | null; open: () => void }
}

const NONE = '__none__'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-subtle px-4 py-3" aria-label={title}>
      <h3 className="mb-2 text-label-sm font-semibold text-secondary">{title}</h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

export function Inspector({ node, file, theme, classes, onChange, items, onDismiss, editModel, history, onShowTurn, component }: Props) {
  const { t } = useTranslation()
  const controls = React.useMemo(() => buildControls(theme), [theme])
  const merge = React.useMemo(() => createMerge(theme), [theme])
  const sections = ['Layout', 'Text', 'Fill', 'Corners'] as const

  const sectionTitle: Record<(typeof sections)[number], string> = {
    Layout: t('workbench.inspector.layout'),
    Text: t('workbench.inspector.text'),
    Fill: t('workbench.inspector.fill'),
    Corners: t('workbench.inspector.corners'),
  }
  const controlLabel = (c: Control) => t(`workbench.control.${c.id}`)

  const computed = node?.classSource === 'expression'
  // Classes built in code go to the edit model, so they're editable only when there is one
  const editable = node && (node.kind === 'element' || node.kind === 'component') && (!computed || editModel)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!node ? (
          <p className="px-4 py-4 text-label text-tertiary">{t('workbench.inspector.nothingSelected')}</p>
        ) : (
          <>
            <div className="border-b border-subtle px-4 py-3">
              <p className="font-mono text-label font-semibold">{layerName(node)}</p>
              <p className="mt-0.5 truncate text-caption text-tertiary">
                {file}:{node.sourceRef.line}
              </p>
            </div>
            {node.kind === 'component' && component && (
              <div className="border-b border-subtle px-4 py-3">
                <p className="text-caption text-secondary">
                  {component.definition
                    ? t('workbench.inspector.instanceOnly', { name: node.tag })
                    : t('workbench.inspector.libraryComponent', { name: node.tag })}
                </p>
                {component.definition && (
                  <Button size="sm" variant="secondary" className="mt-2" onClick={component.open}>
                    {t('workbench.inspector.editComponent', { name: node.tag })}
                  </Button>
                )}
                {component.definition && (
                  <p className="mt-1 font-mono text-label-sm text-tertiary">{component.definition.file}:{component.definition.line}</p>
                )}
              </div>
            )}
            {editable && computed && (
              <p className="border-b border-subtle px-4 py-3 text-caption text-secondary">{t('workbench.inspector.computedByModel')}</p>
            )}
            {!editable && (
              <p className="border-b border-subtle px-4 py-3 text-caption text-secondary">
                {node.classSource === 'expression' ? t('workbench.inspector.computedClasses') : t('workbench.inspector.notEditable')}
              </p>
            )}
            {editable && sections.map(section => {
              const list = controls.filter(c => c.section === section && (!c.appliesTo || c.appliesTo(classes)))
              if (list.length === 0) return null
              return (
                <Section key={section} title={sectionTitle[section]}>
                  {list.map(control => {
                    const value = currentValue(control, classes)
                    const id = `wb-control-${control.id}`
                    const known = control.options.some(o => o.value === value)
                    return (
                      <div key={control.id} className="grid grid-cols-[96px_1fr] items-center gap-2">
                        <label htmlFor={id} className="text-label text-secondary">{controlLabel(control)}</label>
                        <div className="flex min-w-0 items-center gap-2">
                          <Select
                            value={value || NONE}
                            onValueChange={next => {
                              const change = changeControl(control, node.id, classes, next === NONE ? '' : next, merge)
                              if (!change) return
                              const label = `${controlLabel(control)} ${value || t('workbench.inspector.unset')} → ${next === NONE ? t('workbench.inspector.unset') : next}`
                              onChange(control, change.classes, change.op, label)
                            }}
                          >
                            <SelectTrigger id={id} className="h-control min-w-0 flex-1 font-mono text-label-sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {!known && value && <SelectItem value={value} className="font-mono">{value}</SelectItem>}
                              {control.options.map(o => (
                                <SelectItem key={o.value || NONE} value={o.value || NONE} className="font-mono">
                                  {o.value || (control.id === 'direction' ? t('workbench.inspector.row') : t('workbench.inspector.unset'))}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )
                  })}
                </Section>
              )
            })}
            <Section title={t('workbench.inspector.classes')}>
              <p className="break-words font-mono text-label-sm text-secondary">{classes.join(' ') || t('workbench.inspector.noClasses')}</p>
            </Section>
            <Section title={t('workbench.history.label')}>
              {history.length === 0 ? (
                <p className="text-caption text-tertiary">{t('workbench.history.noneForLayer')}</p>
              ) : (
                <ul className="-mx-2 flex flex-col">
                  {history.map(({ turn, via }) => (
                    <li key={turn.id}>
                      <button
                        type="button"
                        onClick={() => onShowTurn(turn.id)}
                        className="flex w-full flex-col items-start rounded-sm px-2 py-1 text-left outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus"
                      >
                        <span className={cn('line-clamp-2 text-label', turn.status === 'reverted' && 'text-secondary line-through decoration-tertiary')}>{turn.text}</span>
                        <span className="text-caption text-tertiary">
                          {t(`workbench.turn.status.${turn.status}`)}
                          {via === 'child' && ` · ${t('workbench.history.viaChild')}`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        )}
      </div>

      <section aria-label={t('workbench.queue.label')} className="max-h-[40%] shrink-0 overflow-y-auto border-t border-subtle px-4 py-3">
        <h3 className="mb-2 text-label-sm font-semibold text-secondary">{t('workbench.queue.label')}</h3>
        {items.length === 0 ? (
          <p className="text-caption text-tertiary">{t('workbench.queue.empty')}</p>
        ) : (
          <ol aria-live="polite" className="flex flex-col gap-1.5">
            {[...items].reverse().map(item => (
              <li key={item.key} className="flex items-start gap-2 text-caption">
                <span className={cn(
                  'mt-0.5 shrink-0 rounded-sm px-1.5 py-px text-label-sm font-medium',
                  item.status === 'written' ? 'bg-success-tint text-success' : item.status === 'failed' || item.status === 'conflict' ? 'bg-destructive-tint text-destructive' : 'bg-foreground-5 text-secondary',
                )}>
                  {t(`workbench.queue.${item.status}`)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-label-sm">{item.label}</span>
                  {item.status === 'written' && (
                    <span className="text-tertiary">
                      {t('workbench.queue.lines', { count: Number(item.detail ?? 0) })}
                      {item.model && ` · ${t('workbench.queue.byModel', { model: item.model })}`}
                    </span>
                  )}
                  {item.status === 'conflict' && <span className="text-secondary">{t('workbench.queue.conflictDetail')}</span>}
                  {item.status === 'failed' && <span className="break-words text-secondary">{item.detail}</span>}
                </span>
                {(item.status === 'failed' || item.status === 'conflict') && (
                  <Button size="sm" variant="ghost" onClick={() => onDismiss(item.key)}>{t('workbench.queue.dismiss')}</Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
