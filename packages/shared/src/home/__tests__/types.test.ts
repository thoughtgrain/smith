import { describe, expect, it } from 'bun:test'
import { HOME_DEFAULTS, isHomeImageName, normalizeHomeSettings, pickHomePicture } from '../types.ts'

const keys = ['a.jpg', 'b.jpg', 'c.jpg']
const first = () => 0
const last = () => 0.999

describe('normalizeHomeSettings', () => {
  it('fills every gap with the defaults', () => {
    expect(normalizeHomeSettings(undefined)).toEqual(HOME_DEFAULTS)
    expect(normalizeHomeSettings({})).toEqual(HOME_DEFAULTS)
  })

  it('keeps the dim amount in range and drops unknown values', () => {
    const n = normalizeHomeSettings({ background: { dim: 400, source: 'web' as never, change: 'hourly' as never, folder: '  ' } })
    expect(n.background.dim).toBe(80)
    expect(n.background.source).toBe(HOME_DEFAULTS.background.source)
    expect(n.background.change).toBe(HOME_DEFAULTS.background.change)
    expect(n.background.folder).toBeNull()
    expect(normalizeHomeSettings({ background: { dim: -5 } }).background.dim).toBe(0)
  })
})

describe('isHomeImageName', () => {
  it('takes pictures and skips hidden files and others', () => {
    expect(isHomeImageName('Ridge.JPG')).toBe(true)
    expect(isHomeImageName('IMG_0001.heic')).toBe(true)
    expect(isHomeImageName('.DS_Store')).toBe(false)
    expect(isHomeImageName('._ridge.jpg')).toBe(false)
    expect(isHomeImageName('notes.txt')).toBe(false)
  })
})

describe('pickHomePicture', () => {
  it('returns nothing for an empty folder', () => {
    expect(pickHomePicture([], { change: 'open', today: '2026-12-15' })).toBeNull()
  })

  it('shows a different picture each time on "open"', () => {
    const current = { key: 'a.jpg', pickedOn: '2026-12-15' }
    for (const random of [first, last, () => 0.5]) {
      expect(pickHomePicture(keys, { change: 'open', current, today: '2026-12-15', random })).not.toBe('a.jpg')
    }
  })

  it('keeps the picture all day on "daily" and moves on the next day', () => {
    const current = { key: 'b.jpg', pickedOn: '2026-12-15' }
    expect(pickHomePicture(keys, { change: 'daily', current, today: '2026-12-15', random: first })).toBe('b.jpg')
    expect(pickHomePicture(keys, { change: 'daily', current, today: '2026-12-16', random: first })).not.toBe('b.jpg')
  })

  it('keeps the picture on "manual" until asked for another', () => {
    const current = { key: 'c.jpg', pickedOn: '2026-01-01' }
    expect(pickHomePicture(keys, { change: 'manual', current, today: '2026-12-15' })).toBe('c.jpg')
    expect(pickHomePicture(keys, { change: 'manual', current, today: '2026-12-15', next: true, random: last })).not.toBe('c.jpg')
  })

  it('replaces a picture that is no longer in the folder', () => {
    const current = { key: 'gone.jpg', pickedOn: '2026-12-15' }
    expect(keys).toContain(pickHomePicture(keys, { change: 'manual', current, today: '2026-12-15', random: first })!)
  })

  it('shows the only picture even when it is the current one', () => {
    const current = { key: 'a.jpg', pickedOn: '2026-12-15' }
    expect(pickHomePicture(['a.jpg'], { change: 'open', current, today: '2026-12-15', next: true })).toBe('a.jpg')
  })
})

describe('pickHomePicture stay', () => {
  it('keeps the picture showing in every change mode', () => {
    const current = { key: 'b', pickedOn: '2026-01-01' }
    for (const change of ['open', 'daily', 'manual'] as const) {
      expect(pickHomePicture(['a', 'b', 'c'], { change, current, today: '2026-02-02', stay: true })).toBe('b')
    }
    expect(pickHomePicture(['a', 'b'], { change: 'open', current, today: '2026-02-02', stay: true, next: true })).not.toBe('b')
  })
})
