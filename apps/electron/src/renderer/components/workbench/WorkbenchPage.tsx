/**
 * Workbench (docs/workbench/plan.md): Home, or one project with its files, layers, canvas and
 * inspector. Full width, like Pages.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkbenchNavigationState } from '../../../shared/types'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { ProjectView } from './ProjectView'
import { WorkbenchHome } from './WorkbenchHome'
import { useWorkbenchProject } from './useWorkbench'

function ProjectRoute({ projectId, file }: { projectId: string; file: string | null }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const project = useWorkbenchProject(projectId)
  if (project.error) {
    return (
      <div role="alert" className="flex h-full flex-col items-start gap-3 p-6">
        <p className="text-label font-medium">{t('workbench.projectFailed')}</p>
        <p className="text-label text-secondary">{project.error}</p>
        <Button variant="secondary" onClick={() => navigate(routes.view.workbench())}>{t('workbench.backHome')}</Button>
      </div>
    )
  }
  if (!project.value) return <p role="status" className="p-6 text-label text-tertiary">{t('workbench.opening')}</p>
  return <ProjectView project={project.value} file={file} />
}

export function WorkbenchPage({ navState }: { navState: WorkbenchNavigationState }) {
  if (!navState.details) return <WorkbenchHome />
  return <ProjectRoute projectId={navState.details.projectId} file={navState.details.file ?? null} />
}
