/**
 * `tiny-todo://` links — the two-way handle between a code project and the
 * todo project that tracks it.
 *
 *   tiny-todo://projects/<project-key>/tasks
 *   tiny-todo://projects/<project-key>/tasks/<task-id>
 *   tiny-todo://projects/<project-key>/<tab>                 (Stage 60)
 *   tiny-todo://projects/<project-key>/proposals/<proposal-id> (Stage 60)
 *   tiny-todo://projects/<project-key>/stages/<stage-file>  (Stage 85)
 *   tiny-todo://projects/<project-key>/research/<report-file> (Research URI)
 *   tiny-todo://memos/<memo-id>
 *   tiny-todo://projects/<project-key>/tasks/<task-id>/memos/<memo-id>
 *   tiny-todo://skills/<skill-id>
 *   tiny-todo://today                                        (Stage 60)
 *   tiny-todo://areas/<area-id> · tiny-todo://tags/<tag-id>  (Stage 60)
 *
 * `<project-key>` is the project's stable `key` (a slug), falling back to its
 * internal id for libraries written before keys existed.
 *
 * Stage 60 — `TodoRoute` is the typed contract; `parseTodoRoute` /
 * `buildTodoRouteUri` / `routeHash` / `parseRouteHash` are the canonical entry
 * points. `parseTodoUri` + `TodoLink` stay as the legacy resource view used by
 * markdown chips, MCP resource reads and old callers.
 */

export const TODO_SCHEME = 'tiny-todo'

export interface TodoLink {
  /** project key or id, when the link names one */
  project: string | null
  /** task id, when the link points at a single to-do */
  taskId: string | null
  /** memo id, when the link opens a markdown memo */
  memoId: string | null
  /** catalog skill id, when the link opens a skill in the Skill browser */
  skillId: string | null
}

/** Lowercase ASCII slug; falls back to the id for non-Latin titles. */
export function slugify(input: string, fallback = ''): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/['’"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
  return slug || fallback
}

export function projectRef(project: { id: string; key?: string | null }): string {
  return project.key && project.key.length > 0 ? project.key : project.id
}

export function projectUri(project: { id: string; key?: string | null }): string {
  return `${TODO_SCHEME}://projects/${encodeURIComponent(projectRef(project))}/tasks`
}

export function taskUri(
  project: { id: string; key?: string | null } | null,
  taskId: string,
): string {
  if (!project) return `${TODO_SCHEME}://tasks/${encodeURIComponent(taskId)}`
  return `${projectUri(project)}/${encodeURIComponent(taskId)}`
}

export function memoUri(memoId: string): string {
  return `${TODO_SCHEME}://memos/${encodeURIComponent(memoId)}`
}

/* ── Stage 60 — typed route contract ─────────────────────────────────────── */

export const TODO_VIEW_KINDS = [
  'decisions',
  'inbox',
  'today',
  'upcoming',
  'anytime',
  'someday',
  'logbook',
  'kanban',
  'blackboard',
  'skills',
  'links',
] as const
export type TodoViewKind = (typeof TODO_VIEW_KINDS)[number]

/**
 * Mirrors `ProjectTab` / `ProjectView` TABS. Shared code cannot import the
 * store (the backend imports this module too), so a test keeps the two lists
 * in sync.
 */
export const TODO_PROJECT_TABS = [
  'board',
  'home',
  'list',
  'research',
  'proposals',
  'git',
  'stages',
  'skills',
  'snapshots',
  'code',
] as const
export type TodoProjectTab = (typeof TODO_PROJECT_TABS)[number]

/**
 * Everything `tiny-todo://` can point at, as a discriminated union.
 * `unknown` keeps the raw text so a caller can tell a broken todo link from a
 * plain URL (`parseTodoRoute` returns null for the latter).
 */
export type TodoRouteDateFilter = 'today' | 'week' | 'overdue'
export type TodoRouteStatusFilter = 'open' | 'done'

