import React from 'react'
import { render } from 'ink-testing-library'
import { App } from '../src/ui/App.tsx'
import { fakeCraft, DEMO_EVENTS } from '../src/ui/fixture.ts'
import { emptyTranscript } from '../src/transcript.ts'
const theme = (process.argv[2] ?? 'dark') as 'dark' | 'light'
const { controller, emit } = fakeCraft()
;(controller as any).set({ ...emptyTranscript('s1'), workingDirectory: '/Users/brian/projects/acme' })
const app = render(<App controller={controller} folder="/Users/brian/projects/acme" initialTheme={theme} sandboxed />)
for (const e of DEMO_EVENTS) emit(e as any)
await new Promise(r => setTimeout(r, 300))
console.log(app.frames.length)
await Bun.write(process.argv[3], app.frames.join('\n<<FRAME>>\n'))
app.unmount()
process.exit(0)
