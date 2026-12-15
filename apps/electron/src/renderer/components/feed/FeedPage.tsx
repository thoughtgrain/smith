/**
 * Feed's detail pane: an entry's article, or a topic's page (TopicPage).
 *
 * The article is fetched on this Mac and reduced to text (shared/feed/article.ts): headings,
 * paragraphs, quotes, lists and code, at the same reading width as Writing. Images aren't
 * loaded, since a remote image tells its server I read the piece; each one shows its
 * description with a link to it instead. A page built by scripts comes back thin, and the pane
 * says so and offers the browser.
 *
 * The header has Open in Browser (O), Star (S), Mark Unread (M) and Save to… (a Writing draft,
 * a knowledge note, or a session in a project). Space pages through the article. Opening an
 * entry marks it read, once; M undoes that and it stays undone.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue } from 'jotai'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import type { ArticleBlock, FeedRow, ReadableArticle } from '@craft-agent/shared/feed/types'
import { cn } from '@/lib/utils'
import { useAction } from '@/actions'
import { useNavigation } from '@/contexts/NavigationContext'
import { projectsAtom } from '@/atoms/projects'
import { routes } from '../../../shared/routes'
import type { FeedNavigationState } from '../../../shared/types'
import { DetailEmptyState } from '../app-shell/DetailEmptyState'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { RatingBox } from './RatingBox'
import { TopicPage } from './TopicPage'
import { useDeviceRating, useFeedArticle, useFeedRow } from './useFeed'

const headerButton = 'inline-flex h-control items-center gap-1.5 rounded-md bg-transparent px-2 text-label text-foreground state-overlay disabled:opacity-50'

export function FeedPage({ navState }: { navState: FeedNavigationState }) {
  const { t } = useTranslation()
  const details = navState.details
  if (!details) {
    return <DetailEmptyState message={t(navState.section === 'topics' ? 'feed.emptyTopic' : 'feed.emptyEntry')} />
  }
  if (details.type === 'topic') return <TopicPage key={details.slug} slug={details.slug} />
  return <EntryView key={details.id} id={details.id} />
}

/** Is focus on something Space already means something for (a button, a link, a field)? */
function spaceIsTaken(): boolean {
  const el = document.activeElement as HTMLElement | null
  if (!el || el === document.body) return false
  return !!el.closest('button, a, input, textarea, select, summary, [role="button"], [role="menuitem"], [contenteditable="true"]')
}

