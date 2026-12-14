/**
 * The Quince outfit maker: set it up in a folder on this Mac, run its own scripts (install, tests,
 * the sync's dry run, the looks check, a build), and publish it to GitHub Pages.
 *
 * Two things never happen without a yes in a dialog that says exactly what will happen: applying
 * a sync (it rewrites the catalog), and anything that leaves this Mac (creating the GitHub
 * repository, and every push). Long tasks run in the background on the server; their output
 * arrives as a `shopping:job` push and shows in a log region that announces when it's done.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import type { QuincePublishPreview, QuinceRunResult, QuinceStatus, QuinceTask, QuincePublishResult } from '@craft-agent/shared/shopping/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorText, useShoppingJobs } from './useShopping'

type Status = QuinceStatus & { defaultFolder: string }
type Confirm = null | { kind: 'sync-write' } | { kind: 'publish'; preview: QuincePublishPreview } | { kind: 'create-repo' }

const TASKS: { task: QuinceTask; glyph: 'download' | 'check-circle' | 'sync' | 'checklist' | 'build' }[] = [
  { task: 'install', glyph: 'download' },
  { task: 'test', glyph: 'check-circle' },
  { task: 'sync', glyph: 'sync' },
  { task: 'check', glyph: 'checklist' },
  { task: 'build', glyph: 'build' },
]

export function QuinceSection({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation()
  const [status, setStatus] = React.useState<Status | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [running, setRunning] = React.useState<{ jobId: string; label: string } | null>(null)
  const [log, setLog] = React.useState<{ title: string; ok: boolean; output: string } | null>(null)
  const [confirm, setConfirm] = React.useState<Confirm>(null)

  const refresh = React.useCallback(() => {
    window.electronAPI.getQuinceStatus(workspaceId).then(setStatus).catch(err => setError(errorText(err)))
  }, [workspaceId])
  React.useEffect(refresh, [refresh])

  useShoppingJobs(workspaceId, e => {
    if (!running || e.jobId !== running.jobId) return
    const output = e.error ?? (e.result as QuinceRunResult | QuincePublishResult | undefined)?.output ?? ''
    const ok = e.ok && (e.kind === 'run' ? (e.result as QuinceRunResult).exitCode === 0 : e.kind === 'publish' ? (e.result as QuincePublishResult).pushed : (e.result as QuincePublishResult).pushed)
    setLog({ title: ok ? t('shopping.quince.done', { task: running.label }) : t('shopping.quince.failed', { task: running.label }), ok, output })
    setRunning(null)
    refresh()
  })

  const start = async (label: string, call: () => Promise<{ jobId: string }>) => {
    try {
      const { jobId } = await call()
      setRunning({ jobId, label })
      setLog(null)
    } catch (err) {
      toast.error(t('shopping.quince.couldNotStart', { task: label }), { description: errorText(err) })
    }
  }
  const run = (task: QuinceTask) => start(t(`shopping.quince.task.${task}`), () => window.electronAPI.runQuinceTask(workspaceId, task))

  const openPublish = async () => {
    try {
      const preview = await window.electronAPI.previewQuincePublish(workspaceId)
      setConfirm(preview.remote ? { kind: 'publish', preview } : { kind: 'create-repo' })
    } catch (err) {
      toast.error(t('shopping.quince.previewFailed'), { description: errorText(err) })
    }
  }

  if (error) return <p role="alert" className="px-gutter py-4 text-label text-destructive">{error}</p>
  if (!status) return <p role="status" className="px-gutter py-4 text-label text-tertiary">{t('shopping.loading')}</p>
  if (!status.exists) return <QuinceSetup workspaceId={workspaceId} status={status} onDone={setStatus} />

  const report = status.syncReport as Record<string, unknown> | null
  const busy = !!running

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-gutter pb-10 pt-4">
      <section aria-labelledby="quince-state" className="rounded-lg bg-raised p-4 shadow-elev-1">
        <h2 id="quince-state" className="text-label-lg font-semibold">{t('shopping.quince.title')}</h2>
        <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-label">
          <dt className="text-secondary">{t('shopping.quince.folder')}</dt>
          <dd className="min-w-0 break-all font-mono text-caption">{status.folder}</dd>
          <dt className="text-secondary">{t('shopping.quince.catalog')}</dt>
          <dd>{t('shopping.products', { count: status.products })} · {t('shopping.quince.looks', { count: status.looks })}</dd>
          <dt className="text-secondary">{t('shopping.quince.lastSync')}</dt>
          <dd>{typeof report?.lastRun === 'string' ? report.lastRun : t('shopping.quince.neverSynced')}{typeof report?.note === 'string' ? ` · ${report.note}` : ''}</dd>
          <dt className="text-secondary">{t('shopping.quince.github')}</dt>
          <dd className="min-w-0 break-all">
            {status.remote ?? t('shopping.quince.noRepo')}
            {status.git && (status.changes > 0 || status.ahead > 0) && (
              <span className="block text-caption text-secondary">{t('shopping.quince.unpublished', { changes: status.changes, ahead: status.ahead })}</span>
            )}
          </dd>
        </dl>
        {!status.installed && <p className="mt-3 text-caption text-info">{t('shopping.quince.needsInstall')}</p>}
      </section>

      <section aria-labelledby="quince-tasks">
        <h2 id="quince-tasks" className="mb-2 text-label-lg font-semibold">{t('shopping.quince.tasks')}</h2>
        <div className="flex flex-wrap gap-2">
          {TASKS.map(x => (
            <Button key={x.task} type="button" size="sm" variant="secondary" disabled={busy || (x.task !== 'install' && !status.installed)} onClick={() => run(x.task)}>
              <Glyph name={x.glyph} className="size-3.5" /> {t(`shopping.quince.task.${x.task}`)}
            </Button>
          ))}
          <Button type="button" size="sm" variant="ghost" disabled={busy || !status.installed} onClick={() => setConfirm({ kind: 'sync-write' })}>
            <Glyph name="file-edit" className="size-3.5" /> {t('shopping.quince.task.sync-write')}
          </Button>
          <Button type="button" size="sm" disabled={busy || !status.git} onClick={openPublish}>
            <Glyph name="upload" className="size-3.5" /> {t('shopping.quince.publish')}
          </Button>
        </div>
        <p className="mt-2 max-w-[70ch] text-caption text-secondary">{t('shopping.quince.syncNote')}</p>
      </section>

      <section aria-labelledby="quince-log">
        <h2 id="quince-log" className="sr-only">{t('shopping.quince.output')}</h2>
        <div role="status" aria-live="polite" className="text-label">
          {running ? (
            <span className="inline-flex items-center gap-2 text-secondary">
              <Glyph name="spinner" className="size-3.5 motion-safe:animate-spin" /> {t('shopping.quince.running', { task: running.label })}
            </span>
          ) : log ? (
            <span className={log.ok ? 'inline-flex items-center gap-1.5 text-success' : 'inline-flex items-center gap-1.5 text-destructive'}>
              <Glyph name={log.ok ? 'check' : 'error'} className="size-3.5" /> {log.title}
            </span>
          ) : null}
        </div>
        {log?.output && (
          <pre tabIndex={0} aria-label={t('shopping.quince.output')} className="mt-2 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-md bg-sunken p-3 font-mono text-caption outline-none focus-visible:ring-2 focus-visible:ring-focus">
            {log.output.trim()}
          </pre>
        )}
      </section>

      <ConfirmDialog
        confirm={confirm}
        status={status}
        onCancel={() => setConfirm(null)}
        onSyncWrite={() => { setConfirm(null); void run('sync-write') }}
        onPublish={message => { setConfirm(null); void start(t('shopping.quince.publish'), () => window.electronAPI.publishQuince(workspaceId, message)) }}
        onCreateRepo={(name, visibility) => { setConfirm(null); void start(t('shopping.quince.createRepo'), () => window.electronAPI.createQuinceRepo(workspaceId, name, visibility)) }}
      />
    </div>
  )
}

function QuinceSetup({ workspaceId, status, onDone }: { workspaceId: string; status: Status; onDone: (s: Status) => void }) {
  const { t } = useTranslation()
  const [folder, setFolder] = React.useState(status.folder ?? status.defaultFolder)
  const [busy, setBusy] = React.useState(false)
  const hint = React.useId()
  const setUp = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const s = await window.electronAPI.setUpQuince(workspaceId, folder)
      onDone({ ...s, defaultFolder: status.defaultFolder })
      toast(t('shopping.quince.setUpDone'), { description: t('shopping.quince.setUpDoneHint') })
    } catch (err) {
      toast.error(t('shopping.quince.setUpFailed'), { description: errorText(err) })
    } finally {
      setBusy(false)
    }
  }
  if (!status.bundled) return <p className="px-gutter py-6 text-label text-secondary">{t('shopping.quince.notBundled')}</p>
  return (
    <form onSubmit={setUp} className="mx-auto flex w-full max-w-[720px] flex-col gap-3 px-gutter py-8">
      <h2 className="text-heading-sm font-semibold">{t('shopping.quince.setUpTitle')}</h2>
      <p className="text-label text-secondary">{t('shopping.quince.setUpBody')}</p>
      <label htmlFor="quince-folder" className="mt-2 text-label font-medium">{t('shopping.quince.folder')}</label>
      <Input id="quince-folder" value={folder} onChange={e => setFolder(e.target.value)} aria-describedby={hint} spellCheck={false} className="font-mono" />
      <p id={hint} className="text-caption text-secondary">{t('shopping.quince.folderHint')}</p>
      <div>
        <Button type="submit" disabled={busy || !folder.trim()}>
          <Glyph name="folder-add" className="size-4" /> {t('shopping.quince.setUp')}
        </Button>
      </div>
    </form>
  )
}

function ConfirmDialog({ confirm, status, onCancel, onSyncWrite, onPublish, onCreateRepo }: {
  confirm: Confirm
  status: Status
  onCancel: () => void
  onSyncWrite: () => void
  onPublish: (message: string) => void
  onCreateRepo: (name: string, visibility: 'private' | 'public') => void
}) {
  const { t } = useTranslation()
  const [message, setMessage] = React.useState('')
  const [name, setName] = React.useState('quince-outfits')
  const [visibility, setVisibility] = React.useState<'private' | 'public'>('private')
  React.useEffect(() => { setMessage(t('shopping.quince.defaultMessage')) }, [confirm, t])

  return (
    <Dialog open={confirm !== null} onOpenChange={open => !open && onCancel()}>
      <DialogContent className="sm:max-w-lg">
        {confirm?.kind === 'sync-write' && (
          <>
            <DialogHeader>
              <DialogTitle>{t('shopping.quince.syncWriteTitle')}</DialogTitle>
              <DialogDescription>{t('shopping.quince.syncWriteBody')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
              <Button onClick={onSyncWrite}>{t('shopping.quince.task.sync-write')}</Button>
            </DialogFooter>
          </>
        )}
        {confirm?.kind === 'publish' && (
          <form onSubmit={e => { e.preventDefault(); onPublish(message) }}>
            <DialogHeader>
              <DialogTitle>{t('shopping.quince.publishTitle')}</DialogTitle>
              <DialogDescription>{t('shopping.quince.publishBody', { remote: confirm.preview.remote, branch: confirm.preview.branch })}</DialogDescription>
            </DialogHeader>
            <div className="my-3 flex flex-col gap-3 text-label">
              {confirm.preview.files.length > 0 ? (
                <>
                  <h3 className="font-medium">{t('shopping.quince.files', { count: confirm.preview.files.length })}</h3>
                  <ul className="max-h-40 overflow-auto rounded-md bg-sunken p-2 font-mono text-caption">
                    {confirm.preview.files.map(f => <li key={f}>{f}</li>)}
                  </ul>
                  <label htmlFor="quince-message" className="font-medium">{t('shopping.quince.message')}</label>
                  <Input id="quince-message" value={message} onChange={e => setMessage(e.target.value)} />
                </>
              ) : (
                <p className="text-secondary">{t('shopping.quince.nothingToCommit')}</p>
              )}
              {confirm.preview.commits.length > 0 && (
                <>
                  <h3 className="font-medium">{t('shopping.quince.commits', { count: confirm.preview.commits.length })}</h3>
                  <ul className="max-h-32 list-disc overflow-auto pl-5 text-caption">
                    {confirm.preview.commits.map((c, i) => <li key={i}>{c}</li>)}
                  </ul>
                </>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={confirm.preview.files.length === 0 && confirm.preview.commits.length === 0}>{t('shopping.quince.publishConfirm')}</Button>
            </DialogFooter>
          </form>
        )}
        {confirm?.kind === 'create-repo' && (
          <form onSubmit={e => { e.preventDefault(); onCreateRepo(name.trim(), visibility) }}>
            <DialogHeader>
              <DialogTitle>{t('shopping.quince.createRepoTitle')}</DialogTitle>
              <DialogDescription>{status.gh ? t('shopping.quince.createRepoBody') : t('shopping.quince.needsGh')}</DialogDescription>
            </DialogHeader>
            {status.gh && (
              <div className="my-3 flex flex-col gap-3 text-label">
                <label htmlFor="quince-repo" className="font-medium">{t('shopping.quince.repoName')}</label>
                <Input id="quince-repo" value={name} onChange={e => setName(e.target.value)} spellCheck={false} />
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1 font-medium">{t('shopping.quince.visibility')}</legend>
                  {(['private', 'public'] as const).map(v => (
                    <label key={v} className="inline-flex min-h-6 items-center gap-2">
                      <input type="radio" name="quince-visibility" value={v} checked={visibility === v} onChange={() => setVisibility(v)} />
                      {t(`shopping.quince.${v}`)}
                    </label>
                  ))}
                </fieldset>
                {visibility === 'private' && <p className="text-caption text-secondary">{t('shopping.quince.privatePagesNote')}</p>}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
              {status.gh && <Button type="submit" disabled={!/^[A-Za-z0-9._-]{1,100}$/.test(name.trim())}>{t('shopping.quince.createRepoConfirm')}</Button>}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
