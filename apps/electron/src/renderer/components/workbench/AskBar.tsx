/**
 * The ask bar, under the canvas. What I type goes to the agent model as a chat in the project's
 * folder, about the scope picked here: the selected layer, the open page, or the whole project.
 * The turn's changes come back as a proposal above the bar to keep or skip.
 *
 * The scope is a radio group of real radio inputs, so it reads and moves like one with a keyboard
 * and VoiceOver. ⌘Return (Ctrl+Return) asks; Return alone makes a new line, since asks can be long.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { layerName, type AskScope, type IRNode, type WorkbenchAskResult } from '@craft-agent/workbench/canvas'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type ScopeKind = AskScope['kind']

interface Props {
  file: string | null
  node: IRNode | null
  /** A turn is running or being checked for this project */
  busy: boolean
  onAsk: (scope: AskScope, text: string) => Promise<WorkbenchAskResult>
}

export function AskBar({ file, node, busy, onAsk }: Props) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [text, setText] = React.useState('')
  /** The scope the selection suggests: the layer, else the open page, else the project */
  const suggested: ScopeKind = node && file ? 'layer' : file ? 'page' : 'project'
  const [kind, setKind] = React.useState<ScopeKind>(suggested)
  /** Set once I pick a scope myself; until then the scope follows the selection */
  const [picked, setPicked] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [problem, setProblem] = React.useState<{ message: string; settings: boolean } | null>(null)
  const id = React.useId()

  // Follow the selection until I pick; picking a new layer always scopes to it again
  React.useEffect(() => { if (!picked) setKind(suggested) }, [picked, suggested])
  const nodeId = node?.id ?? null
  React.useEffect(() => { if (nodeId) { setKind('layer'); setPicked(false) } }, [nodeId])
  // A scope that's gone (no layer, no file) falls back
  React.useEffect(() => {
    if ((kind === 'layer' && !(node && file)) || (kind === 'page' && !file)) setKind(suggested)
  }, [kind, node, file, suggested])

  const scope: AskScope | null = kind === 'layer' && node && file
    ? { kind: 'layer', file, layerId: node.id }
    : kind === 'page' && file ? { kind: 'page', file } : kind === 'project' ? { kind: 'project' } : null

  const canAsk = Boolean(scope && text.trim() && !busy && !sending)

  const submit = async () => {
    if (!scope || !canAsk) return
    setSending(true)
    setProblem(null)
    try {
      const result = await onAsk(scope, text)
      if (result.ok) setText('')
      else setProblem({ message: result.message, settings: result.reason === 'noAgentModel' })
    } catch (err) {
      setProblem({ message: err instanceof Error ? err.message : String(err), settings: false })
    } finally {
      setSending(false)
    }
  }

  const options: { kind: ScopeKind; label: string; disabled: boolean }[] = [
    { kind: 'layer', label: node ? t('workbench.ask.scopeLayerNamed', { name: layerName(node) }) : t('workbench.ask.scopeLayer'), disabled: !node || !file },
    { kind: 'page', label: t('workbench.ask.scopePage'), disabled: !file },
    { kind: 'project', label: t('workbench.ask.scopeProject'), disabled: false },
  ]

  return (
    <form
      className="shrink-0 border-t border-subtle bg-background px-3 pb-3 pt-2"
      aria-label={t('workbench.ask.label')}
      onSubmit={e => { e.preventDefault(); void submit() }}
    >
      <fieldset className="mb-1.5 flex flex-wrap items-center gap-1">
        <legend className="mr-1.5 float-left text-label-sm text-secondary">{t('workbench.ask.scope')}</legend>
        {options.map(o => (
          <label
            key={o.kind}
            className={cn(
              'relative flex h-control-sm max-w-[16rem] items-center rounded-sm px-2 text-label-sm',
              'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus',
              o.disabled ? 'text-tertiary' : 'cursor-pointer',
              kind === o.kind && !o.disabled ? 'bg-fill-selected font-medium text-foreground' : !o.disabled && 'text-secondary hover:bg-fill-hover',
            )}
          >
            <input
              type="radio"
              name={`${id}-scope`}
              value={o.kind}
              checked={kind === o.kind}
              disabled={o.disabled}
              onChange={() => { setKind(o.kind); setPicked(true) }}
              className="sr-only"
            />
            <span className="truncate">{o.label}</span>
          </label>
        ))}
      </fieldset>

      <div className="flex items-end gap-2">
        <label htmlFor={`${id}-text`} className="sr-only">{t('workbench.ask.label')}</label>
        <textarea
          id={`${id}-text`}
          rows={2}
          maxLength={4000}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit() }
          }}
          aria-describedby={`${id}-hint`}
          placeholder={t('workbench.ask.placeholder')}
          className="min-h-[2.75rem] flex-1 resize-y rounded-md bg-fill-hover px-2.5 py-2 text-label text-foreground outline-none placeholder:text-tertiary focus-visible:ring-2 focus-visible:ring-focus"
        />
        <Button type="submit" size="sm" disabled={!canAsk}>
          <Glyph name="send" className="size-3.5" /> {sending ? t('workbench.ask.sending') : t('workbench.ask.send')}
        </Button>
      </div>
      <p id={`${id}-hint`} className="mt-1 text-caption text-tertiary">
        {busy ? t('workbench.ask.busy') : t('workbench.ask.hint')}
      </p>
      {problem && (
        <div role="alert" className="mt-1.5 flex items-start gap-2 rounded-md bg-destructive-tint px-2.5 py-2 text-caption text-foreground">
          <Glyph name="warning" className="mt-px size-3.5 shrink-0 text-destructive" />
          <span className="flex-1">{problem.message}</span>
          {problem.settings && (
            <Button type="button" size="sm" variant="ghost" onClick={() => navigate(routes.view.settings('workbench'))}>
              {t('settings.workbench.title')}
            </Button>
          )}
        </div>
      )}
    </form>
  )
}
