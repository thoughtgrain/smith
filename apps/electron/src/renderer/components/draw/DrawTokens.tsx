/**
 * Styles and variables in the editor: the bind button beside a field, the style picker on a
 * section, the mode picker for frames and pages, and the Assets panel with the variables editor.
 *
 * All of it edits through packages/draw's tokens module (bindOps, applyStyleOps, setModeOps,
 * setVariablesOps, setStylesOps), which returns the change together with every layer it updates,
 * so each action is one undo step and the canvas never shows a half-applied token.
 *
 * Accessibility: pickers are cmdk lists inside popovers (type to filter, arrows to move, Return to
 * pick); a bound field says which variable it uses in its button's name; the variables editor is a
 * table with a header row, so a screen reader reads each value with its variable and mode.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import {
  SLOT_KIND, VARIABLE_TYPES, aliasWouldLoop, applyStyleOps, bindOps, bindablePaths, exportTokens, findStyle, findVariable,
  importTokens, layersUsing, layersUsingStyle, modeFor, randomId, setModeOps, setStylesOps, setVariablesOps, splitColor, styleFromLayer,
  styleSlots, variableFits,
  type DrawNode, type Style, type StyleRefs, type Variable, type VariableCollection, type VariableType, type VariableValue,
} from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { ColorPicker } from '@/components/ui/color-picker'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RenameDialog } from '@/components/ui/rename-dialog'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { DrawingEditor } from './useDrawingEditor'

/**
 * Asks for a name in Smith's own dialog (Electron has no prompt()). Returns the ask function and
 * the dialog to render; the promise resolves with the name, or null when cancelled.
 */
function useAskName(): [(title: string, initial: string) => Promise<string | null>, React.ReactNode] {
  const [state, setState] = React.useState<{ title: string; value: string; resolve: (v: string | null) => void } | null>(null)
  const ask = React.useCallback((title: string, initial: string) => new Promise<string | null>(resolve => setState({ title, value: initial, resolve })), [])
  const close = (value: string | null) => { state?.resolve(value); setState(null) }
  const dialog = (
    <RenameDialog
      open={!!state}
      onOpenChange={open => { if (!open) close(null) }}
      title={state?.title ?? ''}
      value={state?.value ?? ''}
      onValueChange={value => setState(s => (s ? { ...s, value } : s))}
      onSubmit={() => close(state?.value.trim() ? state.value.trim().slice(0, 200) : null)}
    />
  )
  return [ask, dialog]
}

const SELECT = 'h-control min-w-0 rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus'

/** A small square of a variable's colour, or a type mark, beside its name */
function VarMark({ doc, v, nodeId }: { doc: DrawingEditor['doc']; v: Variable; nodeId?: string }) {
  if (v.type === 'color') {
    const found = findVariable(doc, v.id)
    // The value this layer sees: its own mode for the collection, following aliases in theirs
    let value = found ? v.values[nodeId ? modeFor(doc, nodeId, found.collection) : found.collection.modes[0]!.id] : undefined
    // Follow aliases for the swatch
    for (let i = 0; value && typeof value === 'object' && i < 20; i++) {
      const next = findVariable(doc, value.alias)
      value = next ? next.variable.values[nodeId ? modeFor(doc, nodeId, next.collection) : next.collection.modes[0]!.id] : undefined
    }
    const c = typeof value === 'string' ? splitColor(value) : { color: '#ffffff', opacity: 1 }
    return <span aria-hidden="true" className="size-3.5 shrink-0 rounded-sm border border-subtle" style={{ background: c.color, opacity: c.opacity }} />
  }
  const mark = { number: '#', string: 'T', boolean: '◐', color: '' }[v.type]
  return <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center font-mono text-caption text-tertiary">{mark}</span>
}

/**
 * The bind button beside a bindable field. Unbound: a small button that opens a filtered list of
 * variables that fit the property. Bound: a chip with the variable's name and a detach button.
 */
