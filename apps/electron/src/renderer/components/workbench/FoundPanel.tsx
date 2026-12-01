/**
 * What I found: the project as Workbench read it, before anything changes. The stack, how it's
 * styled, the component library it already uses, which of its components fill which interactive
 * pattern (the component map), and whether jj is set up.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { PATTERN_ORDER, frameworkName } from './patterns'
import type { ScanResult } from '@craft-agent/workbench/canvas'

export function FoundPanel({ scan }: { scan: ScanResult }) {
  const { t } = useTranslation()
  const rows: Array<[string, React.ReactNode]> = [
    [t('workbench.found.builtWith'), scan.framework === 'unknown' ? t('workbench.styling.unknown') : [frameworkName(scan.framework), ...scan.tooling].join(', ')],
    [t('workbench.found.styling'), t(`workbench.styling.${scan.styling}`)],
    [t('workbench.found.libraries'), scan.libraries.length ? scan.libraries.join(', ') : t('workbench.found.noLibraries')],
    [t('workbench.found.files'), t('workbench.found.fileCount', { count: scan.canvasFiles.length })],
    [t('workbench.found.history'), scan.jj ? t('workbench.found.jj') : scan.git ? t('workbench.found.gitOnly') : t('workbench.found.noRepo')],
  ]
  const byPattern = PATTERN_ORDER.map(p => ({ pattern: p, found: scan.components.filter(c => c.pattern === p) })).filter(p => p.found.length)

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[720px] px-6 py-8">
        <h2 className="text-title font-semibold">{t('workbench.found.title', { name: scan.name })}</h2>
        <p className="mt-1 text-label text-secondary">{t('workbench.found.lead')}</p>

        <dl className="mt-6 grid grid-cols-[160px_1fr] gap-x-4 gap-y-2 text-label">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-secondary">{k}</dt>
              <dd className="m-0">{v}</dd>
            </React.Fragment>
          ))}
        </dl>

        <h3 className="mt-8 text-label-lg font-semibold">{t('workbench.found.componentMap')}</h3>
        <p className="mt-1 text-label text-secondary">{t('workbench.found.componentMapLead')}</p>
        {byPattern.length === 0 ? (
          <p className="mt-3 text-label text-tertiary">{t('workbench.found.noComponents')}</p>
        ) : (
          <table className="mt-3 w-full border-collapse text-left text-label">
            <thead>
              <tr className="border-b border-subtle text-secondary">
                <th scope="col" className="py-1.5 pr-3 font-medium">{t('workbench.found.pattern')}</th>
                <th scope="col" className="py-1.5 pr-3 font-medium">{t('workbench.found.component')}</th>
                <th scope="col" className="py-1.5 font-medium">{t('workbench.found.why')}</th>
              </tr>
            </thead>
            <tbody>
              {byPattern.flatMap(({ pattern, found }) => found.map((c, i) => (
                <tr key={`${pattern}-${c.file}-${c.name}`} className="border-b border-subtle align-top">
                  <th scope="row" className="py-1.5 pr-3 font-normal">
                    {i === 0 ? t(`workbench.pattern.${pattern}`) : <span className="sr-only">{t(`workbench.pattern.${pattern}`)}</span>}
                  </th>
                  <td className="py-1.5 pr-3">
                    <span className="font-mono">{c.name}</span>
                    <span className="block truncate font-mono text-label-sm text-tertiary">{c.file}</span>
                  </td>
                  <td className="py-1.5 text-secondary">
                    {c.because}
                    {found.length > 1 && i === 0 && <span className="block text-label-sm text-tertiary">{t('workbench.found.willAsk')}</span>}
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        )}

        {scan.notes.length > 0 && (
          <>
            <h3 className="mt-8 text-label-lg font-semibold">{t('workbench.found.notes')}</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-label text-secondary">
              {scan.notes.map(n => <li key={n}>{n}</li>)}
            </ul>
          </>
        )}

        <p className="mt-8 text-label text-secondary">{scan.canvasFiles.length ? t('workbench.found.pickFile') : t('workbench.found.noFiles')}</p>
      </div>
    </div>
  )
}
