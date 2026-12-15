import { describe, expect, it } from 'bun:test'
import { agoParts, collectAttention, dayPart, wordsToday, type AttentionSession } from '../home-attention'

const none = () => false

describe('collectAttention', () => {
  it('orders by urgency, then newest first', () => {
    const sessions: AttentionSession[] = [
      { id: 'working', isProcessing: true, lastMessageAt: 500 },
      { id: 'unread-old', hasUnread: true, lastMessageAt: 100 },
      { id: 'unread-new', hasUnread: true, lastMessageAt: 300 },
      { id: 'review', sessionStatus: 'needs-review', lastMessageAt: 50 },
      { id: 'approval', lastMessageAt: 10 },
      { id: 'flagged', isFlagged: true, lastMessageAt: 20 },
      { id: 'quiet', lastMessageAt: 999 },
    ]
    const items = collectAttention(sessions, { workspaceId: null, waitingForApproval: id => id === 'approval' })
    expect(items.map(i => i.sessionId)).toEqual(['approval', 'review', 'flagged', 'unread-new', 'unread-old', 'working'])
  })

  it('lists a chat once, under its most urgent reason', () => {
    const items = collectAttention(
      [{ id: 'a', isFlagged: true, hasUnread: true, isProcessing: true, sessionStatus: 'needs-review' }],
      { workspaceId: null, waitingForApproval: none },
    )
    expect(items).toEqual([{ sessionId: 'a', kind: 'review', at: null }])
  })

  it('leaves out archived, hidden, sub-chats and other workspaces', () => {
    const items = collectAttention(
      [
        { id: 'archived', hasUnread: true, isArchived: true },
        { id: 'hidden', hasUnread: true, hidden: true },
        { id: 'step', hasUnread: true, parentSessionId: 'parent' },
        { id: 'elsewhere', hasUnread: true, workspaceId: 'ws-2' },
        { id: 'here', hasUnread: true, workspaceId: 'ws-1' },
      ],
      { workspaceId: 'ws-1', waitingForApproval: none },
    )
    expect(items.map(i => i.sessionId)).toEqual(['here'])
  })
})

describe('dayPart', () => {
  it('splits the day at 5, 12, 17 and 22', () => {
    const at = (h: number) => dayPart(new Date(2026, 11, 15, h, 30))
    expect([at(4), at(5), at(11), at(12), at(16), at(17), at(21), at(22)]).toEqual(
      ['night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night'],
    )
  })
})

describe('agoParts', () => {
  it('uses whole minutes, hours and days', () => {
    const now = 10 * 86_400_000
    expect(agoParts(now - 30_000, now)).toEqual({ unit: 'justNow', count: 0 })
    expect(agoParts(now - 5 * 60_000, now)).toEqual({ unit: 'minutes', count: 5 })
    expect(agoParts(now - 2 * 3_600_000 - 1, now)).toEqual({ unit: 'hours', count: 2 })
    expect(agoParts(now - 3 * 86_400_000, now)).toEqual({ unit: 'days', count: 3 })
    expect(agoParts(now + 60_000, now)).toEqual({ unit: 'justNow', count: 0 })
  })
})

describe('wordsToday', () => {
  it('reads the local day from the Writing log', () => {
    const now = new Date(2026, 11, 5, 9)
    expect(wordsToday({ '2026-12-05': 640, '2026-12-04': 90 }, now)).toBe(640)
    expect(wordsToday({ '2026-12-04': 90 }, now)).toBe(0)
    expect(wordsToday(undefined, now)).toBe(0)
  })
})
