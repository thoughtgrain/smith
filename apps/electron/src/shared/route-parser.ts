/**
 * Route Parser
 *
 * Parses route strings back into structured navigation objects.
 * Used by both the navigate() function and deep link handler.
 *
 * Supports route formats:
 * - Action: action/{name}[/{id}] - Trigger side effects
 * - Compound: {filter}[/session/{sessionId}] - View routes for full navigation state
 */

import type {
  NavigationState,
  SessionFilter,
  SourceFilter,
  AutomationFilter,
  RightSidebarPanel,
  WritingNavigationState,
  WritingSection,
  FeedNavigationState,
  FeedSection,
  WorkbenchNavigationState,
  DrawNavigationState,
  ShoppingNavigationState,
} from './types'
import { isValidSettingsSubpage, type SettingsSubpage } from './settings-registry'
import { buildWritingRoute, parseWritingSegments } from './writing-route'
import { buildFeedRoute, parseFeedSegments } from './feed-route'
import { buildWorkbenchRoute, isWorkbenchFile, isWorkbenchProjectId, parseWorkbenchSegments } from './workbench-route'
import { buildTodosRoute, parseTodosSegments } from './todos-route'
import type { TodosView } from './types'
import { buildDrawRoute, isDrawingSlug, parseDrawSegments } from './draw-route'
import { buildShoppingRoute, isShoppingPageSlug, isShoppingSection, parseShoppingSegments } from './shopping-route'

/** Compound details ({ type, id }) back to Writing details. */
function writingDetails(details: { type: string; id: string } | null): WritingNavigationState['details'] {
  if (!details) return null
  if (details.type === 'draft') return { type: 'draft', path: details.id }
  if (details.type === 'day') return { type: 'day', date: details.id }
  return null
}

/** Compound details ({ type, id }) back to Feed details. */
function feedDetails(details: { type: string; id: string } | null): FeedNavigationState['details'] {
  if (!details) return null
  if (details.type === 'item') return { type: 'item', id: details.id }
  if (details.type === 'topic') return { type: 'topic', slug: details.id }
  return null
}

function feedCompoundDetails(details: FeedNavigationState['details']): { type: string; id: string } | null {
  if (!details) return null
  return { type: details.type, id: details.type === 'item' ? details.id : details.slug }
}

/** Workbench details to the compound route's `details` plus `workbenchFile` */
function workbenchCompound(details: WorkbenchNavigationState['details']): Pick<ParsedCompoundRoute, 'details' | 'workbenchFile'> {
  if (!details) return { details: null }
  return { details: { type: 'project', id: details.projectId }, ...(details.file ? { workbenchFile: details.file } : {}) }
}

/** The compound route back to Workbench details */
function workbenchDetails(compound: Pick<ParsedCompoundRoute, 'details' | 'workbenchFile'>): WorkbenchNavigationState['details'] {
  if (!compound.details || compound.details.type !== 'project') return null
  return { type: 'project', projectId: compound.details.id, ...(compound.workbenchFile ? { file: compound.workbenchFile } : {}) }
}

/** Draw details to the compound route's `details` */
function drawCompound(details: DrawNavigationState['details']): Pick<ParsedCompoundRoute, 'details'> {
  return { details: details ? { type: 'drawing', id: details.slug } : null }
}

/** The compound route back to Draw details */
function drawDetails(compound: Pick<ParsedCompoundRoute, 'details'>): DrawNavigationState['details'] {
  if (!compound.details || compound.details.type !== 'drawing' || !isDrawingSlug(compound.details.id)) return null
  return { type: 'drawing', slug: compound.details.id }
}

/** Shopping details to the compound route's `details` */
function shoppingCompound(details: ShoppingNavigationState['details']): Pick<ParsedCompoundRoute, 'details'> {
  if (!details) return { details: null }
  return { details: details.type === 'page' ? { type: 'page', id: details.slug } : { type: 'section', id: details.section } }
}

/** The compound route back to Shopping details */
function shoppingDetails(compound: Pick<ParsedCompoundRoute, 'details'>): ShoppingNavigationState['details'] {
  const d = compound.details
  if (!d) return null
  if (d.type === 'page' && isShoppingPageSlug(d.id)) return { type: 'page', slug: d.id }
  if (d.type === 'section' && isShoppingSection(d.id)) return { type: 'section', section: d.id }
  return null
}

// =============================================================================
// Route Types
// =============================================================================

export type RouteType = 'action' | 'view'

export interface ParsedRoute {
  type: RouteType
  name: string
  id?: string
  params: Record<string, string>
}

// =============================================================================
// Compound Route Types (new format)
// =============================================================================

export type NavigatorType = 'home' | 'todos' | 'sessions' | 'sources' | 'skills' | 'automations' | 'projects' | 'pages' | 'writing' | 'feed' | 'workbench' | 'draw' | 'shopping' | 'settings'

