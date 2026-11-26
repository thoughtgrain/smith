import { describe, expect, it, mock } from 'bun:test'

mock.module('../logger', () => {
  const stubLog = { info: () => {}, error: () => {}, warn: () => {}, debug: () => {} }
  return { mainLog: stubLog, sessionLog: stubLog, handlerLog: stubLog, windowLog: stubLog, agentLog: stubLog, searchLog: stubLog, isDebugMode: false, getLogFilePath: () => '/tmp/main.log' }
})

const { wrapOnDeviceAddon } = await import('../on-device-model')
type Addon = import('../on-device-model').OnDeviceAddon

/** A fake addon whose requests stay open until answered or cancelled, like the real one */
function fakeAddon(code = 0) {
  const open = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>()
  const calls: Array<{ id: number; shape: number }> = []
  const cancelled: number[] = []
  const addon: Addon = {
    availability: () => code,
    respond: (id, _prompt, _instructions, _maxTokens, shape) => {
      calls.push({ id, shape })
      return new Promise((resolve, reject) => open.set(id, { resolve, reject }))
    },
    cancel: id => {
      cancelled.push(id)
      // The real addon still answers a cancelled request, with an error
      open.get(id)?.reject(new Error('The on-device request was cancelled'))
    },
  }
  return { addon, open, calls, cancelled }
}

describe('on-device model wrapper', () => {
  it('maps availability codes, and reports unsupported without the addon', () => {
    expect(wrapOnDeviceAddon(() => fakeAddon(2).addon).availability()).toBe('appleIntelligenceNotEnabled')
    expect(wrapOnDeviceAddon(() => fakeAddon(99).addon).availability()).toBe('unavailable')
    expect(wrapOnDeviceAddon(() => null).availability()).toBe('unsupported')
  })

  it('passes the shape as its code and resolves with the answer', async () => {
    const fake = fakeAddon()
    const model = wrapOnDeviceAddon(() => fake.addon)
    const answer = model.respond('p', { shape: 'marginFinal' })
    await Promise.resolve()
    const { id, shape } = fake.calls[0]!
    expect(shape).toBe(2)
    fake.open.get(id)!.resolve('{"action":"reply","text":"ok"}')
    expect(await answer).toBe('{"action":"reply","text":"ok"}')
  })

  it('cancels on the model and rejects with the reason when the signal aborts', async () => {
    const fake = fakeAddon()
    const model = wrapOnDeviceAddon(() => fake.addon)
    const controller = new AbortController()
    const answer = model.respond('p', { signal: controller.signal })
    await Promise.resolve()
    controller.abort(new Error('The on-device model took too long to answer'))
    await expect(answer).rejects.toThrow('took too long')
    expect(fake.cancelled).toEqual([fake.calls[0]!.id])
  })

  it('never calls the model when the signal is already aborted', async () => {
    const fake = fakeAddon()
    const controller = new AbortController()
    controller.abort()
    await expect(wrapOnDeviceAddon(() => fake.addon).respond('p', { signal: controller.signal })).rejects.toThrow()
    expect(fake.calls).toHaveLength(0)
  })

  it('gives each request its own id', async () => {
    const fake = fakeAddon()
    const model = wrapOnDeviceAddon(() => fake.addon)
    void model.respond('a')
    void model.respond('b')
    await Promise.resolve()
    expect(new Set(fake.calls.map(c => c.id)).size).toBe(2)
  })
})