function EntryView({ id }: { id: string }) {
  const { t, i18n } = useTranslation()
  const { row, missing } = useFeedRow(id)
  const device = useDeviceRating(row?.rating?.by === 'device' ? id : null)
  const { result, error, loading } = useFeedArticle(row?.link ?? null)
  const scroller = React.useRef<HTMLDivElement>(null)
  const markedOnOpen = React.useRef(false)

  // Read once on open: if I mark it unread again, it stays unread
  React.useEffect(() => {
    if (!row || markedOnOpen.current) return
    markedOnOpen.current = true
    if (!row.read) void window.electronAPI.setFeedRead([row.id], true)
  }, [row])

  const openInBrowser = React.useCallback(() => {
    if (row) void window.electronAPI.openUrl(row.link)
  }, [row])
  const toggleStar = React.useCallback(() => {
    if (row) void window.electronAPI.setFeedStarred(row.id, !row.starred)
  }, [row])
  const toggleRead = React.useCallback(() => {
    if (row) void window.electronAPI.setFeedRead([row.id], !row.read)
  }, [row])

  useAction('feed.openInBrowser', openInBrowser)
  useAction('feed.star', toggleStar)
  useAction('feed.markRead', toggleRead)
  useAction('feed.pageDown', () => {
    const el = scroller.current
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ top: el.clientHeight * 0.85, behavior: reduce ? 'auto' : 'smooth' })
  }, { enabled: () => !spaceIsTaken() })

  if (!row) {
    return <DetailEmptyState message={missing ? t('feed.entryGone') : t('feed.loading')} />
  }

  const article = result?.ok ? result.article : null
  const published = row.published ? new Date(row.published) : null
  const date = published && !Number.isNaN(published.getTime())
    ? new Intl.DateTimeFormat(i18n.resolvedLanguage, { year: 'numeric', month: 'long', day: 'numeric' }).format(published)
    : null
  const minutes = article && !article.thin ? Math.max(1, Math.round(article.wordCount / 230)) : null
  const byline = [row.source, article?.byline, date, minutes ? t('feed.minutesRead', { count: minutes }) : null].filter(Boolean).join(' · ')

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-end gap-1 px-4 py-2">
        <button type="button" onClick={openInBrowser} aria-keyshortcuts="O" title={t('feed.openHint')} className={headerButton}>
          <Glyph name="open-external" size={14} />
          {t('feed.openInBrowser')}
        </button>
        <button type="button" onClick={toggleStar} aria-pressed={row.starred} aria-keyshortcuts="S" title={t('feed.starHint')} className={headerButton}>
          <Glyph name="star" size={14} />
          {row.starred ? t('feed.unstar') : t('feed.star')}
        </button>
        <button type="button" onClick={toggleRead} aria-keyshortcuts="M" title={t('feed.markHint')} className={headerButton}>
          <Glyph name="circle-dot" size={14} />
          {row.read ? t('feed.markUnread') : t('feed.markRead')}
        </button>
        <SaveMenu row={row} article={article} />
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" tabIndex={-1}>
        <div className="mx-auto w-full max-w-[calc(64ch+48px)] px-6 pb-16">
          <RatingBox row={row} device={device} />

          <article aria-labelledby="feed-article-title" className="mt-6">
            <p className="text-caption text-tertiary">{byline}</p>
            <h1 id="feed-article-title" className="mt-2 font-serif text-display text-foreground text-balance">{article?.title || row.title}</h1>
            {row.summary && <p className="mt-3 font-serif text-copy-lg text-secondary">{row.summary}</p>}

            <div className="mt-6">
              {loading && <p className="text-label text-tertiary" aria-live="polite">{t('feed.article.reading')}</p>}
              {(error || (result && !result.ok)) && (
                <ArticleNote
                  title={t('feed.article.failed')}
                  body={error ?? (result && !result.ok ? result.reason : '')}
                  onOpen={openInBrowser}
                />
              )}
              {article?.thin && <ArticleNote title={t('feed.article.thinTitle')} body={t('feed.article.thinBody')} onOpen={openInBrowser} />}
              {article && !article.thin && <ArticleBody blocks={article.blocks} />}
            </div>
          </article>
        </div>
      </div>
    </div>
  )
}

function ArticleNote({ title, body, onOpen }: { title: string; body: string; onOpen: () => void }) {
  const { t } = useTranslation()
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg bg-foreground-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-label font-medium text-foreground">{title}</p>
        {body && <p className="text-caption text-secondary">{body}</p>}
      </div>
      <button type="button" onClick={onOpen} className="inline-flex h-control items-center gap-1.5 rounded-md bg-raised px-2.5 text-label font-medium shadow-elev-1 state-overlay">
        <Glyph name="open-external" size={14} />
        {t('feed.openInBrowser')}
      </button>
    </div>
  )
}