export interface ParsedCompoundRoute {
  /** The navigator type */
  navigator: NavigatorType
  /** Session filter (only for sessions navigator) */
  sessionFilter?: SessionFilter
  /** Source filter (only for sources navigator) */
  sourceFilter?: SourceFilter
  /** Automation filter (only for automations navigator) */
  automationFilter?: AutomationFilter
  /** Sessions presentation mode (only for sessions navigator). 'board' = Kanban view. */
  viewMode?: 'list' | 'board'
  /** Writing section (only for the writing navigator) */
  writingSection?: WritingSection
  /** Feed section (only for the feed navigator) */
  feedSection?: FeedSection
  /** The file on the canvas (only for the workbench navigator, with a project in details) */
  workbenchFile?: string
  /** The part of Tasks shown (only for the todos navigator; none = every open task) */
  todosView?: TodosView
  /** Details page info (null for empty state) */
  details: {
    type: string
    id: string
  } | null
}

// =============================================================================
// Compound Route Parsing
// =============================================================================

/**
 * Known prefixes that indicate a compound route
 */
const COMPOUND_ROUTE_PREFIXES = [
  'home', 'todos', 'allSessions', 'flagged', 'archived', 'state', 'label', 'view', 'board', 'sources', 'skills', 'automations', 'projects', 'pages', 'writing', 'feed', 'workbench', 'draw', 'shopping', 'settings'
]

/**
 * Check if a route is a compound route (new format)
 */
export function isCompoundRoute(route: string): boolean {
  const firstSegment = route.split('?')[0].split('/')[0]
  return COMPOUND_ROUTE_PREFIXES.includes(firstSegment)
}

/**
 * Parse a compound route into structured navigation
 *
 * Examples:
 *   'allSessions' -> { navigator: 'sessions', sessionFilter: { kind: 'allSessions' }, details: null }
 *   'allSessions/session/abc123' -> { navigator: 'sessions', sessionFilter: { kind: 'allSessions' }, details: { type: 'session', id: 'abc123' } }
 *   'flagged/session/abc123' -> { navigator: 'sessions', sessionFilter: { kind: 'flagged' }, details: { type: 'session', id: 'abc123' } }
 *   'sources' -> { navigator: 'sources', details: null }
 *   'sources/api' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'api' }, details: null }
 *   'sources/mcp' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'mcp' }, details: null }
 *   'sources/local' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'local' }, details: null }
 *   'sources/source/github' -> { navigator: 'sources', details: { type: 'source', id: 'github' } }
 *   'sources/api/source/gmail' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'api' }, details: { type: 'source', id: 'gmail' } }
 *   'settings' -> { navigator: 'settings', details: null }  // navigator-only view
 *   'settings/shortcuts' -> { navigator: 'settings', details: { type: 'shortcuts', id: 'shortcuts' } }
 */
