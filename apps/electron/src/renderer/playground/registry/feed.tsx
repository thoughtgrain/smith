/**
 * Feed in the playground: the real middle column and detail pane (FeedNavigator, FeedPage) on
 * the mock's content, with `window.electronAPI`'s feed calls answered from memory. Navigation is
 * inert here, so the open section and entry are picked with the controls instead of by clicking.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { ActionRegistryProvider } from '@/actions/registry'
import { FeedNavigator } from '@/components/feed/FeedNavigator'
import { FeedPage } from '@/components/feed/FeedPage'
import type { ArticleResult, DeviceRating, FeedOverview, FeedRow, FeedTopicDetail } from '@craft-agent/shared/feed/types'
import type { FeedNavigationState, FeedSection } from '../../../shared/types'

const TODAY = new Date()
const day = (offset: number) => {
  const d = new Date(TODAY)
  d.setDate(d.getDate() - offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const at = (offset: number, h: number, m: number) => {
  const d = new Date(TODAY)
  d.setDate(d.getDate() - offset)
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

const ROWS: FeedRow[] = [
  {
    id: 'wcag-3|https://accessiblebydefault.com/outcome-scoring', slug: 'wcag-3', topicName: 'WCAG 3 progress', source: 'Accessible by Default',
    title: 'What outcome scoring would change in an audit', link: 'https://accessiblebydefault.com/outcome-scoring', published: at(0, 6, 10), day: day(0),
    summary: 'Run the same audit three ways and the scores stop agreeing at exactly the places that matter.',
    rating: { rating: 'pattern', by: 'scout', pattern: 'outcome-scoring', patternSeen: 4, projects: ['Lookout', 'Bryo'], why: 'The fourth source in three weeks on outcome scoring, and the first to rescore a real audit.' },
    read: false, starred: false,
  },
  {
    id: 'on-device-llms|https://swiftonthedesk.dev/fm-16k', slug: 'on-device-llms', topicName: 'On-device LLMs on Apple silicon', source: 'Swift on the Desk',
    title: 'Foundation Models context grows to 16K in the 27.1 beta', link: 'https://swiftonthedesk.dev/fm-16k', published: at(0, 1, 15), day: day(0),
    summary: 'The limit moved, the per-call cost didn’t. Notes from a day of trying it.',
    rating: { rating: 'pattern', by: 'device', pattern: 'foundation-models-limits', patternSeen: 3, projects: [], why: 'Signal: a measured change to the context limit, tested on the beta. It continues a thread from two earlier posts on what fits in the on-device context.' },
    read: false, starred: false,
  },
  {
    id: 'uac2|https://halfway.audio/uac2-drift', slug: 'uac2', topicName: 'USB Audio Class 2 on macOS', source: 'Halfway Audio',
    title: 'Clock drift in UAC2 feedback endpoints, measured', link: 'https://halfway.audio/uac2-drift', published: at(0, 5, 32), day: day(0),
    summary: 'Three interfaces, one hour each, and a plot of how far the feedback endpoint wanders.',
    rating: { rating: 'signal', by: 'scout', projects: [], why: 'Measured numbers on named hardware.' }, read: false, starred: true,
  },
  {
    id: 'wcag-3|https://inclusivenotes.org/nested-dialogs', slug: 'wcag-3', topicName: 'WCAG 3 progress', source: 'Inclusive Notes',
    title: 'Focus order in nested dialogs, revisited', link: 'https://inclusivenotes.org/nested-dialogs', published: at(0, 7, 2), day: day(0),
    summary: 'Two years on, the same three mistakes, and one browser that now gets it right.', read: false, starred: false,
  },
  {
    id: 'on-device-llms|https://modelrumors.example/cloud', slug: 'on-device-llms', topicName: 'On-device LLMs on Apple silicon', source: 'Model Rumors',
    title: '“Local models will replace the cloud by spring”', link: 'https://modelrumors.example/cloud', published: at(0, 0, 40), day: day(0),
    summary: 'Benchmarks without methods.', rating: { rating: 'hype', by: 'device', projects: [], why: 'Benchmarks without methods, and a prediction with no date behind it.' }, read: false, starred: false,
  },
  {
    id: 'wcag-3|https://a11yweekly.example/212', slug: 'wcag-3', topicName: 'WCAG 3 progress', source: 'A11y Weekly',
    title: 'Roundup #212: drafts, audits and a new contrast tool', link: 'https://a11yweekly.example/212', published: at(0, 6, 0), day: day(0),
    summary: 'This week: two drafts, one audit, and a contrast checker that reads APCA.', rating: { rating: 'hype', by: 'scout', projects: [] }, read: true, starred: false,
  },
  {
    id: 'wcag-3|https://act-rules.example/icon-buttons', slug: 'wcag-3', topicName: 'WCAG 3 progress', source: 'ACT Rules CG',
    title: 'ACT rule for accessible names on icon buttons approved', link: 'https://act-rules.example/icon-buttons', published: at(1, 13, 30), day: day(1),
    summary: 'The rule moves to approved after a year of implementation reports.', rating: { rating: 'signal', by: 'scout', projects: ['Lookout'] }, read: false, starred: false,
  },
  {
    id: '~following|https://kerning.club/post/ink-traps', slug: '~following', topicName: 'Following', source: 'Kerning Club',
    title: 'Ink traps at text sizes, a field guide', link: 'https://kerning.club/post/ink-traps', published: at(1, 9, 12), day: day(1),
    summary: 'Where they help at 9 point, where they only show at 72.', read: false, starred: false,
  },
]

const OVERVIEW = (scout: boolean): FeedOverview => ({
  topics: scout ? [
    { slug: 'ai-languages', name: 'Apple Intelligence languages', status: 'proposed', unread: 0, patterns: 0, feeds: 0 },
    { slug: 'wcag-3', name: 'WCAG 3 progress', status: 'active', unread: 6, patterns: 2, feeds: 6 },
    { slug: 'on-device-llms', name: 'On-device LLMs on Apple silicon', status: 'active', unread: 5, patterns: 1, feeds: 4 },
    { slug: 'uac2', name: 'USB Audio Class 2 on macOS', status: 'active', unread: 4, patterns: 0, feeds: 3 },
    { slug: 'dtcg', name: 'Design tokens (W3C DTCG)', status: 'paused', unread: 2, patterns: 0, feeds: 2 },
  ] : [],
  following: [
    { url: 'https://kerning.club/feed.xml', title: 'Kerning Club', unread: 1 },
    { url: 'https://fieldnotes.example/synths.xml', title: 'Field Notes on Synths', unread: 0 },
    { url: 'https://longbench.example/rss', title: 'The Long Bench', unread: 0 },
  ],
  counts: { unread: 22, starred: 4, all: 186, proposals: scout ? 1 : 0 },
  lastScoutRun: scout ? at(0, 3, 40) : undefined,
  hasTopics: scout,
  failures: [{ feedUrl: 'https://longbench.example/rss', reason: 'The server answered 503 (busy or down)' }],
  refreshedAt: Date.now(),
})

const DEVICE: DeviceRating = {
  rating: 'pattern', why: ROWS[1]!.rating!.why!, pattern: 'foundation-models-limits', patternName: 'Foundation Models limits', model: 'Apple on-device', at: Date.parse(at(0, 1, 16)),
  search: {
    query: 'foundation models context limit',
    matches: [
      { id: 'a', title: 'Working inside 4,096 tokens', date: day(17), matched: true },
      { id: 'b', title: 'Token counting arrives in Foundation Models', date: day(27), matched: true },
      { id: 'c', title: 'Long context on an M5 Max with MLX', date: day(35), matched: false },
      { id: 'd', title: 'Reusing a language model session', date: day(43), matched: false },
      { id: 'e', title: 'Apple Intelligence adds four languages', date: day(57), matched: false },
    ],
  },
}

const ARTICLE = (thin: boolean): ArticleResult => ({
  ok: true,
  article: {
    url: ROWS[0]!.link,
    title: 'What outcome scoring would change in an audit',
    byline: 'Ines Okafor',
    wordCount: thin ? 40 : 2050,
    thin,
    blocks: thin ? [] : [
      { type: 'paragraph', text: 'I took last spring’s audit of a booking flow and scored it again under the outcome model in the current draft. Same findings, same screenshots, same notes. Only the arithmetic changed.' },
      { type: 'heading', level: 2, text: 'Pass and fail stop being the unit' },
      { type: 'paragraph', text: 'Under 2.2 a missing label on one icon button fails the criterion for the page. Under outcome scoring it lowers one outcome’s rating, and Bronze asks for a minimum per functional need rather than a clean sheet.' },
      { type: 'quote', text: 'The flow that passed before now scores lower for people who use voice control, and higher for nearly everyone else.' },
      { type: 'listItem', text: 'Voice control: from pass to 2 of 4' },
      { type: 'listItem', text: 'Screen readers: unchanged' },
      { type: 'listItem', text: 'Low vision: from fail to 3 of 4' },
      { type: 'image', src: 'https://accessiblebydefault.com/img/scores.png', alt: 'A bar chart of the three scores per functional need' },
      { type: 'paragraph', text: 'None of that is a verdict on the draft. It’s a sign the arguments will move from whether something passes to how much it matters, and to whom.' },
    ],
  },
})

const TOPIC: FeedTopicDetail = {
  topic: {
    slug: 'on-device-llms', name: 'On-device LLMs on Apple silicon', status: 'active',
    summary: 'Models that run on the Mac itself: Apple’s Foundation Models, MLX, and the engines that serve them. Followed since September.',
    signalLooksLike: ['Measured numbers on named hardware', 'API changes with a build number', 'Release notes'],
    hypeLooksLike: ['Predictions without methods', 'Leaderboard screenshots', '“X kills Y”'],
    feeds: [], projects: [],
  },
  stoodOut: [
    { rating: 'pattern', pattern: 'foundation-models-limits', title: 'Three posts in eight weeks on what fits in the on-device context, the latest saying it grows to 16K in the 27.1 beta.', seen: 3, link: 'https://swiftonthedesk.dev/fm-16k', date: day(0) },
    { rating: 'signal', title: 'Speculative decoding on M5', why: 'Two engines now ship draft models for the large MoE models, with numbers on a 128 GB M5 Max.', seen: 2, link: 'https://mlx.example/notes', date: day(3) },
  ],
  feeds: [
    { url: 'https://swiftonthedesk.dev/feed', name: 'Swift on the Desk', unread: 2 },
    { url: 'https://developer.apple.com/news/rss', name: 'Apple Developer News', unread: 1 },
    { url: 'https://mlx.example/feed', name: 'MLX notes', unread: 2 },
    { url: 'https://modelrumors.example/feed', name: 'Model Rumors', unread: 0 },
  ],
}

function installMocks(scout: boolean, thin: boolean) {
  const api = window.electronAPI as unknown as Record<string, unknown>
  api.getFeedOverview = async () => OVERVIEW(scout)
  api.refreshFeed = async () => OVERVIEW(scout)
  api.listFeed = async (section: FeedSection) => ({
    section,
    rows: section === 'starred' ? ROWS.filter(r => r.starred)
      : section === 'following' ? ROWS.filter(r => r.slug === '~following')
      : section.startsWith('topic:') ? ROWS.filter(r => r.slug === section.slice(6))
      : section === 'unread' ? ROWS.filter(r => !r.read) : ROWS,
  })
  api.getFeedArticle = async (url: string) => (url === ROWS[0]!.link || url === ROWS[1]!.link ? ARTICLE(thin) : { ok: false, reason: 'The server answered 403 (it refuses readers)' })
  api.getFeedTopic = async () => TOPIC
  api.getFeedRating = async (id: string) => (id === ROWS[1]!.id ? DEVICE : null)
  api.setFeedRead = async () => {}
  api.setFeedStarred = async () => {}
  api.rateFeedItem = async () => { await new Promise(r => setTimeout(r, 900)); return { ok: false, reason: 'noModel' } }
  api.correctFeedRating = async () => {}
  api.saveFeedItem = async () => ({ ok: true, target: 'draft', path: 'Drafts/what-outcome-scoring.md' })
  api.onFeedChanged = () => () => {}
}

const ENTRIES: Record<string, string | null> = {
  none: null,
  scoutPattern: ROWS[0]!.id,
  devicePattern: ROWS[1]!.id,
  unrated: ROWS[3]!.id,
  following: ROWS[7]!.id,
}

function FeedDemo({ section = 'unread', open = 'scoutPattern', scout = true, thin = false }: { section?: string; open?: string; scout?: boolean; thin?: boolean }) {
  installMocks(scout, thin)
  const feedSection = section as FeedSection
  const details: FeedNavigationState['details'] = feedSection === 'topics'
    ? (open === 'none' || !scout ? null : { type: 'topic', slug: 'on-device-llms' })
    : ENTRIES[open] ? { type: 'item', id: ENTRIES[open]! } : null
  const navState: FeedNavigationState = { navigator: 'feed', section: feedSection, details }
  return (
    <ActionRegistryProvider>
      <div key={`${section}-${open}-${scout}-${thin}`} data-feed-demo="" className="flex h-[760px] w-[1060px] shrink-0 overflow-hidden rounded-xl bg-background shadow-elev-1">
        {/* As in the shell (PanelStackContainer): the list is a paper card with the elev-0 ring,
            and its right edge is the hairline between the list and the page */}
        <div className="relative z-[2] flex w-[360px] shrink-0 flex-col bg-paper pt-3 shadow-elev-0">
          <FeedNavigator navState={navState} />
        </div>
        <div className="min-w-0 flex-1 bg-paper">
          <FeedPage navState={navState} />
        </div>
      </div>
    </ActionRegistryProvider>
  )
}