/** The article's blocks; runs of list items become one list */
function ArticleBody({ blocks }: { blocks: ArticleBlock[] }) {
  const { t } = useTranslation()
  const out: React.ReactNode[] = []
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!
    if (block.type === 'listItem') {
      const items: string[] = []
      while (i < blocks.length && blocks[i]!.type === 'listItem') items.push((blocks[i++] as { text: string }).text)
      i--
      out.push(<ul key={i} className="my-4 list-disc ps-6 font-serif text-copy-lg text-foreground">{items.map((text, n) => <li key={n} className="my-1">{text}</li>)}</ul>)
      continue
    }
    switch (block.type) {
      case 'heading': {
        const Tag = block.level <= 2 ? 'h2' : 'h3'
        out.push(<Tag key={i} className={cn('mt-8 mb-2 text-foreground', Tag === 'h2' ? 'text-title' : 'text-label-lg font-semibold')}>{block.text}</Tag>)
        break
      }
      case 'paragraph':
        out.push(<p key={i} className="my-4 font-serif text-copy-lg text-foreground">{block.text}</p>)
        break
      case 'quote':
        out.push(<blockquote key={i} className="my-5 border-s-2 border-foreground-20 ps-4 font-serif text-copy-lg italic text-secondary">{block.text}</blockquote>)
        break
      case 'code':
        out.push(<pre key={i} className="my-4 overflow-x-auto rounded-lg bg-foreground-2 p-3 font-mono text-mono-ui text-foreground"><code>{block.text}</code></pre>)
        break
      case 'image':
        out.push(
          <figure key={i} className="my-5 rounded-lg bg-foreground-2 px-4 py-3">
            <figcaption className="flex items-start gap-2 text-label-sm text-secondary">
              <Glyph name="image" size={14} className="mt-0.5 shrink-0" />
              <span className="min-w-0 flex-1">
                {block.alt || t('feed.article.imageNoAlt')}{' '}
                <button type="button" onClick={() => void window.electronAPI.openUrl(block.src)} className="text-accent underline underline-offset-2">
                  {t('feed.article.openImage')}
                </button>
              </span>
            </figcaption>
          </figure>,
        )
        break
    }
  }
  return <>{out}</>
}

/** Save to…: a Writing draft (the default), a knowledge note, or a new session in a project */
function SaveMenu({ row, article }: { row: FeedRow; article: ReadableArticle | null }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const projects = useAtomValue(projectsAtom)
  const [busy, setBusy] = React.useState(false)

  const save = async (target: 'draft' | 'knowledge') => {
    setBusy(true)
    try {
      const result = await window.electronAPI.saveFeedItem(row.id, target)
      if (!result.ok) {
        toast.error(t('feed.save.failed', { reason: result.reason }))
      } else if (result.target === 'draft') {
        toast.success(t('feed.save.draftDone'), {
          action: { label: t('feed.save.openDraft'), onClick: () => navigate(routes.view.writing('drafts', { type: 'draft', path: result.path })) },
        })
      } else if (result.target === 'knowledge') {
        toast.success(t('feed.save.knowledgeDone'), {
          action: { label: t('feed.save.showNote'), onClick: () => void window.electronAPI.showInFolder(result.path) },
        })
      }
    } catch (err) {
      toast.error(t('feed.save.failed', { reason: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusy(false)
    }
  }

  // Lookout's Send to Crew: a new session in the project, the question filled in, not sent
  const toProject = (projectId: string, projectName: string) => {
    const input = t('feed.save.projectPrompt', {
      project: projectName,
      title: article?.title || row.title,
      link: row.link,
      why: row.rating?.why ?? row.summary,
    })
    navigate(routes.action.newSession({ input, name: row.title.slice(0, 80), project: projectId }))
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={busy} className={cn(headerButton, 'bg-raised font-medium shadow-elev-1')}>
          <Glyph name="download" size={14} />
          {t('feed.save.button')}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem onSelect={() => void save('draft')}>
          <Glyph name="pen" size={14} />
          <span className="flex flex-col">
            <span>{t('feed.save.draft')}</span>
            <span className="text-caption text-tertiary">{t('feed.save.draftHint')}</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void save('knowledge')}>
          <Glyph name="knowledge" size={14} />
          <span className="flex flex-col">
            <span>{t('feed.save.knowledge')}</span>
            <span className="text-caption text-tertiary">{t('feed.save.knowledgeHint')}</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {projects.length === 0 ? (
          <DropdownMenuItem disabled>
            <Glyph name="project" size={14} />
            <span className="flex flex-col">
              <span>{t('feed.save.project')}</span>
              <span className="text-caption text-tertiary">{t('feed.save.noProjects')}</span>
            </span>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Glyph name="project" size={14} />
              <span className="flex flex-col">
                <span>{t('feed.save.project')}</span>
                <span className="text-caption text-tertiary">{t('feed.save.projectHint')}</span>
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {projects.map(p => (
                <DropdownMenuItem key={p.config.id} onSelect={() => toProject(p.config.id, p.config.name)}>
                  <Glyph name="project" size={14} />
                  {p.config.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