export function parseCompoundRoute(route: string): ParsedCompoundRoute | null {
  // Compound routes are pure slash-segment paths; defensively strip any query tail
  // so a stray `?x=y` never leaks into segment parsing (e.g. into a labelId).
  const [pathPart] = route.split('?')
  const segments = pathPart.split('/').filter(Boolean)
  if (segments.length === 0) return null

  const first = segments[0]

  // Kanban board — standalone route. A view of all sessions in board mode.
  // Encoded as its own prefix (not `allSessions/board`) so it never collides
  // with the positional `{filter}/session/{id}` detail parsing below.
  if (first === 'board') {
    return {
      navigator: 'sessions',
      sessionFilter: { kind: 'allSessions' },
      viewMode: 'board',
      details: null,
    }
  }

  // Settings navigator
  if (first === 'settings') {
    const subpage = segments[1]
    if (subpage === undefined) {
      // Bare `settings` route — navigator-only view (compact) / App fallback (desktop).
      return { navigator: 'settings', details: null }
    }
    if (!isValidSettingsSubpage(subpage)) return null
    return {
      navigator: 'settings',
      details: { type: subpage, id: subpage },
    }
  }

  // Sources navigator - supports type filters (api, mcp, local)
  if (first === 'sources') {
    if (segments.length === 1) {
      return { navigator: 'sources', details: null }
    }

    // Check for type filter: sources/api, sources/mcp, sources/local
    const validSourceTypes = ['api', 'mcp', 'local']
    if (validSourceTypes.includes(segments[1])) {
      const sourceType = segments[1] as 'api' | 'mcp' | 'local'
      const sourceFilter: SourceFilter = { kind: 'type', sourceType }

      // Check for source selection within filtered view: sources/api/source/{sourceSlug}
      if (segments[2] === 'source' && segments[3]) {
        return {
          navigator: 'sources',
          sourceFilter,
          details: { type: 'source', id: segments[3] },
        }
      }

      // Just the filter, no selection
      return { navigator: 'sources', sourceFilter, details: null }
    }

    // Unfiltered source selection: sources/source/{sourceSlug}
    if (segments[1] === 'source' && segments[2]) {
      return {
        navigator: 'sources',
        details: { type: 'source', id: segments[2] },
      }
    }

    return null
  }

  // Skills navigator
  if (first === 'skills') {
    if (segments.length === 1) {
      return { navigator: 'skills', details: null }
    }

    // skills/skill/{skillSlug}
    if (segments[1] === 'skill' && segments[2]) {
      return {
        navigator: 'skills',
        details: { type: 'skill', id: segments[2] },
      }
    }

    return null
  }

  // Projects navigator
  if (first === 'projects') {
    if (segments.length === 1) {
      return { navigator: 'projects', details: null }
    }
    if (segments[1] === 'project' && segments[2]) {
      return {
        navigator: 'projects',
        details: { type: 'project', id: segments[2] },
      }
    }
    return null
  }

  // Writing navigator: section, then an optional draft or day (writing-route.ts)
  if (first === 'writing') {
    const writing = parseWritingSegments(segments.slice(1))
    if (!writing) return null
    return {
      navigator: 'writing',
      writingSection: writing.section,
      details: writing.details
        ? { type: writing.details.type, id: writing.details.type === 'draft' ? writing.details.path : writing.details.date }
        : null,
    }
  }

  // Feed navigator: section, then an optional entry or topic page (feed-route.ts)
  if (first === 'feed') {
    const feed = parseFeedSegments(segments.slice(1))
    if (!feed) return null
    return { navigator: 'feed', feedSection: feed.section, details: feedCompoundDetails(feed.details) }
  }

  // Workbench navigator: Home, or a project and an optional file (workbench-route.ts)
  if (first === 'workbench') {
    const workbench = parseWorkbenchSegments(segments.slice(1))
    if (!workbench) return null
    return { navigator: 'workbench', ...workbenchCompound(workbench.details) }
  }

  // Draw navigator: the drawings, or one drawing (draw-route.ts)
  if (first === 'draw') {
    const draw = parseDrawSegments(segments.slice(1))
    if (!draw) return null
    return { navigator: 'draw', ...drawCompound(draw.details) }
  }

  // Home: the welcome screen, no details
  if (first === 'home') {
    return segments.length === 1 ? { navigator: 'home', details: null } : null
  }

  // Tasks: your own to-dos, a list and a task's details (todos-route.ts)
  if (first === 'todos') {
    const todos = parseTodosSegments(segments.slice(1))
    if (!todos) return null
    return {
      navigator: 'todos',
      ...(todos.view ? { todosView: todos.view } : {}),
      details: todos.details ? { type: 'todo', id: todos.details.key } : null,
    }
  }

  // Shopping navigator: Ask, a section, or one page (shopping-route.ts)
  if (first === 'shopping') {
    const shopping = parseShoppingSegments(segments.slice(1))
    if (!shopping) return null
    return { navigator: 'shopping', ...shoppingCompound(shopping.details) }
  }

  // Pages navigator
  if (first === 'pages') {
    if (segments.length === 1) {
      return { navigator: 'pages', details: null }
    }
    if (segments[1] === 'page' && segments[2]) {
      return {
        navigator: 'pages',
        details: { type: 'page', id: segments[2] },
      }
    }
    return null
  }

  // Automations navigator - supports type filters (scheduled, event, agentic)
  if (first === 'automations') {
    if (segments.length === 1) {
      return { navigator: 'automations', details: null }
    }

    // Check for type filter: automations/scheduled, automations/event, automations/agentic
    const validAutomationTypes = ['scheduled', 'event', 'agentic']
    if (validAutomationTypes.includes(segments[1])) {
      const automationType = segments[1] as 'scheduled' | 'event' | 'agentic'
      const automationFilter: AutomationFilter = { kind: 'type', automationType }

      // Check for automation selection within filtered view: automations/scheduled/automation/{automationId}
      if (segments[2] === 'automation' && segments[3]) {
        return {
          navigator: 'automations',
          automationFilter,
          details: { type: 'automation', id: segments[3] },
        }
      }

      // Just the filter, no selection
      return { navigator: 'automations', automationFilter, details: null }
    }

    // Unfiltered automation selection: automations/automation/{automationId}
    if (segments[1] === 'automation' && segments[2]) {
      return {
        navigator: 'automations',
        details: { type: 'automation', id: segments[2] },
      }
    }

    return null
  }

  // Sessions navigator (allSessions, flagged, state)
  let sessionFilter: SessionFilter
  let detailsStartIndex: number

  switch (first) {
    case 'allSessions':
      sessionFilter = { kind: 'allSessions' }
      detailsStartIndex = 1
      break
    case 'flagged':
      sessionFilter = { kind: 'flagged' }
      detailsStartIndex = 1
      break
    case 'archived':
      sessionFilter = { kind: 'archived' }
      detailsStartIndex = 1
      break
    case 'state':
      if (!segments[1]) return null
      // Cast is safe because we're constructing from URL
      sessionFilter = { kind: 'state', stateId: segments[1] as SessionFilter & { kind: 'state' } extends { stateId: infer T } ? T : never }
      detailsStartIndex = 2
      break
    case 'label':
      if (!segments[1]) return null
      // Label IDs are URL-decoded (simple slugs, no special characters expected)
      sessionFilter = { kind: 'label', labelId: decodeURIComponent(segments[1]) }
      detailsStartIndex = 2
      break
    case 'view':
      if (!segments[1]) return null
      sessionFilter = { kind: 'view', viewId: decodeURIComponent(segments[1]) }
      detailsStartIndex = 2
      break
    default:
      return null
  }

  // Check for details
  if (segments.length > detailsStartIndex) {
    const detailsType = segments[detailsStartIndex]
    const detailsId = segments[detailsStartIndex + 1]
    if (detailsType === 'session' && detailsId) {
      return {
        navigator: 'sessions',
        sessionFilter,
        details: { type: 'session', id: detailsId },
      }
    }
  }

  return {
    navigator: 'sessions',
    sessionFilter,
    details: null,
  }
}

