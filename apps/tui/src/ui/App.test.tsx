import { describe, expect, it } from 'bun:test'
import React from 'react'
import { render } from 'ink-testing-library'
import { App } from './App.tsx'
import { fakeCraft, DEMO_EVENTS } from './fixture.ts'
import { emptyTranscript } from '../transcript.ts'

const FOLDER = '/Users/brian/projects/acme'
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms))
const strip = (s = '') => s.replace(/\x1b\[[0-9;]*m/g, '')

async function setup(events = DEMO_EVENTS) {
  const craft = fakeCraft()
  ;(craft.controller as any).set({ ...emptyTranscript('s1'), workingDirectory: FOLDER })
  const app = render(<App controller={craft.controller} folder={FOLDER} initialTheme="dark" sandboxed />)
  for (const e of events) craft.emit(e as any)
  await tick()
  return { ...craft, app, screen: () => strip(app.lastFrame()) }
}

describe('App', () => {
  it('shows the conversation, the approval with its diff, and the mode', async () => {
    const { screen, app } = await setup()
    const s = screen()
    expect(s).toContain('Smith wants to use Edit')
    expect(s).toContain("+   await page.waitForEvent('session:ready')")
    expect(s).toContain('-   await sleep(200)')
    expect(s).toContain('Ask asks before changes')
    expect(s).toContain('Fix the flaky login test')
    app.unmount()
  })

  it('answers an approval with a single key', async () => {
    const { app, calls, screen } = await setup()
    app.stdin.write('a')
    await tick()
    expect(calls.find(([c]) => c === 'sessions:respondToPermission')?.[1]).toEqual(['s1', 'r1', true, true])
    expect(screen()).not.toContain('Smith wants to use Edit')
    app.unmount()
  })

  it('changes mode with Tab', async () => {
    const { app, calls, screen } = await setup([])
    app.stdin.write('\t')
    await tick()
    expect(calls.find(([c]) => c === 'sessions:command')?.[1]).toEqual(['s1', { type: 'setPermissionMode', mode: 'allow-all' }])
    expect(screen()).toContain('Execute runs without asking')
    app.unmount()
  })

  it('sends what I type, and stops a reply with Esc', async () => {
    const { app, calls, emit } = await setup([])
    for (const ch of 'Run the tests') app.stdin.write(ch)
    app.stdin.write('\r')
    await tick()
    expect(calls.find(([c]) => c === 'sessions:sendMessage')?.[1]).toEqual(['s1', 'Run the tests'])
    emit({ type: 'text_delta', delta: 'Running' })
    await tick()
    app.stdin.write('\x1b')
    await tick(80)
    expect(calls.some(([c]) => c === 'sessions:cancel')).toBe(true)
    app.unmount()
  })

  it('lists sessions and switches to one', async () => {
    const { app, calls, screen } = await setup([])
    for (const ch of '/sessions') app.stdin.write(ch)
    app.stdin.write('\r')
    await tick()
    expect(screen()).toContain('Fix the flaky login test')
    expect(screen()).toContain('this folder')
    app.stdin.write('\x1b[B')
    await tick()
    app.stdin.write('\r')
    await tick()
    expect(calls.find(([c]) => c === 'sessions:getMessages')?.[1]).toEqual(['s2'])
    expect(screen()).toContain('Draft the notes')
    app.unmount()
  })

  it('suggests commands as I type a slash', async () => {
    const { app, screen } = await setup([])
    for (const ch of '/th') app.stdin.write(ch)
    await tick()
    expect(screen()).toContain('/theme dark | light')
    app.unmount()
  })
})