/**
 * Stage 63 (P1-2) — page state carried in the URL query:
 * search `q`, task filter fields, Agents sub-tab and the open Settings section.
 * All fields are optional so ordinary `tiny-todo://` resource links stay clean.
 */
export interface TodoRouteParams {
  q?: string
  /** filter scope: 'unassigned' or a project id; omitted means all projects */
  scope?: string
  date?: TodoRouteDateFilter
  status?: TodoRouteStatusFilter
  tag?: string
  /** Settings section; presence means the settings dialog is open */
  settings?: string
  /** Entry view hint, e.g. `agent` on a handoff Task URI */
  view?: string
}

type WithParams = { params?: TodoRouteParams }

export type TodoRoute =
  | ({ kind: 'view'; view: TodoViewKind } & WithParams)
  | ({ kind: 'area'; id: string } & WithParams)
  | ({ kind: 'tag'; id: string } & WithParams)
  | ({ kind: 'project'; project: string; tab?: TodoProjectTab } & WithParams)
  | ({ kind: 'proposal'; project: string; proposalId: string } & WithParams)
  | ({ kind: 'stage'; project: string; stage: string } & WithParams)
  | ({ kind: 'research'; project: string; research: string } & WithParams)
  | ({ kind: 'task'; project: string | null; taskId: string } & WithParams)
  | ({ kind: 'memo'; memoId: string; project: string | null; taskId: string | null } & WithParams)
  | ({ kind: 'skill'; skillId: string } & WithParams)
  | ({ kind: 'unknown'; raw: string } & WithParams)

const VIEW_KIND_SET = new Set<string>(TODO_VIEW_KINDS)
const PROJECT_TAB_SET = new Set<string>(TODO_PROJECT_TABS)
const DATE_FILTER_SET = new Set<string>(['today', 'week', 'overdue'])
const STATUS_FILTER_SET = new Set<string>(['open', 'done'])

function parseRouteParams(query: string): TodoRouteParams | undefined {
  if (!query) return undefined
  const search = new URLSearchParams(query)
  const params: TodoRouteParams = {}
  const q = search.get('q')
  if (q) params.q = q
  const scope = search.get('scope')
  if (scope && scope !== 'all') params.scope = scope
  const date = search.get('date')
  if (date && DATE_FILTER_SET.has(date)) params.date = date as TodoRouteDateFilter
  const status = search.get('status')
  if (status && STATUS_FILTER_SET.has(status)) params.status = status as TodoRouteStatusFilter
  const tag = search.get('tag')
  if (tag) params.tag = tag
  const settings = search.get('settings')
  if (settings) params.settings = settings
  const view = search.get('view')
  if (view) params.view = view
  return Object.keys(params).length > 0 ? params : undefined
}

/** Merge query params onto a base route (omitting the field when empty). */
export function withTodoRouteParams(
  route: TodoRoute,
  params: TodoRouteParams | undefined,
): TodoRoute {
  if (route.kind === 'unknown') return route
  const { params: _old, ...base } = route
  const clean: TodoRouteParams = {}
  if (params?.q) clean.q = params.q
  if (params?.scope && params.scope !== 'all') clean.scope = params.scope
  if (params?.date && DATE_FILTER_SET.has(params.date)) clean.date = params.date
  if (params?.status && STATUS_FILTER_SET.has(params.status)) clean.status = params.status
  if (params?.tag) clean.tag = params.tag
  if (params?.settings) clean.settings = params.settings
  if (params?.view) clean.view = params.view
  return (Object.keys(clean).length > 0 ? { ...base, params: clean } : base) as TodoRoute
}

/** Remove one query param (e.g. close the Settings dialog from the URL). */
export function withoutTodoRouteParam(
  route: TodoRoute,
  key: keyof TodoRouteParams,
): TodoRoute {
  if (route.kind === 'unknown' || !route.params || !(key in route.params)) return route
  const next = { ...route.params }
  delete next[key]
  return withTodoRouteParams(route, next)
}

/** Route identity ignoring query params (used to decide push vs replace). */
export function routeBaseKey(route: TodoRoute): string {
  return todoRouteKey(withTodoRouteParams(route, undefined))
}