/**
 * Build a compound route string from parsed state
 */
export function buildCompoundRoute(parsed: ParsedCompoundRoute): string {
  if (parsed.navigator === 'settings') {
    if (!parsed.details) return 'settings'
    return `settings/${parsed.details.type}`
  }

  if (parsed.navigator === 'sources') {
    // Build base from filter (sources, sources/api, sources/mcp, sources/local)
    let base = 'sources'
    if (parsed.sourceFilter?.kind === 'type') {
      base = `sources/${parsed.sourceFilter.sourceType}`
    }
    if (!parsed.details) return base
    return `${base}/source/${parsed.details.id}`
  }

  if (parsed.navigator === 'skills') {
    if (!parsed.details) return 'skills'
    return `skills/skill/${parsed.details.id}`
  }

  if (parsed.navigator === 'automations') {
    // Build base from filter (automations, automations/scheduled, automations/event, automations/agentic)
    let base = 'automations'
    if (parsed.automationFilter?.kind === 'type') {
      base = `automations/${parsed.automationFilter.automationType}`
    }
    if (!parsed.details) return base
    return `${base}/automation/${parsed.details.id}`
  }

  if (parsed.navigator === 'projects') {
    if (!parsed.details) return 'projects'
    return `projects/project/${parsed.details.id}`
  }

  if (parsed.navigator === 'pages') {
    if (!parsed.details) return 'pages'
    return `pages/page/${parsed.details.id}`
  }

  if (parsed.navigator === 'writing') {
    return buildWritingRoute(parsed.writingSection ?? 'today', writingDetails(parsed.details))
  }

  if (parsed.navigator === 'feed') {
    return buildFeedRoute(parsed.feedSection ?? 'topics', feedDetails(parsed.details))
  }

  if (parsed.navigator === 'workbench') {
    return buildWorkbenchRoute(workbenchDetails(parsed))
  }

  if (parsed.navigator === 'draw') {
    return buildDrawRoute(drawDetails(parsed))
  }

  if (parsed.navigator === 'shopping') {
    return buildShoppingRoute(shoppingDetails(parsed))
  }

  if (parsed.navigator === 'home') return 'home'
  if (parsed.navigator === 'todos') {
    return buildTodosRoute({ view: parsed.todosView, details: parsed.details ? { type: 'todo', key: parsed.details.id } : null })
  }

  // Sessions navigator
  // Board is a standalone view of all sessions; emit its own prefix.
  if (parsed.viewMode === 'board') return 'board'

  let base: string
  const filter = parsed.sessionFilter
  if (!filter) return 'allSessions'

  switch (filter.kind) {
    case 'allSessions':
      base = 'allSessions'
      break
    case 'flagged':
      base = 'flagged'
      break
    case 'archived':
      base = 'archived'
      break
    case 'state':
      base = `state/${filter.stateId}`
      break
    case 'label':
      base = `label/${encodeURIComponent(filter.labelId)}`
      break
    case 'view':
      base = `view/${encodeURIComponent(filter.viewId)}`
      break
    default:
      base = 'allSessions'
  }

  if (!parsed.details) return base
  return `${base}/session/${parsed.details.id}`
}

// =============================================================================
// Route Parsing
// =============================================================================

/**
 * Parse a route string into structured navigation
 *
 * Examples:
 *   'allSessions' -> { type: 'view', name: 'allSessions', params: {} }
 *   'allSessions/session/abc123' -> { type: 'view', name: 'session', id: 'abc123', params: { filter: 'allSessions' } }
 *   'settings/shortcuts' -> { type: 'view', name: 'shortcuts', params: {} }
 *   'action/new-session' -> { type: 'action', name: 'new-session', params: {} }
 */
