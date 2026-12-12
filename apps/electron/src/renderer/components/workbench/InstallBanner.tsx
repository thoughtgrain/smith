/**
 * Shown on the canvas while a project's dependencies aren't installed (a new project): the canvas
 * reads the CSS straight from the files meanwhile, and Install runs the project's package manager.
 * Installing downloads packages, so it only runs when I press it.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { Button } from '@/components/ui/button'

export function InstallBanner({ projectId, onInstalled }: { projectId: string; onInstalled: () => void }) {
  const { t } = useTranslation()
  const [state, setState] = React.useState<{ busy: boolean; failed?: string }>({ busy: false })

  const install = async () => {
    setState({ busy: true })
    try {
      const result = await window.electronAPI.installWorkbenchDependencies(projectId)
      if (result.ok) {
        setState({ busy: false })
        onInstalled()
      } else {
        setState({ busy: false, failed: `${result.tool}: ${result.output.split('\n').slice(-3).join(' ')}` })
      }
    } catch (err) {
      setState({ busy: false, failed: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div role="status" className="absolute left-3 top-3 flex max-w-[min(560px,70%)] items-start gap-3 rounded-md bg-raised px-3 py-2 text-caption shadow-elev-1">
      <Glyph name="info" className="mt-px size-3.5 shrink-0 text-secondary" />
      <div className="flex-1">
        <p className="text-secondary">{t('workbench.install.note')}</p>
        {state.failed && <p role="alert" className="mt-1 text-destructive">{t('workbench.install.failed', { detail: state.failed })}</p>}
      </div>
      <Button size="sm" variant="secondary" disabled={state.busy} onClick={() => void install()}>
        {state.busy ? t('workbench.install.installing') : t('workbench.install.install')}
      </Button>
    </div>
  )
}
