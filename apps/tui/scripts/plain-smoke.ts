import { fakeCraft, DEMO_EVENTS } from '../src/ui/fixture.ts'
import { emptyTranscript } from '../src/transcript.ts'
import { runPlain } from '../src/plain.ts'
const { controller, emit } = fakeCraft()
;(controller as any).set({ ...emptyTranscript('s1'), workingDirectory: '/Users/brian/projects/acme' })
const done = runPlain(controller, '/Users/brian/projects/acme')
for (const e of DEMO_EVENTS.slice(0, 3)) emit(e as any)
emit({ type: 'text_delta', delta: 'Looking ', turnId: 'q' }); emit({ type: 'text_delta', delta: 'now.', turnId: 'q' })
emit({ type: 'text_complete', text: 'Looking now.', turnId: 'q' })
for (const e of DEMO_EVENTS.slice(3)) emit(e as any)
emit({ type: 'complete' })
await done