export function parseRoute(route: string): ParsedRoute | null {
  try {
    // Check if this is a compound route (preferred format)
    if (isCompoundRoute(route)) {
      const compound = parseCompoundRoute(route)
      if (compound) {
        return convertCompoundToViewRoute(compound)
      }
    }

    // Parse action routes: action/{name}[/{id}]
    const [pathPart, queryPart] = route.split('?')
    const segments = pathPart.split('/').filter(Boolean)

    if (segments.length < 2) {
      return null
    }

    const type = segments[0]
    if (type !== 'action') {
      return null
    }

    const name = segments[1]
    const id = segments[2]

    // Parse query params
    const params: Record<string, string> = {}
    if (queryPart) {
      const searchParams = new URLSearchParams(queryPart)
      searchParams.forEach((value, key) => {
        params[key] = value
      })
    }

    return { type: 'action', name, id, params }
  } catch {
    return null
  }
}

/**
 * Convert a parsed compound route to ParsedRoute format (type: 'view')
 */
function convertCompoundToViewRoute(compound: ParsedCompoundRoute): ParsedRoute {
  // Settings
  if (compound.navigator === 'settings') {
    const subpage = compound.details?.type || 'app'
    if (subpage === 'app') {
      return { type: 'view', name: 'settings', params: {} }
    }
    return { type: 'view', name: subpage, params: {} }
  }

  // Sources
  if (compound.navigator === 'sources') {
    if (!compound.details) {
      return { type: 'view', name: 'sources', params: {} }
    }
    return { type: 'view', name: 'source-info', id: compound.details.id, params: {} }
  }

  // Skills
  if (compound.navigator === 'skills') {
    if (!compound.details) {
      return { type: 'view', name: 'skills', params: {} }
    }
    return { type: 'view', name: 'skill-info', id: compound.details.id, params: {} }
  }

  // Automations
  if (compound.navigator === 'automations') {
    if (!compound.details) {
      return { type: 'view', name: 'automations', params: {} }
    }
    return { type: 'view', name: 'automation-info', id: compound.details.id, params: {} }
  }

  // Projects
  if (compound.navigator === 'projects') {
    if (!compound.details) {
      return { type: 'view', name: 'projects', params: {} }
    }
    return { type: 'view', name: 'project-info', id: compound.details.id, params: {} }
  }

  // Writing
  if (compound.navigator === 'writing') {
    const params: Record<string, string> = { section: compound.writingSection ?? 'today' }
    if (compound.details) params[compound.details.type] = compound.details.id
    return { type: 'view', name: 'writing', params }
  }

  // Feed
  if (compound.navigator === 'feed') {
    const params: Record<string, string> = { section: compound.feedSection ?? 'topics' }
    if (compound.details) params[compound.details.type] = compound.details.id
    return { type: 'view', name: 'feed', params }
  }

  // Workbench
  if (compound.navigator === 'workbench') {
    const params: Record<string, string> = {}
    if (compound.details) params.project = compound.details.id
    if (compound.details && compound.workbenchFile) params.file = compound.workbenchFile
    return { type: 'view', name: 'workbench', params }
  }

  // Draw
  if (compound.navigator === 'draw') {
    return { type: 'view', name: 'draw', params: compound.details ? { drawing: compound.details.id } : {} }
  }

  // Home
  if (compound.navigator === 'home') {
    return { type: 'view', name: 'home', params: {} }
  }

  // Tasks
  if (compound.navigator === 'todos') {
    return {
      type: 'view',
      name: 'todos',
      params: { ...(compound.todosView ? { view: compound.todosView } : {}), ...(compound.details ? { task: compound.details.id } : {}) },
    }
  }

  // Shopping
  if (compound.navigator === 'shopping') {
    const d = shoppingDetails(compound)
    return { type: 'view', name: 'shopping', params: !d ? {} : d.type === 'page' ? { page: d.slug } : { section: d.section } }
  }

  // Pages
  if (compound.navigator === 'pages') {
    if (!compound.details) {
      return { type: 'view', name: 'pages', params: {} }
    }
    return { type: 'view', name: 'page-info', id: compound.details.id, params: {} }
  }

  // Sessions
  if (compound.sessionFilter) {
    const filter = compound.sessionFilter
    if (compound.details) {
      return {
        type: 'view',
        name: 'session',
        id: compound.details.id,
        params: {
          filter: filter.kind,
          ...(filter.kind === 'state' ? { stateId: filter.stateId } : {}),
          ...(filter.kind === 'label' ? { labelId: filter.labelId } : {}),
          ...(filter.kind === 'view' ? { viewId: filter.viewId } : {}),
        },
      }
    }
    return {
      type: 'view',
      name: filter.kind,
      id: filter.kind === 'state' ? filter.stateId : (filter.kind === 'label' ? filter.labelId : (filter.kind === 'view' ? filter.viewId : undefined)),
      params: {},
    }
  }

  return { type: 'view', name: 'allSessions', params: {} }
}

// =============================================================================
// NavigationState Parsing (new unified system)
// =============================================================================