/** Parse a `tiny-todo://` route; null when the input is not a todo link. */
export function parseTodoRoute(input: string): TodoRoute | null {
  const text = input.trim()
  if (!text.toLowerCase().startsWith(`${TODO_SCHEME}://`)) return null
  const rest = text.slice(TODO_SCHEME.length + 3)
  const withoutHash = rest.split('#')[0]
  const queryAt = withoutHash.indexOf('?')
  const path = queryAt >= 0 ? withoutHash.slice(0, queryAt) : withoutHash
  const query = queryAt >= 0 ? withoutHash.slice(queryAt + 1) : ''
  const base = parseTodoPath(path, text)
  if (!base || base.kind === 'unknown') return base
  const params = parseRouteParams(query)
  return params ? withTodoRouteParams(base, params) : base
}

function parseTodoPath(path: string, text: string): TodoRoute | null {
  let parts: string[]
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return { kind: 'unknown', raw: text }
  }
  const unknown = { kind: 'unknown' as const, raw: text }
  const [first, second, third, fourth, fifth, sixth] = parts

  if (first === 'projects' && second) {
    if (third === 'tasks') {
      if (!fourth) return { kind: 'project', project: second }
      if (fifth === 'memos' && sixth && parts.length === 6) {
        return { kind: 'memo', memoId: sixth, project: second, taskId: fourth }
      }
      if (parts.length === 4) return { kind: 'task', project: second, taskId: fourth }
      return unknown
    }
    if (third === 'proposals') {
      if (!fourth && parts.length === 3) {
        return { kind: 'project', project: second, tab: 'proposals' }
      }
      if (fourth && parts.length === 4) {
        return { kind: 'proposal', project: second, proposalId: fourth }
      }
      return unknown
    }
    if (third === 'stages' && fourth) {
      return { kind: 'stage', project: second, stage: parts.slice(3).join('/') }
    }
    if (third === 'research' && fourth) {
      return { kind: 'research', project: second, research: parts.slice(3).join('/') }
    }
    if (!third && parts.length === 2) return { kind: 'project', project: second }
    if (third && PROJECT_TAB_SET.has(third) && parts.length === 3) {
      return { kind: 'project', project: second, tab: third as TodoProjectTab }
    }
    return unknown
  }

  if (first === 'tasks' && second) {
    if (third === 'memos' && fourth && parts.length === 4) {
      return { kind: 'memo', memoId: fourth, project: null, taskId: second }
    }
    if (parts.length === 2) return { kind: 'task', project: null, taskId: second }
    return unknown
  }

  if (first === 'memos' && second && parts.length === 2) {
    return { kind: 'memo', memoId: second, project: null, taskId: null }
  }

  if (first === 'skills') {
    if (!second && parts.length === 1) return { kind: 'view', view: 'skills' }
    if (second && parts.length === 2) return { kind: 'skill', skillId: second }
    return unknown
  }

  if (first === 'areas' && second && parts.length === 2) return { kind: 'area', id: second }
  if (first === 'tags' && second && parts.length === 2) return { kind: 'tag', id: second }

  if (parts.length === 1 && VIEW_KIND_SET.has(first)) {
    return { kind: 'view', view: first as TodoViewKind }
  }
  return unknown
}

/**
 * Parse a `tiny-todo://` link into the legacy resource shape; null when it
 * isn't a todo link. Non-resource todo routes (views, areas, proposals…) yield
 * an all-null link, matching the old "unknown todo path" behaviour.
 */
export function parseTodoUri(input: string): TodoLink | null {
  const route = parseTodoRoute(input)
  if (!route) return null
  if (route.kind === 'task') {
    return { project: route.project, taskId: route.taskId, memoId: null, skillId: null }
  }
  if (route.kind === 'memo') {
    return { project: route.project, taskId: route.taskId, memoId: route.memoId, skillId: null }
  }
  if (
    route.kind === 'project' ||
    route.kind === 'proposal' ||
    route.kind === 'stage' ||
    route.kind === 'research'
  ) {
    // Legacy callers only know the resource shape: a project-scoped route
    // still names its project.
    return { project: route.project, taskId: null, memoId: null, skillId: null }
  }
  if (route.kind === 'skill') {
    return { project: null, taskId: null, memoId: null, skillId: route.skillId }
  }
  return { project: null, taskId: null, memoId: null, skillId: null }
}

