/**
 * The launcher's results in Quick Ask's panel: a listbox the field controls
 * (aria-activedescendant), with the top hit first and the rest grouped by kind. The field keeps
 * the keyboard: arrows move the selection, Return runs it, ⌘Return runs its second action.
 */

import { useEffect } from 'react'
import { Glyph, isGlyphName } from '@craft-agent/ui'
import type { LauncherItem } from '@craft-agent/shared/launcher'
import { cn } from '@/lib/utils'
import { KIND_LABELS } from './launcher'

interface Props {
  id: string
  items: LauncherItem[]
  selected: number
  onPick: (index: number) => void
  onHover: (index: number) => void
}

export const optionId = (listId: string, index: number) => `${listId}-opt-${index}`

function Icon({ icon }: { icon?: string }) {
  if (icon?.startsWith('data:image/')) return <img src={icon} alt="" className="size-5 shrink-0" />
  return <Glyph name={icon && isGlyphName(icon) ? icon : 'search'} className="size-4 shrink-0 text-secondary" />
}

export function LauncherResults({ id, items, selected, onPick, onHover }: Props) {
  // The picked result stays in view as the arrows move through a long list
  useEffect(() => {
    if (selected >= 0) document.getElementById(optionId(id, selected))?.scrollIntoView({ block: 'nearest' })
  }, [id, selected])
  if (items.length === 0) return null
  const sections: { label: string; start: number; items: LauncherItem[] }[] = []
  items.forEach((item, index) => {
    const label = index === 0 ? 'Top hit' : KIND_LABELS[item.kind]
    const last = sections[sections.length - 1]
    if (last && last.label === label && index > 0) last.items.push(item)
    else sections.push({ label, start: index, items: [item] })
  })
  return (
    <div id={id} role="listbox" aria-label="Results" className="max-h-72 overflow-y-auto border-t border-subtle py-1">
      {sections.map(section => (
        <div key={`${section.label}-${section.start}`} role="group" aria-labelledby={`${id}-g-${section.start}`}>
          <div id={`${id}-g-${section.start}`} className="px-card-pad pb-0.5 pt-1.5 text-caption font-medium text-tertiary">{section.label}</div>
          {section.items.map((item, offset) => {
            const index = section.start + offset
            const isSelected = index === selected
            const first = item.actions[0]
            return (
              <div
                key={item.id}
                id={optionId(id, index)}
                role="option"
                aria-selected={isSelected}
                aria-label={`${item.title}, ${item.spokenKind}${item.subtitle ? `, ${item.subtitle}` : ''}`}
                onMouseDown={e => e.preventDefault()}
                onMouseMove={() => onHover(index)}
                onClick={() => onPick(index)}
                className={cn(
                  'mx-1 flex cursor-default items-center gap-2.5 rounded-md px-2 py-1.5',
                  isSelected && 'bg-fill-selected ring-1 ring-inset ring-focus',
                )}
              >
                <Icon icon={item.icon} />
                <div className="min-w-0 flex-1">
                  <div className={cn('truncate text-label', item.kind === 'calculator' && 'font-mono text-heading-sm')}>{item.title}</div>
                  {item.subtitle && <div className="truncate text-caption text-tertiary">{item.subtitle}</div>}
                </div>
                {isSelected && first && <span className="shrink-0 text-caption text-secondary" aria-hidden>{first.title} ↩</span>}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