/**
 * Parse a route string directly to NavigationState (the unified state)
 *
 * This is the preferred way to parse routes - returns the unified state that
 * determines all 3 panels (sidebar, navigator, main content).
 *
 * Supports:
 * - Compound routes: allSessions, allSessions/session/abc, sources, sources/source/github, settings/shortcuts
 * - Right sidebar param: ?sidebar=files or ?sidebar=history
 *
 * Returns null for action routes (they don't map to a navigation state) and invalid routes.
 */
export function parseRouteToNavigationState(
  route: string,
  sidebarParam?: string
): NavigationState | null {
  // Parse compound routes
  if (isCompoundRoute(route)) {
    const compound = parseCompoundRoute(route)
    if (compound) {
      const state = convertCompoundToNavigationState(compound)
      // Add rightSidebar if param provided
      const rightSidebar = parseRightSidebarParam(sidebarParam)
      if (rightSidebar) {
        return { ...state, rightSidebar }
      }
      return state
    }
  }

  // Parse as route (may be action or view)
  const parsed = parseRoute(route)
  if (!parsed) return null

  // Actions don't map to navigation state
  if (parsed.type === 'action') return null

  // Convert view routes to NavigationState
  const state = convertParsedRouteToNavigationState(parsed)
  if (state) {
    // Add rightSidebar if param provided
    const rightSidebar = parseRightSidebarParam(sidebarParam)
    if (rightSidebar) {
      return { ...state, rightSidebar }
    }
  }
  return state
}

/**
 * Convert a ParsedCompoundRoute to NavigationState
 */
function convertCompoundToNavigationState(compound: ParsedCompoundRoute): NavigationState {
  // Settings
  if (compound.navigator === 'settings') {
    if (!compound.details) {
      return { navigator: 'settings', subpage: null }
    }
    return { navigator: 'settings', subpage: compound.details.type as SettingsSubpage }
  }

  // Sources - include filter if present
  if (compound.navigator === 'sources') {
    if (!compound.details) {
      return {
        navigator: 'sources',
        filter: compound.sourceFilter,
        details: null,
      }
    }
    return {
      navigator: 'sources',
      filter: compound.sourceFilter,
      details: { type: 'source', sourceSlug: compound.details.id },
    }
  }

  // Skills
  if (compound.navigator === 'skills') {
    if (!compound.details) {
      return { navigator: 'skills', details: null }
    }
    return {
      navigator: 'skills',
      details: { type: 'skill', skillSlug: compound.details.id },
    }
  }

  // Automations - include filter if present
  if (compound.navigator === 'automations') {
    if (!compound.details) {
      return {
        navigator: 'automations',
        filter: compound.automationFilter,
        details: null,
      }
    }
    return {
      navigator: 'automations',
      filter: compound.automationFilter,
      details: { type: 'automation', automationId: compound.details.id },
    }
  }

  // Projects
  if (compound.navigator === 'projects') {
    if (!compound.details) {
      return { navigator: 'projects', details: null }
    }
    return {
      navigator: 'projects',
      details: { type: 'project', projectSlug: compound.details.id },
    }
  }

  // Writing
  if (compound.navigator === 'writing') {
    return { navigator: 'writing', section: compound.writingSection ?? 'today', details: writingDetails(compound.details) }
  }

  // Feed
  if (compound.navigator === 'feed') {
    return { navigator: 'feed', section: compound.feedSection ?? 'topics', details: feedDetails(compound.details) }
  }

  // Workbench
  if (compound.navigator === 'workbench') {
    return { navigator: 'workbench', details: workbenchDetails(compound) }
  }

  // Draw
  if (compound.navigator === 'draw') {
    return { navigator: 'draw', details: drawDetails(compound) }
  }

  // Shopping
  if (compound.navigator === 'shopping') {
    return { navigator: 'shopping', details: shoppingDetails(compound) }
  }

  // Home
  if (compound.navigator === 'home') {
    return { navigator: 'home', details: null }
  }

  // Tasks
  if (compound.navigator === 'todos') {
    return {
      navigator: 'todos',
      ...(compound.todosView ? { view: compound.todosView } : {}),
      details: compound.details ? { type: 'todo', key: compound.details.id } : null,
    }
  }

  // Pages
  if (compound.navigator === 'pages') {
    if (!compound.details) {
      return { navigator: 'pages', details: null }
    }
    return {
      navigator: 'pages',
      details: { type: 'page', pageSlug: compound.details.id },
    }
  }

  // Sessions
  const filter = compound.sessionFilter || { kind: 'allSessions' as const }
  if (compound.details) {
    return {
      navigator: 'sessions',
      filter,
      details: { type: 'session', sessionId: compound.details.id },
    }
  }
  return {
    navigator: 'sessions',
    filter,
    viewMode: compound.viewMode,
    details: null,
  }
}

/**
 * Convert a ParsedRoute (view type) to NavigationState
 */