export function viewUri(view: TodoViewKind): string {
  return `${TODO_SCHEME}://${view}`
}

export function areaUri(id: string): string {
  return `${TODO_SCHEME}://areas/${encodeURIComponent(id)}`
}

export function tagUri(id: string): string {
  return `${TODO_SCHEME}://tags/${encodeURIComponent(id)}`
}

export function projectTabUri(
  project: { id: string; key?: string | null } | string,
  tab: TodoProjectTab,
): string {
  const ref = typeof project === 'string' ? project : projectRef(project)
  return `${TODO_SCHEME}://projects/${encodeURIComponent(ref)}/${tab}`
}

export function proposalUri(
  project: { id: string; key?: string | null } | string,
  proposalId: string,
): string {
  const ref = typeof project === 'string' ? project : projectRef(project)
  return `${TODO_SCHEME}://projects/${encodeURIComponent(ref)}/proposals/${encodeURIComponent(proposalId)}`
}

/**
 * Stage 85 — canonical URI for one `Stage/*.md` note. Accepts a bare file
 * name (`Stage84.md`) or a project-relative path (`Stage/Stage84.md`); the
 * canonical form always uses the file name under `/stages/`.
 */
export function stageUri(
  project: { id: string; key?: string | null } | string,
  stageFile: string,
): string {
  const ref = typeof project === 'string' ? project : projectRef(project)
  const file = String(stageFile ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^Stage\//i, '')
  return `${TODO_SCHEME}://projects/${encodeURIComponent(ref)}/stages/${encodeURIComponent(file)}`
}

/**
 * Canonical URI for one `Research/*.md` report. Accepts a bare file name
 * (`report.md`) or a project-relative path (`Research/report.md`); the
 * canonical form always uses the file name under `/research/`.
 */
export function researchUri(
  project: { id: string; key?: string | null } | string,
  reportFile: string,
): string {
  const ref = typeof project === 'string' ? project : projectRef(project)
  const file = String(reportFile ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^Research\//i, '')
  return `${TODO_SCHEME}://projects/${encodeURIComponent(ref)}/research/${encodeURIComponent(file)}`
}

/** Build the canonical URI for a route (unknown keeps its raw input). */
export function buildTodoRouteUri(route: TodoRoute): string {
  const base = buildTodoRouteBaseUri(route)
  if (route.kind === 'unknown' || !route.params) return base
  const search = new URLSearchParams()
  if (route.params.q) search.set('q', route.params.q)
  if (route.params.scope && route.params.scope !== 'all') search.set('scope', route.params.scope)
  if (route.params.date) search.set('date', route.params.date)
  if (route.params.status) search.set('status', route.params.status)
  if (route.params.tag) search.set('tag', route.params.tag)
  if (route.params.settings) search.set('settings', route.params.settings)
  if (route.params.view) search.set('view', route.params.view)
  const query = search.toString()
  return query ? `${base}?${query}` : base
}

function buildTodoRouteBaseUri(route: TodoRoute): string {
  switch (route.kind) {
    case 'view':
      return viewUri(route.view)
    case 'area':
      return areaUri(route.id)
    case 'tag':
      return tagUri(route.id)
    case 'project': {
      const base = `${TODO_SCHEME}://projects/${encodeURIComponent(route.project)}`
      return route.tab ? `${base}/${route.tab}` : base
    }
    case 'proposal':
      return proposalUri(route.project, route.proposalId)
    case 'stage':
      return `${TODO_SCHEME}://projects/${encodeURIComponent(route.project)}/stages/${encodeURIComponent(route.stage)}`
    case 'research':
      return `${TODO_SCHEME}://projects/${encodeURIComponent(route.project)}/research/${encodeURIComponent(route.research)}`
    case 'task':
      return route.project
        ? `${TODO_SCHEME}://projects/${encodeURIComponent(route.project)}/tasks/${encodeURIComponent(route.taskId)}`
        : `${TODO_SCHEME}://tasks/${encodeURIComponent(route.taskId)}`
    case 'memo':
      if (route.project && route.taskId) {
        return `${TODO_SCHEME}://projects/${encodeURIComponent(route.project)}/tasks/${encodeURIComponent(route.taskId)}/memos/${encodeURIComponent(route.memoId)}`
      }
      if (route.taskId) {
        return `${TODO_SCHEME}://tasks/${encodeURIComponent(route.taskId)}/memos/${encodeURIComponent(route.memoId)}`
      }
      return memoUri(route.memoId)
    case 'skill':
      return `${TODO_SCHEME}://skills/${encodeURIComponent(route.skillId)}`
    case 'unknown':
      return route.raw
  }
}

/** Stable identity for history dedupe: canonical URI (unknown keeps its raw). */
export function todoRouteKey(route: TodoRoute): string {
  return route.kind === 'unknown' ? `unknown:${route.raw}` : buildTodoRouteUri(route)
}

/**
 * Browser-hash form of a route: `#/projects/<key>/board`, `#/today`, …
 * Uses the hash (not pathname) so the same code works in a tinyjs webview and
 * in a plain Vite browser tab. Unknown routes have no hash.
 */
export function routeHash(route: TodoRoute): string | null {
  if (route.kind === 'unknown') return null
  return `#/${buildTodoRouteUri(route).slice(`${TODO_SCHEME}://`.length)}`
}

/** Parse `#/projects/<key>/board` back into a route (null for empty hash). */
export function parseRouteHash(hash: string): TodoRoute | null {
  const raw = hash.trim()
  if (!raw || raw === '#' || raw === '#/') return null
  const rest = raw.startsWith('#') ? raw.slice(1) : raw
  const path = rest.replace(/^\/+/, '')
  if (!path) return null
  return parseTodoRoute(`${TODO_SCHEME}://${path}`)
}

/** One run of chat text: plain text, or a todo link that should be clickable. */
export interface TodoUriSegment {
  /** Exact source characters — concatenating every `text` rebuilds the input. */
  text: string
  /** Set when the segment is a todo link the UI may click. */
  href?: string
  /** The source already was markdown `[label](uri)`; markdown renderers leave it as is. */
  markdown?: boolean
}

/**
 * Find `tiny-todo://…` links in plain text, either bare or as markdown
 * `[label](tiny-todo://…)`. Chat bubbles render the result segment by
 * segment, so the original characters (and therefore copy/paste) are kept.
 *
 * The bare form stops at whitespace, quotes, brackets and CJK punctuation;
 * a trailing ASCII full stop/comma/colon/semicolon belongs to the sentence.
 */
const TODO_LINK_RE =
  /\[[^\]\n]+\]\(tiny-todo:\/\/[^)\s]+\)|tiny-todo:\/\/[^\s<>"'()[\]{}，。；：！？、]+/g

export function linkifyTodoUris(text: string): TodoUriSegment[] {
  const segments: TodoUriSegment[] = []
  let cursor = 0
  for (const match of text.matchAll(TODO_LINK_RE)) {
    const raw = match[0]
    const start = match.index ?? 0
    const isMarkdown = !raw.startsWith(`${TODO_SCHEME}://`)
    // A markdown link keeps its brackets; a bare URI drops trailing sentence punctuation.
    const segmentText = isMarkdown ? raw : raw.replace(/[.,;:!?]+$/, '')
    const href = isMarkdown
      ? segmentText.slice(segmentText.indexOf('](') + 2, -1)
      : segmentText
    if (start > cursor) segments.push({ text: text.slice(cursor, start) })
    segments.push(
      isMarkdown
        ? { text: segmentText, href, markdown: true }
        : { text: segmentText, href },
    )
    cursor = start + segmentText.length
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) })
  return segments
}
