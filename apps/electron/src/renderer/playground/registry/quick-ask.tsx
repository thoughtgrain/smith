/**
 * Playground: what a session shows while it's Quick Ask's target ("Send Quick Ask Here"): the glow over
 * the composer, which moves as the session becomes the target and then stays still, and the Quick Ask
 * chip in its toolbar, whose click stops it. The card stands in for the composer (the app takes
 * both from Quick Ask's target store, which the playground lacks).
 */

import * as React from 'react'
import { Button } from '@/components/ui/button'
import type { ComponentEntry } from './types'
import { QuickAskGlow } from '@/components/quick-ask/QuickAskGlow'
import { QuickAskChip } from '@/components/quick-ask/QuickAskComposerChip'
import { quickAskOpeningComponents } from './quick-ask-opening'
import { quickAskRadialComponents } from './quick-ask-radial'
import { quickAskLauncherComponents } from './quick-ask-launcher'

interface QuickAskTargetDemoProps {
  /** Start as Quick Ask's target, the glow moving */
  autoplay?: boolean
}

function QuickAskTargetDemo({ autoplay = true }: QuickAskTargetDemoProps) {
  const [attached, setAttached] = React.useState(autoplay)
  const [playKey, setPlayKey] = React.useState(autoplay ? 1 : 0)
  return (
    <div className="flex w-[600px] max-w-full flex-col gap-3">
      <div className="input-container relative h-[114px] overflow-hidden rounded-xl bg-raised shadow-elev-1">
        <QuickAskGlow playKey={playKey} active={attached} />
        <div className="absolute inset-x-0 top-0 px-4 pt-3 text-copy text-tertiary">Ask a follow-up…</div>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 px-2 pb-2">
          {attached && <QuickAskChip onStop={() => setAttached(false)} />}
        </div>
      </div>
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        disabled={attached}
        onClick={() => {
          setAttached(true)
          setPlayKey(key => key + 1)
        }}
      >
        Send Quick Ask here
      </Button>
    </div>
  )
}

export const quickAskComponents: ComponentEntry[] = [
  ...quickAskOpeningComponents,
  ...quickAskLauncherComponents,
  ...quickAskRadialComponents,
  {
    id: 'quick-ask-target',
    name: 'Quick Ask · Send Quick Ask Here',
    category: 'Quick Ask',
    description:
      'A session while it\'s Quick Ask\'s target: Ultrathink\'s pulsing border moves over the composer as it becomes the target (not under reduced motion), then stays still, in the theme accent\'s colors, until the Quick Ask chip in the toolbar is clicked.',
    component: QuickAskTargetDemo,
    layout: 'centered',
    previewOverflow: 'visible',
    props: [
      { name: 'autoplay', description: 'Start as Quick Ask\'s target, the glow moving', control: { type: 'boolean' }, defaultValue: true },
    ],
  },
]