function convertParsedRouteToNavigationState(parsed: ParsedRoute): NavigationState | null {
  // Only handle view routes (compound routes converted to view type)
  if (parsed.type !== 'view') {
    return null
  }

  switch (parsed.name) {
    case 'settings':
      return { navigator: 'settings', subpage: 'app' }
    case 'workspace':
      return { navigator: 'settings', subpage: 'workspace' }
    case 'permissions':
      return { navigator: 'settings', subpage: 'permissions' }
    case 'labels':
      return { navigator: 'settings', subpage: 'labels' }
    case 'shortcuts':
      return { navigator: 'settings', subpage: 'shortcuts' }
    case 'preferences':
      return { navigator: 'settings', subpage: 'preferences' }
    case 'sources':
      return { navigator: 'sources', details: null }
    case 'source-info':
      if (parsed.id) {
        return {
          navigator: 'sources',
          details: {
            type: 'source',
            sourceSlug: parsed.id,
          },
        }
      }
      return { navigator: 'sources', details: null }
    case 'skills':
      return { navigator: 'skills', details: null }
    case 'skill-info':
      if (parsed.id) {
        return {
          navigator: 'skills',
          details: {
            type: 'skill',
            skillSlug: parsed.id,
          },
        }
      }
      return { navigator: 'skills', details: null }
    case 'automations':
      return { navigator: 'automations', details: null }
    case 'automation-info':
      if (parsed.id) {
        return {
          navigator: 'automations',
          details: {
            type: 'automation',
            automationId: parsed.id,
          },
        }
      }
      return { navigator: 'automations', details: null }
    case 'projects':
      return { navigator: 'projects', details: null }
    case 'project-info':
      if (parsed.id) {
        return {
          navigator: 'projects',
          details: { type: 'project', projectSlug: parsed.id },
        }
      }
      return { navigator: 'projects', details: null }
    case 'writing': {
      const section = (parsed.params.section || 'today') as WritingSection
      const details = parsed.params.draft
        ? { type: 'draft' as const, path: parsed.params.draft }
        : parsed.params.day ? { type: 'day' as const, date: parsed.params.day } : null
      return { navigator: 'writing', section, details }
    }
    case 'feed': {
      const section = (parsed.params.section || 'topics') as FeedSection
      const details = parsed.params.item
        ? { type: 'item' as const, id: parsed.params.item }
        : parsed.params.topic ? { type: 'topic' as const, slug: parsed.params.topic } : null
      return { navigator: 'feed', section, details }
    }
    case 'workbench': {
      const projectId = parsed.params.project
      if (!projectId || !isWorkbenchProjectId(projectId)) return { navigator: 'workbench', details: null }
      const file = parsed.params.file && isWorkbenchFile(parsed.params.file) ? parsed.params.file : undefined
      return { navigator: 'workbench', details: { type: 'project', projectId, ...(file ? { file } : {}) } }
    }
    case 'draw': {
      const slug = parsed.params.drawing
      return { navigator: 'draw', details: slug && isDrawingSlug(slug) ? { type: 'drawing', slug } : null }
    }
    case 'home':
      return { navigator: 'home', details: null }
    case 'todos':
      return { navigator: 'todos', details: null }
    case 'shopping': {
      const { page, section } = parsed.params
      if (page && isShoppingPageSlug(page)) return { navigator: 'shopping', details: { type: 'page', slug: page } }
      if (section && isShoppingSection(section)) return { navigator: 'shopping', details: { type: 'section', section } }
      return { navigator: 'shopping', details: null }
    }
    case 'pages':
      return { navigator: 'pages', details: null }
    case 'page-info':
      if (parsed.id) {
        return {
          navigator: 'pages',
          details: { type: 'page', pageSlug: parsed.id },
        }
      }
      return { navigator: 'pages', details: null }
    case 'session':
      if (parsed.id) {
        // Reconstruct filter from params
        const filterKind = (parsed.params.filter || 'allSessions') as SessionFilter['kind']
        let filter: SessionFilter
        if (filterKind === 'state' && parsed.params.stateId) {
          filter = { kind: 'state', stateId: parsed.params.stateId }
        } else if (filterKind === 'label' && parsed.params.labelId) {
          filter = { kind: 'label', labelId: parsed.params.labelId }
        } else if (filterKind === 'view' && parsed.params.viewId) {
          filter = { kind: 'view', viewId: parsed.params.viewId }
        } else {
          filter = { kind: filterKind as 'allSessions' | 'flagged' | 'archived' }
        }
        return {
          navigator: 'sessions',
          filter,
          details: { type: 'session', sessionId: parsed.id },
        }
      }
      return { navigator: 'sessions', filter: { kind: 'allSessions' }, details: null }
    case 'allSessions':
      return {
        navigator: 'sessions',
        filter: { kind: 'allSessions' },
        details: null,
      }
    case 'flagged':
      return {
        navigator: 'sessions',
        filter: { kind: 'flagged' },
        details: null,
      }
    case 'archived':
      return {
        navigator: 'sessions',
        filter: { kind: 'archived' },
        details: null,
      }
    case 'state':
      if (parsed.id) {
        return {
          navigator: 'sessions',
          filter: { kind: 'state', stateId: parsed.id },
          details: null,
        }
      }
      return { navigator: 'sessions', filter: { kind: 'allSessions' }, details: null }
    case 'label':
      if (parsed.id) {
        return {
          navigator: 'sessions',
          filter: { kind: 'label', labelId: parsed.id },
          details: null,
        }
      }
      return { navigator: 'sessions', filter: { kind: 'allSessions' }, details: null }
    case 'view':
      if (parsed.id) {
        return {
          navigator: 'sessions',
          filter: { kind: 'view', viewId: parsed.id },
          details: null,
        }
      }
      return { navigator: 'sessions', filter: { kind: 'allSessions' }, details: null }
    default:
      return null
  }
}

