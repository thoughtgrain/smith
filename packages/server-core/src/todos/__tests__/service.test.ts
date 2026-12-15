import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { localDateKey, addDays } from '@smith/shared/todos/schedule'
import { createTodosService } from '../service'

describe('Tasks service: extras, Someday and repeats (Smith’s own list)', () => {
  const original = process.env.SMITH_CONFIG_DIR
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'smith-todos-svc-'))
    process.env.SMITH_CONFIG_DIR = dir
  })
  afterEach(() => {
    if (original === undefined) delete process.env.SMITH_CONFIG_DIR
    else process.env.SMITH_CONFIG_DIR = original
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps tags, a checklist and a project with the task', async () => {
    const svc = createTodosService(undefined)
    const added = await svc.add({ title: 'Pack', tags: ['#Trip', 'trip'], checklist: [{ id: 'a', title: 'tent', done: false }], project: 'trail-app' })
    expect(added.tags).toEqual(['trip'])
    expect(added.project).toBe('trail-app')
    const ticked = await svc.update({ id: added.id, source: 'smith' }, { checklist: [{ id: 'a', title: 'tent', done: true }] })
    expect(ticked.checklist).toEqual([{ id: 'a', title: 'tent', done: true }])
    const listed = (await svc.list({ includeCompleted: false })).find(t => t.id === added.id)!
    expect(listed.tags).toEqual(['trip'])
  })

  it('Someday takes the date away, and a date takes it out of Someday', async () => {
    const svc = createTodosService(undefined)
    const t = await svc.add({ title: 'Read', due: { date: localDateKey() }, evening: true })
    const away = await svc.update({ id: t.id, source: 'smith' }, { someday: true })
    expect(away.due).toBeUndefined()
    expect(away.someday).toBe(true)
    expect(away.evening).toBeUndefined()
    const back = await svc.update({ id: t.id, source: 'smith' }, { due: { date: addDays(localDateKey(), 2) } })
    expect(back.someday).toBeUndefined()
  })

  it('a repeating task comes back on its next date when done', async () => {
    const svc = createTodosService(undefined)
    const today = localDateKey()
    const t = await svc.add({ title: 'Water plants', due: { date: today }, repeat: { every: 1, unit: 'week' }, checklist: [{ id: 'x', title: 'basil', done: true }] })
    await svc.update({ id: t.id, source: 'smith' }, { completed: true })
    const open = await svc.list({ includeCompleted: false })
    const next = open.find(x => x.title === 'Water plants')!
    expect(next.due?.date).toBe(addDays(today, 7))
    expect(next.repeat).toEqual({ every: 1, unit: 'week' })
    expect(next.checklist).toEqual([{ id: 'x', title: 'basil', done: false }])
    const all = await svc.list({ includeCompleted: true })
    expect(all.find(x => x.id === t.id)!.repeat).toBeUndefined()
  })

  it('deleting a task drops its extras', async () => {
    const svc = createTodosService(undefined)
    const t = await svc.add({ title: 'Gone', tags: ['x'] })
    await svc.remove({ id: t.id, source: 'smith' })
    const again = await svc.add({ title: 'Other' })
    expect(again.tags).toBeUndefined()
  })
})