export const feedComponents: ComponentEntry[] = [
  {
    id: 'feed-view',
    name: 'Feed',
    category: 'Feed',
    description: 'Feed: entries by day with ratings (hype folded), and the article reduced to text with the rating box and Save to…',
    component: FeedDemo,
    layout: 'top',
    previewOverflow: 'visible',
    props: [
      { name: 'section', control: { type: 'select', options: [
        { label: 'Topics', value: 'topics' }, { label: 'Unread', value: 'unread' }, { label: 'Starred', value: 'starred' },
        { label: 'All', value: 'all' }, { label: 'Following', value: 'following' }, { label: 'One topic', value: 'topic:wcag-3' },
      ] }, defaultValue: 'unread' },
      { name: 'open', description: 'The entry open on the right', control: { type: 'select', options: [
        { label: 'Nothing', value: 'none' }, { label: 'Scout pattern', value: 'scoutPattern' }, { label: 'On-device pattern', value: 'devicePattern' },
        { label: 'Not rated', value: 'unrated' }, { label: 'Following', value: 'following' },
      ] }, defaultValue: 'scoutPattern' },
      { name: 'scout', description: 'Scout is set up (~/knowledge/topics exists)', control: { type: 'boolean' }, defaultValue: true },
      { name: 'thin', description: 'The article came back thin', control: { type: 'boolean' }, defaultValue: false },
    ],
    variants: [
      { name: 'Unread, Scout pattern', props: {} },
      { name: 'Rated on device', props: { open: 'devicePattern' } },
      { name: 'Not rated', props: { open: 'unrated' } },
      { name: 'Topics', props: { section: 'topics' } },
      { name: 'Thin article', props: { thin: true } },
      { name: 'No Scout', props: { section: 'topics', scout: false } },
    ],
  },
]