export function BindButton({ editor, nodes, path, label }: { editor: DrawingEditor; nodes: DrawNode[]; path: string; label: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  const first = nodes[0]
  if (!first) return null
  const spec = bindablePaths(first)[path]
  if (!spec) return null
  const boundIds = new Set(nodes.map(n => n.bindings?.[path]))
  const boundId = boundIds.size === 1 ? [...boundIds][0] : undefined
  const bound = boundId ? findVariable(editor.doc, boundId) : undefined
  const collections = (editor.doc.variables ?? [])
    .map(c => ({ c, vars: c.variables.filter(v => variableFits(v, spec)) }))
    .filter(x => x.vars.length)
  const bind = (id: string | null) => {
    if (editor.commit(bindOps(editor.doc, nodes.map(n => n.id), path, id), t(id ? 'draw.action.bind' : 'draw.action.unbind'))) {
      editor.announce(id ? t('draw.tokens.bound', { name: label, variable: findVariable(editor.doc, id)?.variable.name ?? '' }) : t('draw.tokens.unbound', { name: label }))
    }
    setOpen(false)
  }

  if (bound) {
    return (
      <span className="inline-flex min-w-0 max-w-full items-center gap-0.5 rounded-md border border-focus bg-fill-selected pl-1.5 text-label-sm">
        <VarMark doc={editor.doc} v={bound.variable} nodeId={first.id} />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="min-w-0 truncate px-1 py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
              aria-label={t('draw.tokens.boundTo', { name: label, variable: bound.variable.name })} title={bound.variable.name}>
              {bound.variable.name.split('/').pop()}
            </button>
          </PopoverTrigger>
          <VariableList collections={collections} doc={editor.doc} nodeId={first.id} onPick={bind} label={label} />
        </Popover>
        <Button type="button" variant="ghost" size="sm" className="size-6 shrink-0 p-0" aria-label={t('draw.tokens.detach', { name: label })} title={t('draw.tokens.detachShort')} onClick={() => bind(null)}>
          <Glyph name="unlink" className="size-3.5" />
        </Button>
      </span>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="size-6 shrink-0 p-0" aria-label={t('draw.tokens.bind', { name: label })} title={t('draw.tokens.bindShort')}>
          <Glyph name="knob" className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <VariableList collections={collections} doc={editor.doc} nodeId={first.id} onPick={bind} label={label} />
    </Popover>
  )
}

function VariableList({ collections, doc, nodeId, onPick, label }: {
  collections: { c: VariableCollection; vars: Variable[] }[]
  doc: DrawingEditor['doc']
  nodeId: string
  onPick: (id: string) => void
  label: string
}) {
  const { t } = useTranslation()
  return (
    <PopoverContent align="end" className="w-72 p-0">
      <Command label={t('draw.tokens.pickFor', { name: label })}>
        <CommandInput placeholder={t('draw.tokens.search')} />
        <CommandList className="max-h-72">
          <CommandEmpty>{collections.length ? t('draw.tokens.noMatch') : t('draw.tokens.noneFit')}</CommandEmpty>
          {collections.map(({ c, vars }) => (
            <CommandGroup key={c.id} heading={c.name}>
              {vars.map(v => (
                <CommandItem key={v.id} value={`${c.name} ${v.name}`} onSelect={() => onPick(v.id)} className="gap-2">
                  <VarMark doc={doc} v={v} nodeId={nodeId} />
                  <span className="min-w-0 flex-1 truncate">{v.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </PopoverContent>
  )
}

/** A style's little preview: its paint, its type at a glance, its effect, or its grid */
function StylePreview({ style }: { style: Style }) {
  if (style.type === 'paint') {
    const p = style.paints[style.paints.length - 1]
    const bg = !p ? 'transparent' : p.type === 'solid' ? p.color : p.type === 'pattern' ? p.color : p.type === 'mesh' ? p.points[0]!.color : p.stops[0]!.color
    return <span aria-hidden="true" className="size-4 shrink-0 rounded-sm border border-subtle" style={{ background: bg }} />
  }
  const g = { text: 'text', effect: 'layers', grid: 'grid' }[style.type] as 'text' | 'layers' | 'grid'
  return <Glyph name={g} className="size-4 shrink-0 text-tertiary" />
}

/**
 * The style control in a section header: apply a style, or (when one is applied) its name with
 * detach, plus "create style from this" for the selected layer.
 */
export function StylePicker({ editor, nodes, slot }: { editor: DrawingEditor; nodes: DrawNode[]; slot: keyof StyleRefs }) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  const [askName, nameDialog] = useAskName()
  const first = nodes[0]
  if (!first || !styleSlots(first).includes(slot)) return null
  const kind = SLOT_KIND[slot]
  const styles = (editor.doc.styles ?? []).filter(s => s.type === kind)
  const refs = new Set(nodes.map(n => n.styleRefs?.[slot]))
  const current = refs.size === 1 && [...refs][0] ? findStyle(editor.doc, [...refs][0]!) : undefined
  const slotName = t(`draw.tokens.slot.${slot}`)
  const apply = (id: string | null) => {
    if (editor.commit(applyStyleOps(editor.doc, nodes.map(n => n.id), slot, id), t(id ? 'draw.action.applyStyle' : 'draw.action.detachStyle'))) {
      editor.announce(id ? t('draw.tokens.styleApplied', { name: findStyle(editor.doc, id)?.name ?? '' }) : t('draw.tokens.styleDetached', { slot: slotName }))
    }
    setOpen(false)
  }
  const create = async () => {
    setOpen(false)
    const name = await askName(t('draw.tokens.newStyleName'), first.name)
    if (!name) return
    const style = styleFromLayer(first, slot, randomId(), name)
    if (!style) return
    const doc = editor.doc
    const withStyle = { ...doc, styles: [...(doc.styles ?? []), style] }
    if (editor.commit([...setStylesOps(doc, withStyle.styles), ...applyStyleOps(withStyle, nodes.map(n => n.id), slot, style.id)], t('draw.action.createStyle'))) {
      editor.announce(t('draw.tokens.styleCreated', { name: style.name }))
    }
    setOpen(false)
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-0.5">
      {current && (
        <span className="inline-flex min-w-0 items-center gap-1 rounded-md border border-focus bg-fill-selected px-1.5 py-0.5 text-label-sm">
          <StylePreview style={current} />
          <span className="min-w-0 truncate" title={current.name}>{current.name.split('/').pop()}</span>
        </span>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="size-6 shrink-0 p-0" aria-label={current ? t('draw.tokens.styleOfChange', { slot: slotName, name: current.name }) : t('draw.tokens.applyStyle', { slot: slotName })} title={t('draw.tokens.styles')}>
            <Glyph name="palette" className="size-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 p-0">
          <Command label={t('draw.tokens.applyStyle', { slot: slotName })}>
            <CommandInput placeholder={t('draw.tokens.searchStyles')} />
            <CommandList className="max-h-72">
              <CommandEmpty>{t('draw.tokens.noStyles')}</CommandEmpty>
              {styles.length > 0 && (
                <CommandGroup heading={t(`draw.tokens.kind.${kind}`)}>
                  {styles.map(s => (
                    <CommandItem key={s.id} value={s.name} onSelect={() => apply(s.id)} className="gap-2">
                      <StylePreview style={s} />
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      {current?.id === s.id && <Glyph name="check" className="size-3.5" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandGroup heading={t('draw.tokens.actions')}>
                <CommandItem value="__create" onSelect={() => void create()} className="gap-2"><Glyph name="plus" className="size-4" />{t('draw.tokens.createStyle', { slot: slotName })}</CommandItem>
                {current && <CommandItem value="__detach" onSelect={() => apply(null)} className="gap-2"><Glyph name="unlink" className="size-4" />{t('draw.tokens.detachStyle')}</CommandItem>}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {nameDialog}
    </span>
  )
}

/** Variable modes for a frame (or the page): one select per collection, Auto inherits */
export function ModesSection({ editor, targetId, inherited }: { editor: DrawingEditor; targetId: string; inherited: boolean }) {
  const { t } = useTranslation()
  const collections = (editor.doc.variables ?? []).filter(c => c.modes.length > 1)
  if (!collections.length) return null
  const node = editor.doc.nodes[targetId]
  const page = node ? undefined : editor.doc.pages.find(p => p.id === targetId)
  const picks = node?.modes ?? page?.modes ?? {}
  return (
    <section aria-label={t('draw.tokens.modes')} className="border-b border-subtle px-4 py-3">
      <h3 className="mb-2 text-label-sm font-semibold text-secondary">{t('draw.tokens.modes')}</h3>
      <div className="flex flex-col gap-1.5">
        {collections.map(c => {
          const effective = modeFor(editor.doc, targetId, c)
          return (
            <div key={c.id} className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
              <span className="truncate text-label text-secondary" title={c.name}>{c.name}</span>
              <select aria-label={t('draw.tokens.modeOf', { name: c.name })} className={cn(SELECT, 'w-full')} value={picks[c.id] ?? ''}
                onChange={e => editor.commit(setModeOps(editor.doc, targetId, c.id, e.target.value || null), t('draw.action.mode'))}>
                {inherited && <option value="">{t('draw.tokens.modeAuto', { mode: c.modes.find(m => m.id === effective)?.name ?? '' })}</option>}
                {!inherited && <option value="">{t('draw.tokens.modeDefault', { mode: c.modes[0]!.name })}</option>}
                {c.modes.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** The left panel's Assets tab: styles by kind, the variable collections, and the editor for them */
export function AssetsPanel({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const [editing, setEditing] = React.useState(false)
  const [askName, nameDialog] = useAskName()
  const styles = editor.doc.styles ?? []
  const collections = editor.doc.variables ?? []
  const renameStyle = async (s: Style) => {
    const name = await askName(t('draw.tokens.renameStyle'), s.name)
    if (!name || name === s.name) return
    editor.commit(setStylesOps(editor.doc, (editor.doc.styles ?? []).map(x => (x.id === s.id ? { ...x, name } : x))), t('draw.action.renameStyle'))
  }
  const deleteStyle = (s: Style) => {
    // Layers keep the look; only the link goes
    const users = layersUsingStyle(editor.doc, s.id)
    const unlink = users.map(id => {
      const n = editor.doc.nodes[id]!
      const refs = Object.fromEntries(Object.entries(n.styleRefs ?? {}).filter(([, v]) => v !== s.id))
      return { type: 'set' as const, id, props: { styleRefs: Object.keys(refs).length ? refs : undefined } }
    })
    if (editor.commit([...setStylesOps(editor.doc, styles.filter(x => x.id !== s.id)), ...unlink], t('draw.action.deleteStyle'))) {
      editor.announce(t('draw.tokens.styleDeleted', { name: s.name, count: users.length }))
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <section aria-labelledby="draw-assets-vars" className="border-b border-subtle px-3 py-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 id="draw-assets-vars" className="text-label-sm font-semibold text-secondary">{t('draw.tokens.variables')}</h3>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Glyph name="knob" className="size-3.5" /> {t('draw.tokens.editVariables')}
          </Button>
        </div>
        {collections.length === 0
          ? <p className="text-caption text-tertiary">{t('draw.tokens.noVariables')}</p>
          : (
            <ul className="flex flex-col gap-1">
              {collections.map(c => (
                <li key={c.id} className="flex items-center justify-between gap-2 text-label">
                  <span className="min-w-0 truncate">{c.name}</span>
                  <span className="shrink-0 text-caption text-tertiary">{t('draw.tokens.collectionSummary', { count: c.variables.length, modes: c.modes.length })}</span>
                </li>
              ))}
            </ul>
          )}
      </section>
      {(['paint', 'text', 'effect', 'grid'] as const).map(kind => {
        const list = styles.filter(s => s.type === kind)
        return (
          <section key={kind} aria-label={t(`draw.tokens.kind.${kind}`)} className="border-b border-subtle px-3 py-3">
            <h3 className="mb-2 text-label-sm font-semibold text-secondary">{t(`draw.tokens.kind.${kind}`)}</h3>
            {list.length === 0
              ? <p className="text-caption text-tertiary">{t('draw.tokens.noStylesYet')}</p>
              : (
                <ul className="flex flex-col">
                  {list.map(s => (
                    <li key={s.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-fill-hover">
                      <StylePreview style={s} />
                      <span className="min-w-0 flex-1 truncate text-label" title={s.description ?? s.name}>{s.name}</span>
                      <span className="text-caption text-tertiary">{layersUsingStyle(editor.doc, s.id).length}</span>
                      <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.tokens.renameStyleNamed', { name: s.name })} title={t('draw.tokens.renameStyle')} onClick={() => void renameStyle(s)}>
                        <Glyph name="file-edit" className="size-3.5" />
                      </Button>
                      <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.tokens.deleteStyleNamed', { name: s.name })} title={t('draw.tokens.deleteStyle')} onClick={() => deleteStyle(s)}>
                        <Glyph name="trash" className="size-3.5" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
          </section>
        )
      })}
      <p className="px-3 py-3 text-caption text-tertiary">{t('draw.tokens.assetsHint')}</p>
      <VariablesDialog editor={editor} open={editing} onOpenChange={setEditing} />
      {nameDialog}
    </div>
  )
}

const defaultValue = (type: VariableType): VariableValue => (type === 'color' ? '#000000' : type === 'number' ? 0 : type === 'string' ? '' : false)

/**
 * The variables editor: collections down the side, a table of variables with one column per mode.
 * Each cell edits one value, or points it at another variable (an alias). Modes and variables are
 * added, renamed and removed here; tokens import and export one mode at a time as DTCG JSON.
 */
function VariablesDialog({ editor, open, onOpenChange }: { editor: DrawingEditor; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const collections = editor.doc.variables ?? []
  const [selected, setSelected] = React.useState<string | null>(null)
  const current = collections.find(c => c.id === selected) ?? collections[0]
  const fileInput = React.useRef<HTMLInputElement>(null)
  const [importMode, setImportMode] = React.useState<string | null>(null)
  const [askName, nameDialog] = useAskName()

  const save = (next: VariableCollection[], label: string) => editor.commit(setVariablesOps(editor.doc, next), label)
  const update = (c: VariableCollection, label: string) => save(collections.map(x => (x.id === c.id ? c : x)), label)

  const addCollection = async () => {
    const name = await askName(t('draw.tokens.newCollectionName'), t('draw.tokens.collectionN', { n: collections.length + 1 }))
    if (!name) return
    const c: VariableCollection = { id: randomId(), name, modes: [{ id: randomId(), name: t('draw.tokens.modeN', { n: 1 }) }], variables: [] }
    if (save([...collections, c], t('draw.action.addCollection'))) setSelected(c.id)
  }
  const addMode = async (c: VariableCollection) => {
    const name = await askName(t('draw.tokens.newModeName'), t('draw.tokens.modeN', { n: c.modes.length + 1 }))
    if (!name) return
    const id = randomId()
    const first = c.modes[0]!.id
    // A new mode starts as a copy of the first, so nothing goes blank
    update({ ...c, modes: [...c.modes, { id, name }], variables: c.variables.map(v => ({ ...v, values: { ...v.values, [id]: v.values[first]! } })) }, t('draw.action.addMode'))
  }
  const renameMode = async (c: VariableCollection, modeId: string) => {
    const m = c.modes.find(x => x.id === modeId)!
    const name = await askName(t('draw.tokens.renameMode'), m.name)
    if (!name) return
    update({ ...c, modes: c.modes.map(x => (x.id === modeId ? { ...x, name } : x)) }, t('draw.action.renameMode'))
  }
  const removeMode = (c: VariableCollection, modeId: string) => {
    if (c.modes.length < 2) return
    update({ ...c, modes: c.modes.filter(m => m.id !== modeId), variables: c.variables.map(v => { const values = { ...v.values }; delete values[modeId]; return { ...v, values } }) }, t('draw.action.removeMode'))
  }
  const addVariable = (c: VariableCollection, type: VariableType) => {
    const v: Variable = { id: randomId(), name: t('draw.tokens.newVariable', { type: t(`draw.tokens.type.${type}`) }), type, values: Object.fromEntries(c.modes.map(m => [m.id, defaultValue(type)])) }
    update({ ...c, variables: [...c.variables, v] }, t('draw.action.addVariable'))
  }
  const setVar = (c: VariableCollection, v: Variable, label: string) => update({ ...c, variables: c.variables.map(x => (x.id === v.id ? v : x)) }, label)
  const removeVariable = (c: VariableCollection, v: Variable) => {
    const users = layersUsing(editor.doc, v.id)
    const unbind = users.map(id => {
      const n = editor.doc.nodes[id]!
      const b = Object.fromEntries(Object.entries(n.bindings ?? {}).filter(([, x]) => x !== v.id))
      return { type: 'set' as const, id, props: { bindings: Object.keys(b).length ? b : undefined } }
    })
    const next = collections.map(x => (x.id === c.id ? { ...x, variables: x.variables.filter(y => y.id !== v.id) } : x))
    if (editor.commit([...setVariablesOps(editor.doc, next), ...unbind], t('draw.action.removeVariable'))) editor.announce(t('draw.tokens.variableRemoved', { name: v.name, count: users.length }))
  }
  const exportMode = (c: VariableCollection, modeId: string) => {
    const mode = c.modes.find(m => m.id === modeId)!
    const json = JSON.stringify(exportTokens(c, modeId, collections), null, 2)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    a.download = `${c.name}.${mode.name}.tokens.json`.replace(/[^\w.-]+/g, '-')
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const onImport = async (file: File) => {
    if (!current || !importMode) return
    try {
      const result = importTokens(JSON.parse(await file.text()), current, importMode, randomId)
      update({ ...current, variables: result.variables }, t('draw.action.importTokens'))
      toast(t('draw.tokens.imported', { count: result.variables.length }), result.notes.length ? { description: result.notes.slice(0, 4).join('\n') } : undefined)
    } catch (err) {
      toast.error(t('draw.tokens.importFailed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[80vh] max-w-[min(1100px,92vw)] flex-col gap-0 p-0 sm:max-w-[min(1100px,92vw)]">
        <DialogHeader className="border-b border-subtle px-5 py-4">
          <DialogTitle>{t('draw.tokens.variables')}</DialogTitle>
          <DialogDescription>{t('draw.tokens.dialogHint')}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1">
          <nav aria-label={t('draw.tokens.collections')} className="flex w-52 shrink-0 flex-col gap-0.5 border-r border-subtle p-2">
            {collections.map(c => (
              <button key={c.id} type="button" aria-current={current?.id === c.id ? 'true' : undefined} onClick={() => setSelected(c.id)}
                className={cn('rounded-md px-2 py-1.5 text-left text-label outline-none focus-visible:ring-2 focus-visible:ring-focus', current?.id === c.id ? 'bg-fill-selected font-medium' : 'hover:bg-fill-hover')}>
                {c.name}
              </button>
            ))}
            <Button type="button" size="sm" variant="ghost" className="mt-1 justify-start" onClick={() => void addCollection()}><Glyph name="plus" className="size-3.5" /> {t('draw.tokens.addCollection')}</Button>
          </nav>
          {current ? (
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-1.5 border-b border-subtle px-4 py-2">
                <span className="mr-auto text-label font-semibold">{current.name}</span>
                <label className="sr-only" htmlFor="draw-add-var">{t('draw.tokens.addVariable')}</label>
                <select id="draw-add-var" className={SELECT} value="" onChange={e => { if (e.target.value) addVariable(current, e.target.value as VariableType) }}>
                  <option value="">{t('draw.tokens.addVariable')}</option>
                  {VARIABLE_TYPES.map(ty => <option key={ty} value={ty}>{t(`draw.tokens.type.${ty}`)}</option>)}
                </select>
                <Button type="button" size="sm" variant="ghost" onClick={() => void addMode(current)}><Glyph name="plus" className="size-3.5" /> {t('draw.tokens.addMode')}</Button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-label">
                  <thead className="sticky top-0 z-10 bg-background">
                    <tr className="border-b border-subtle text-left">
                      <th scope="col" className="w-64 px-4 py-2 font-medium text-secondary">{t('draw.tokens.name')}</th>
                      {current.modes.map((m, i) => (
                        <th key={m.id} scope="col" className="min-w-48 px-2 py-2 font-medium text-secondary">
                          <span className="inline-flex items-center gap-0.5">
                            <button type="button" className="rounded px-1 outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus" onClick={() => void renameMode(current, m.id)}
                              aria-label={t('draw.tokens.renameModeNamed', { name: m.name })}>{m.name}{i === 0 ? ` (${t('draw.tokens.default')})` : ''}</button>
                            <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.tokens.exportMode', { name: m.name })} title={t('draw.tokens.exportShort')} onClick={() => exportMode(current, m.id)}>
                              <Glyph name="download" className="size-3.5" />
                            </Button>
                            <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.tokens.importMode', { name: m.name })} title={t('draw.tokens.importShort')} onClick={() => { setImportMode(m.id); fileInput.current?.click() }}>
                              <Glyph name="upload" className="size-3.5" />
                            </Button>
                            {current.modes.length > 1 && (
                              <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.tokens.removeMode', { name: m.name })} title={t('draw.inspector.remove')} onClick={() => removeMode(current, m.id)}>
                                <Glyph name="minus" className="size-3.5" />
                              </Button>
                            )}
                          </span>
                        </th>
                      ))}
                      <th scope="col" className="w-10"><span className="sr-only">{t('draw.tokens.actions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.variables.length === 0 && (
                      <tr><td colSpan={current.modes.length + 2} className="px-4 py-6 text-caption text-tertiary">{t('draw.tokens.emptyCollection')}</td></tr>
                    )}
                    {current.variables.map(v => (
                      <tr key={v.id} className="border-b border-subtle align-top">
                        <th scope="row" className="px-4 py-1.5 text-left font-normal">
                          <VariableName v={v} onRename={name => setVar(current, { ...v, name }, t('draw.action.renameVariable'))} />
                          <span className="block text-caption text-tertiary">{t(`draw.tokens.type.${v.type}`)}{layersUsing(editor.doc, v.id).length ? ` · ${t('draw.tokens.usedBy', { count: layersUsing(editor.doc, v.id).length })}` : ''}</span>
                        </th>
                        {current.modes.map(m => (
                          <td key={m.id} className="px-2 py-1.5">
                            <ValueCell editor={editor} v={v} modeName={m.name} value={v.values[m.id]}
                              onChange={(val, label) => setVar(current, { ...v, values: { ...v.values, [m.id]: val } }, label)} />
                          </td>
                        ))}
                        <td className="px-1 py-1.5">
                          <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.tokens.removeVariable', { name: v.name })} title={t('draw.inspector.remove')} onClick={() => removeVariable(current, v)}>
                            <Glyph name="trash" className="size-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <p className="max-w-sm text-label text-secondary">{t('draw.tokens.noVariablesLong')}</p>
              <Button type="button" onClick={() => void addCollection()}><Glyph name="plus" className="size-3.5" /> {t('draw.tokens.addCollection')}</Button>
            </div>
          )}
        </div>
        {nameDialog}
        <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" aria-hidden="true" tabIndex={-1}
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onImport(f) }} />
      </DialogContent>
    </Dialog>
  )
}

function VariableName({ v, onRename }: { v: Variable; onRename: (name: string) => void }) {
  const { t } = useTranslation()
  const [name, setName] = React.useState(v.name)
  React.useEffect(() => setName(v.name), [v.name])
  const commit = () => { const n = name.trim(); if (n && n !== v.name) onRename(n.slice(0, 200)); else setName(v.name) }
  return (
    <Input aria-label={t('draw.tokens.nameOf', { name: v.name })} value={name} onChange={e => setName(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') commit() }} className="h-control font-mono text-label-sm" />
  )
}

/** One variable's value in one mode: an editor for its type, or the variable it's an alias of */
function ValueCell({ editor, v, modeName, value, onChange }: {
  editor: DrawingEditor
  v: Variable
  modeName: string
  value: Variable['values'][string] | undefined
  onChange: (value: Variable['values'][string], label: string) => void
}) {
  const { t } = useTranslation()
  const label = t('draw.tokens.valueOf', { name: v.name, mode: modeName })
  const [text, setText] = React.useState(typeof value === 'object' || value === undefined ? '' : String(value))
  React.useEffect(() => setText(typeof value === 'object' || value === undefined ? '' : String(value)), [value])
  const aliasTargets = (editor.doc.variables ?? []).flatMap(c => c.variables.filter(x => x.type === v.type && x.id !== v.id && !aliasWouldLoop(editor.doc, v.id, x.id)).map(x => ({ c, x })))
  const aliasSelect = (
    <select aria-label={t('draw.tokens.aliasOf', { name: v.name, mode: modeName })} className={cn(SELECT, 'w-9 shrink-0 px-1.5 text-center')} value={typeof value === 'object' ? value.alias : ''}
      title={t('draw.tokens.alias')}
      onChange={e => onChange(e.target.value ? { alias: e.target.value } : defaultValue(v.type), t('draw.action.aliasVariable'))}>
      {/* The closed select only shows an arrow; its name and the options say what it does */}
      <option value="">{typeof value === 'object' ? `→ ${t('draw.tokens.aliasNone')}` : '→'}</option>
      {aliasTargets.map(({ c, x }) => <option key={x.id} value={x.id}>{`${c.name} / ${x.name}`}</option>)}
    </select>
  )
  if (value && typeof value === 'object') {
    const target = findVariable(editor.doc, value.alias)
    return (
      <span className="flex items-center gap-1">
        <span className="inline-flex min-w-0 flex-1 items-center gap-1 rounded-md border border-focus bg-fill-selected px-1.5 py-1 text-label-sm">
          {target && <VarMark doc={editor.doc} v={target.variable} />}
          <span className="min-w-0 truncate">{target ? target.variable.name : t('draw.tokens.aliasMissing')}</span>
        </span>
        {aliasSelect}
      </span>
    )
  }
  const commitText = () => {
    if (v.type === 'number') { const n = Number(text.replace(',', '.')); if (Number.isFinite(n) && n !== value) onChange(n, t('draw.action.editVariable')); else setText(String(value ?? '')) }
    else if (v.type === 'string') { if (text !== value) onChange(text.slice(0, 2000), t('draw.action.editVariable')) }
    else if (v.type === 'color') {
      const h = text.trim().toLowerCase().replace(/^#?/, '#')
      if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(h) && h !== value) onChange(h, t('draw.action.editVariable')); else setText(String(value ?? ''))
    }
  }
  if (v.type === 'boolean') {
    return (
      <span className="flex items-center gap-1">
        <Switch checked={value === true} aria-label={label} onCheckedChange={on => onChange(on, t('draw.action.editVariable'))} />
        <span className="flex-1" />
        {aliasSelect}
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1">
      {v.type === 'color' && (
        <ColorPicker value={typeof value === 'string' ? value.slice(0, 7) : '#000000'} ariaLabel={t('draw.inspector.pickColor', { name: label })}
          onChange={c => { const alpha = typeof value === 'string' && value.length === 9 ? value.slice(7) : ''; onChange(`${c.toLowerCase().slice(0, 7)}${alpha}`, t('draw.action.editVariable')) }} />
      )}
      <Input aria-label={label} value={text} onChange={e => setText(e.target.value)} onBlur={commitText} onKeyDown={e => { if (e.key === 'Enter') commitText() }}
        inputMode={v.type === 'number' ? 'decimal' : undefined} className={cn('h-control min-w-0 flex-1 text-label-sm', v.type !== 'string' && 'font-mono tabular-nums')} />
      {aliasSelect}
    </span>
  )
}

/**
 * A field that can be bound to a variable. Unbound: the field and a bind button beside it. Bound
 * (every selected layer to the same variable): the variable's chip in its place, so a raw value
 * can't quietly fight the binding; detach to type a value again.
 */
export function Bindable({ editor, nodes, path, label, children }: { editor: DrawingEditor; nodes: DrawNode[]; path: string; label: string; children: React.ReactNode }) {
  const first = nodes[0]
  const spec = first ? bindablePaths(first)[path] : undefined
  if (!first || !spec) return <>{children}</>
  const ids = new Set(nodes.map(n => n.bindings?.[path]))
  const bound = ids.size === 1 && !![...ids][0]
  return (
    <div className="flex min-w-0 items-center gap-1">
      {!bound && <div className="min-w-0 flex-1">{children}</div>}
      <span className={bound ? 'min-w-0 flex-1' : 'shrink-0'}>
        <BindButton editor={editor} nodes={nodes} path={path} label={label} />
      </span>
    </div>
  )
}
