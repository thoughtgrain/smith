/**
 * The inspector for the selected layer. Its Design controls come from the project's styling
 * adapter: in a plain CSS project each one is a declaration in the layer's own rule, and the Rule
 * section says which rule and file that is; in a Tailwind project each one is a class. A change
 * previews on the canvas at once, and the edit queue below says what's happening to it in words:
 * Queued, Writing, Written, or why it didn't land. Nothing here waits on the write.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildControls, buildCssControls, changeControl, changeCssControl, createMerge, cssValue, currentValue, layerName,
  type ComponentDefinition, type Control, type CssControl, type CssToken, type DeclarationOp, type IRNode,
  type NodeCssState, type PatchOp, type StylingKind, type TailwindTheme, type WorkbenchTurn,
} from '@craft-agent/workbench/canvas'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { EditItem } from './useWorkbench'

interface Props {
  node: IRNode | null
  file: string
  styling: StylingKind
  /** Tailwind: the project's theme names */
  theme: TailwindTheme
  /** Tailwind: the layer's classes as the canvas shows them now, previews included */
  classes: string[]
  onChange: (control: Control, classes: string[], op: PatchOp, label: string) => void
  /** Plain CSS: the project's custom properties */
  tokens: CssToken[]
  /** Plain CSS: the layer's own rule, as read from disk */
  cssState?: NodeCssState
  /** Plain CSS: the rule's declarations as the canvas shows them now, previews included */
  declarations: Record<string, string>
  onCssChange: (control: CssControl, property: string, value: string, op: DeclarationOp, label: string) => void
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

interface RowProps {
  id: string
  label: string
  value: string
  options: { value: string; label: string }[]
  unsetLabel: string
  onChange: (next: string) => void
}

/** One Design control: a label and a select of values, showing an unknown current value as written */
function ControlRow({ id, label, value, options, unsetLabel, onChange }: RowProps) {
  const known = options.some(o => o.value === value)
  return (
    <div className="grid grid-cols-[96px_1fr] items-center gap-2">
      <label htmlFor={id} className="text-label text-secondary">{label}</label>
      <div className="flex min-w-0 items-center gap-2">
        <Select value={value || NONE} onValueChange={next => onChange(next === NONE ? '' : next)}>
          <SelectTrigger id={id} className="h-control min-w-0 flex-1 font-mono text-label-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {!known && value && <SelectItem value={value} className="font-mono">{value}</SelectItem>}
            {options.map(o => (
              <SelectItem key={o.value || NONE} value={o.value || NONE} className="font-mono">
                {o.value ? o.label : unsetLabel}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-subtle px-4 py-3" aria-label={title}>
      <h3 className="mb-2 text-label-sm font-semibold text-secondary">{title}</h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

export function Inspector({
  node, file, styling, theme, classes, onChange, tokens, cssState, declarations, onCssChange,
  items, onDismiss, editModel, history, onShowTurn, component,
}: Props) {
  const { t } = useTranslation()
  const controls = React.useMemo(() => buildControls(theme), [theme])
  const cssControls = React.useMemo(() => buildCssControls(tokens), [tokens])
  const merge = React.useMemo(() => createMerge(theme), [theme])
  const sections = ['Layout', 'Text', 'Fill', 'Corners'] as const
  const css = styling === 'css'

  const sectionTitle: Record<(typeof sections)[number], string> = {
    Layout: t('workbench.inspector.layout'),
    Text: t('workbench.inspector.text'),
    Fill: t('workbench.inspector.fill'),
    Corners: t('workbench.inspector.corners'),
  }
  const controlLabel = (c: { id: string }) => t(`workbench.control.${c.id}`)
  const unsetLabel = (c: { id: string }) => (c.id === 'direction' ? t('workbench.inspector.row') : t('workbench.inspector.unset'))
  const changeLabel = (c: { id: string }, from: string, to: string) =>
    `${controlLabel(c)} ${from || t('workbench.inspector.unset')} → ${to || t('workbench.inspector.unset')}`

  const computed = node?.classSource === 'expression'
  // Tailwind: classes built in code go to the edit model, so they're editable only when there is one
  const editable = css
    ? !!node && node.kind === 'element' && !!cssState?.target
    : node && (node.kind === 'element' || node.kind === 'component') && (!computed || editModel)
  const target = cssState?.target ?? null
  const selector = target ? `.${target.className}` : ''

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
                    ? t(css ? 'workbench.inspector.componentStyles' : 'workbench.inspector.instanceOnly', { name: node.tag })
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
            {!css && editable && computed && (
              <p className="border-b border-subtle px-4 py-3 text-caption text-secondary">{t('workbench.inspector.computedByModel')}</p>
            )}
            {!css && !editable && (
              <p className="border-b border-subtle px-4 py-3 text-caption text-secondary">
                {node.classSource === 'expression' ? t('workbench.inspector.computedClasses') : t('workbench.inspector.notEditable')}
              </p>
            )}
            {css && !editable && node.kind !== 'component' && cssState?.reason && (
              <p className="border-b border-subtle px-4 py-3 text-caption text-secondary">{t(`workbench.inspector.unstylable.${cssState.reason}`)}</p>
            )}
            {editable && sections.map(section => {
              if (css) {
                const list = cssControls.filter(c => c.section === section && (!c.appliesTo || c.appliesTo(declarations)))
                if (list.length === 0) return null
                return (
                  <Section key={section} title={sectionTitle[section]}>
                    {list.map(control => {
                      const value = cssValue(control, declarations)
                      return (
                        <ControlRow
                          key={control.id}
                          id={`wb-control-${control.id}`}
                          label={controlLabel(control)}
                          value={value}
                          options={control.options}
                          unsetLabel={unsetLabel(control)}
                          onChange={next => {
                            const change = changeCssControl(control, node.id, cssState && { ...cssState, declarations }, next)
                            if (change) onCssChange(control, change.property, change.value, change.op, changeLabel(control, value, next))
                          }}
                        />
                      )
                    })}
                  </Section>
                )
              }
              const list = controls.filter(c => c.section === section && (!c.appliesTo || c.appliesTo(classes)))
              if (list.length === 0) return null
              return (
                <Section key={section} title={sectionTitle[section]}>
                  {list.map(control => {
                    const value = currentValue(control, classes)
                    return (
                      <ControlRow
                        key={control.id}
                        id={`wb-control-${control.id}`}
                        label={controlLabel(control)}
                        value={value}
                        options={control.options.map(o => ({ value: o.value, label: o.value }))}
                        unsetLabel={unsetLabel(control)}
                        onChange={next => {
                          const change = changeControl(control, node.id, classes, next, merge)
                          if (change) onChange(control, change.classes, change.op, changeLabel(control, value, next))
                        }}
                      />
                    )
                  })}
                </Section>
              )
            })}
            {css ? (
              target && (
                <Section title={t('workbench.inspector.rule')}>
                  <p className="break-words font-mono text-label-sm">
                    {selector}
                    <span className="text-tertiary"> · {target.file}{target.line ? `:${target.line}` : ''}</span>
                  </p>
                  {!target.exists && (
                    <p className="text-caption text-secondary">{t('workbench.inspector.ruleNew', { selector, file: target.file })}</p>
                  )}
                  {target.shared && (
                    <p className="text-caption text-secondary">{t('workbench.inspector.ruleShared', { selector })}</p>
                  )}
                </Section>
              )
            ) : (
              <Section title={t('workbench.inspector.classes')}>
                <p className="break-words font-mono text-label-sm text-secondary">{classes.join(' ') || t('workbench.inspector.noClasses')}</p>
              </Section>
            )}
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