/**
 * Convert NavigationState to ParsedCompoundRoute
 */
function navigationStateToCompoundRoute(state: NavigationState): ParsedCompoundRoute {
  if (state.navigator === 'settings') {
    if (state.subpage === null) {
      return { navigator: 'settings', details: null }
    }
    return {
      navigator: 'settings',
      details: { type: state.subpage, id: state.subpage },
    }
  }

  if (state.navigator === 'sources') {
    return {
      navigator: 'sources',
      sourceFilter: state.filter ?? undefined,
      details: state.details ? { type: 'source', id: state.details.sourceSlug } : null,
    }
  }

  if (state.navigator === 'skills') {
    return {
      navigator: 'skills',
      details: state.details?.type === 'skill' ? { type: 'skill', id: state.details.skillSlug } : null,
    }
  }

  if (state.navigator === 'automations') {
    return {
      navigator: 'automations',
      automationFilter: state.filter ?? undefined,
      details: state.details ? { type: 'automation', id: state.details.automationId } : null,
    }
  }

  if (state.navigator === 'projects') {
    return {
      navigator: 'projects',
      details: state.details ? { type: 'project', id: state.details.projectSlug } : null,
    }
  }

  if (state.navigator === 'writing') {
    return {
      navigator: 'writing',
      writingSection: state.section,
      details: state.details
        ? { type: state.details.type, id: state.details.type === 'draft' ? state.details.path : state.details.date }
        : null,
    }
  }

  if (state.navigator === 'feed') {
    return { navigator: 'feed', feedSection: state.section, details: feedCompoundDetails(state.details) }
  }

  if (state.navigator === 'workbench') {
    return { navigator: 'workbench', ...workbenchCompound(state.details) }
  }

  if (state.navigator === 'draw') {
    return { navigator: 'draw', ...drawCompound(state.details) }
  }

  if (state.navigator === 'shopping') {
    return { navigator: 'shopping', ...shoppingCompound(state.details) }
  }

  if (state.navigator === 'home') {
    return { navigator: 'home', details: null }
  }

  if (state.navigator === 'todos') {
    return {
      navigator: 'todos',
      ...(state.view ? { todosView: state.view } : {}),
      details: state.details ? { type: 'todo', id: state.details.key } : null,
    }
  }

  if (state.navigator === 'pages') {
    return {
      navigator: 'pages',
      details: state.details ? { type: 'page', id: state.details.pageSlug } : null,
    }
  }

  // Sessions
  return {
    navigator: 'sessions',
    sessionFilter: state.filter,
    viewMode: state.viewMode,
    details: state.details ? { type: 'session', id: state.details.sessionId } : null,
  }
}

/**
 * Build a route string from NavigationState
 */
export function buildRouteFromNavigationState(state: NavigationState): string {
  return buildCompoundRoute(navigationStateToCompoundRoute(state))
}

// =============================================================================
// Right Sidebar Param Parsing
// =============================================================================

/**
 * Parse right sidebar param from URL query string
 *
 * Examples:
 *   'history' -> { type: 'history' }
 *   'files' -> { type: 'files' }
 *   'files/src/main.ts' -> { type: 'files', path: 'src/main.ts' }
 *   'none' -> { type: 'none' }
 */
export function parseRightSidebarParam(sidebarStr?: string): RightSidebarPanel | undefined {
  if (!sidebarStr) return undefined

  if (sidebarStr === 'history') {
    return { type: 'history' }
  }
  if (sidebarStr.startsWith('files')) {
    const path = sidebarStr.substring(6) // Remove 'files/' prefix
    return { type: 'files', path: path || undefined }
  }
  if (sidebarStr === 'none') {
    return { type: 'none' }
  }

  return undefined
}

/**
 * Build right sidebar param for URL query string
 *
 * Returns undefined for 'none' type (omit from URL to keep URLs clean)
 */
export function buildRightSidebarParam(panel?: RightSidebarPanel): string | undefined {
  if (!panel || panel.type === 'none') return undefined

  switch (panel.type) {
    case 'history':
      return 'history'
    case 'files':
      return panel.path ? `files/${panel.path}` : 'files'
    default:
      return undefined
  }
}
