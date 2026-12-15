import { describe, expect, it } from 'bun:test'
import type { ActivityItem } from '../../TurnCard'
import { assetsFromActivities, bareToolName } from '../assets'

let n = 0
const call = (toolName: string, content: string, toolInput: Record<string, unknown> = {}, status: ActivityItem['status'] = 'completed'): ActivityItem =>
  ({ id: `a${++n}`, type: 'tool', status, toolName, toolInput, content, timestamp: n })

describe('what a turn created', () => {
  it('strips the session server prefix', () => {
    expect(bareToolName('mcp__session__draw_create')).toBe('draw_create')
    expect(bareToolName('writing_create')).toBe('writing_create')
  })

  it('finds drawings, pages and drafts in order, each once', () => {
    const assets = assetsFromActivities([
      call('mcp__session__draw_create', JSON.stringify({ slug: 'onboarding', name: 'Onboarding v2', pages: 1 })),
      call('mcp__session__draw_add', '{}', { slug: 'onboarding' }),
      call('mcp__session__writing_create', 'Created Essays/A lighter today.md\nhash: abc', { title: 'A lighter today' }),
      call('create_page', JSON.stringify({ slug: 'rain-boots', name: 'Rain boots under $150' })),
      call('mcp__session__draw_create', JSON.stringify({ slug: 'onboarding', name: 'Onboarding v2' })),
    ])
    expect(assets).toEqual([
      { kind: 'drawing', id: 'onboarding', name: 'Onboarding v2' },
      { kind: 'draft', id: 'Essays/A lighter today.md', name: 'A lighter today' },
      { kind: 'page', id: 'rain-boots', name: 'Rain boots under $150' },
    ])
  })

  it('skips calls that failed, are still running, or returned nothing usable', () => {
    expect(assetsFromActivities([
      call('mcp__session__draw_create', 'Failed to create a drawing: disk full', {}, 'error'),
      call('mcp__session__create_page', '', {}, 'running'),
      call('mcp__session__draw_create', 'not json'),
      call('mcp__session__writing_create', 'Failed to create a draft'),
    ])).toEqual([])
  })

  it('names a draft from its file when the title is missing', () => {
    expect(assetsFromActivities([call('writing_create', 'Created Notes/Plan.md\nhash: x')])[0]?.name).toBe('Plan')
  })
})
