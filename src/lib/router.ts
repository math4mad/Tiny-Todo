/**
 * Stage 60 / Stage 62 — derive a canonical route from the current UI state,
 * plus pure helpers for closing overlays and guarding stale/deleted entities.
 *
 * The app's screens are still driven by `ui` (view + selected task / memo /
 * skill + per-project tab + detailOpen). This module is the one place that
 * turns that state into the canonical `TodoRoute` used for the hash and
 * session history.
 */
import type { TaskFilter } from '@/shared/filters'
import {
  projectRef,
  routeBaseKey,
  TODO_PROJECT_TABS,
  TODO_VIEW_KINDS,
  withTodoRouteParams,
  type TodoProjectTab,
  type TodoRoute,
  type TodoRouteParams,
  type TodoViewKind,
} from '@/shared/uri'

export interface RouteProject {
  id: string
  key?: string | null
  deletedAt?: string | null
}

export interface RouteTask {
  id: string
  projectId: string | null
  when?: string | null
  deletedAt?: string | null
}

export interface RouteMemo {
  id: string
  taskId?: string | null
  deletedAt?: string | null
}

export interface RouteProposal {
  id: string
  projectId: string
  deletedAt?: string | null
}

export interface RouteSource {
  view: { kind: string; id?: string }
  projectTabs: Record<string, string>
  selectedTaskId: string | null
  selectedSkillId: string | null
  memoId: string | null
  focusedProposalId: string | null
  /** Stage 85 — Stage doc open on the project's stages tab */
  focusedStage?: string | null
  /** Research URI — report open on the project's research tab */
  focusedResearch?: string | null
  /** P1-5 — Task URI opened with `?view=agent` keeps the hint in the URL */
  agentView?: boolean
  /** false = task dialog is closed even if a task id is still selected */
  detailOpen: boolean
  searchQuery: string
  filter: TaskFilter
  settingsOpen: boolean
  settingsSection: string | null
  projects: RouteProject[]
  tasks: RouteTask[]
}

/** Stage 63 (P1-2) — URL query part derived from the page state. */
export function routeParamsFromSource(source: RouteSource): TodoRouteParams | undefined {
  const params: TodoRouteParams = {}
  if (source.searchQuery) params.q = source.searchQuery
  const { filter } = source
  if (filter.scope.kind === 'unassigned') params.scope = 'unassigned'
  else if (filter.scope.kind === 'project') params.scope = filter.scope.id
  if (filter.date !== 'any') params.date = filter.date
  if (filter.status !== 'any') params.status = filter.status
  if (filter.tagId) params.tag = filter.tagId
  if (source.settingsOpen) params.settings = source.settingsSection ?? 'appearance'
  if (source.agentView) params.view = 'agent'
  return Object.keys(params).length > 0 ? params : undefined
}

/**
 * Stage 63 (P1-2) — same page with only query changes replaces the history
 * entry (typing search / adjusting filters shouldn't spam Back); switching
 * project tabs and opening Settings still push.
 */
export function routeChangeMode(prev: TodoRoute | null, next: TodoRoute): 'push' | 'replace' {
  if (!prev) return 'push'
  if (routeBaseKey(prev) !== routeBaseKey(next)) return 'push'
  const p = prev.params ?? {}
  const n = next.params ?? {}
  if ((p.settings !== undefined) !== (n.settings !== undefined)) return 'push'
  if ((p.settings ?? '') !== (n.settings ?? '')) return 'replace'
  return 'replace'
}

function isViewKind(kind: string): kind is TodoViewKind {
  return (TODO_VIEW_KINDS as readonly string[]).includes(kind)
}

function isProjectTab(tab: string): tab is TodoProjectTab {
  return (TODO_PROJECT_TABS as readonly string[]).includes(tab)
}

function liveProject(projects: RouteProject[], id: string): RouteProject | null {
  return projects.find((project) => project.id === id && !project.deletedAt) ?? null
}

function projectByRef(projects: RouteProject[], ref: string): RouteProject | null {
  return (
    projects.find((project) => !project.deletedAt && project.key === ref) ??
    projects.find((project) => !project.deletedAt && project.id === ref) ??
    null
  )
}

/** Canonical route for the page beneath any overlay (never an overlay). */
export function backgroundRoute(
  view: { kind: string; id?: string } | undefined,
  projects: RouteProject[],
  projectTabs: Record<string, string>,
): TodoRoute {
  if (!view) return { kind: 'view', view: 'today' }
  if (view.kind === 'project' && view.id) {
    const project = liveProject(projects, view.id)
    if (!project) return { kind: 'view', view: 'today' }
    const rawTab = projectTabs[project.id] ?? 'board'
    return {
      kind: 'project',
      project: projectRef(project),
      tab: isProjectTab(rawTab) ? rawTab : 'board',
    }
  }
  if (view.kind === 'area' && view.id) return { kind: 'area', id: view.id }
  if (view.kind === 'tag' && view.id) return { kind: 'tag', id: view.id }
  if (isViewKind(view.kind)) return { kind: 'view', view: view.kind }
  return { kind: 'view', view: 'today' }
}

export function deriveTodoRoute(source: RouteSource): TodoRoute {
  const base = deriveBaseRoute(source)
  return withTodoRouteParams(base, routeParamsFromSource(source))
}

function deriveBaseRoute(source: RouteSource): TodoRoute {
  if (source.memoId) {
    return { kind: 'memo', memoId: source.memoId, project: null, taskId: null }
  }

  // A closed task dialog must not keep the task route alive.
  if (source.selectedTaskId && source.detailOpen) {
    const task = source.tasks.find((item) => item.id === source.selectedTaskId)
    const project = task?.projectId ? liveProject(source.projects, task.projectId) : null
    return {
      kind: 'task',
      project: project ? projectRef(project) : null,
      taskId: source.selectedTaskId,
    }
  }

  const { view } = source
  if (view.kind === 'skills' && source.selectedSkillId) {
    return { kind: 'skill', skillId: source.selectedSkillId }
  }
  if (view.kind === 'project' && view.id) {
    const project = liveProject(source.projects, view.id)
    // If the project disappeared (deleted / synced away), keep a shaped route
    // so the guard can replace it with a safe fallback instead of silently
    // rewriting history as if the user had navigated to Today.
    const ref = project ? projectRef(project) : view.id
    const rawTab = source.projectTabs[view.id] ?? 'board'
    const tab = isProjectTab(rawTab) ? rawTab : 'board'
    // A focused proposal keeps its id in the route/hash so refresh restores it.
    if (project && tab === 'proposals' && source.focusedProposalId) {
      return { kind: 'proposal', project: ref, proposalId: source.focusedProposalId }
    }
    // Stage 85 — an open Stage/ note keeps its file name in the route/hash.
    if (project && tab === 'stages' && source.focusedStage) {
      return { kind: 'stage', project: ref, stage: source.focusedStage }
    }
    // A Research/ report open on the Research tab keeps its file name too.
    if (project && tab === 'research' && source.focusedResearch) {
      return { kind: 'research', project: ref, research: source.focusedResearch }
    }
    return { kind: 'project', project: ref, tab }
  }
  if (view.kind === 'area' && view.id) return { kind: 'area', id: view.id }
  if (view.kind === 'tag' && view.id) return { kind: 'tag', id: view.id }
  if (isViewKind(view.kind)) return { kind: 'view', view: view.kind }
  return { kind: 'unknown', raw: `view:${view.kind}` }
}

/** Fallback when a task overlay is closed directly from a deep link (no back entry). */
export function fallbackTaskRoute(input: {
  task?: { projectId: string | null } | null
  projects: RouteProject[]
  projectTabs: Record<string, string>
  view?: { kind: string; id?: string }
}): TodoRoute {
  const projectId = input.task?.projectId
  if (projectId) {
    const project = liveProject(input.projects, projectId)
    if (!project) return backgroundRoute(input.view, input.projects, input.projectTabs)
    const rawTab = input.projectTabs[project.id] ?? 'board'
    return {
      kind: 'project',
      project: projectRef(project),
      tab: isProjectTab(rawTab) ? rawTab : 'board',
    }
  }
  return backgroundRoute(input.view, input.projects, input.projectTabs)
}

/** Fallback when a memo is closed directly from a deep link (no back entry). */
export function fallbackMemoRoute(input: {
  memo?: { taskId?: string | null } | null
  tasks: RouteTask[]
  projects: RouteProject[]
  projectTabs: Record<string, string>
  view?: { kind: string; id?: string }
}): TodoRoute {
  const taskId = input.memo?.taskId
  const task = taskId ? input.tasks.find((item) => item.id === taskId && !item.deletedAt) : undefined
  if (!task) return backgroundRoute(input.view, input.projects, input.projectTabs)
  if (task.projectId) {
    const project = liveProject(input.projects, task.projectId)
    if (!project) return backgroundRoute(input.view, input.projects, input.projectTabs)
    return { kind: 'task', project: projectRef(project), taskId: task.id }
  }
  return { kind: 'task', project: null, taskId: task.id }
}

export interface RouteGuardSources {
  view: { kind: string; id?: string }
  projectTabs: Record<string, string>
  projects: RouteProject[]
  tasks: RouteTask[]
  memos: RouteMemo[]
  proposals: RouteProposal[]
  /** preserve URL query state when redirecting a stale route */
  params?: TodoRouteParams
}

export function routeStillValid(route: TodoRoute, sources: RouteGuardSources): boolean {
  switch (route.kind) {
    case 'task': {
      const task = sources.tasks.find((item) => item.id === route.taskId && !item.deletedAt)
      if (!task) return false
      return !route.project || Boolean(projectByRef(sources.projects, route.project))
    }
    case 'memo':
      return sources.memos.some((item) => item.id === route.memoId && !item.deletedAt)
    case 'project':
      return Boolean(projectByRef(sources.projects, route.project))
    case 'proposal': {
      const project = projectByRef(sources.projects, route.project)
      if (!project) return false
      const proposal = sources.proposals.find(
        (item) => item.id === route.proposalId && !item.deletedAt,
      )
      return Boolean(proposal) && proposal!.projectId === project.id
    }
    case 'stage':
      return Boolean(projectByRef(sources.projects, route.project)) && route.stage.trim().length > 0
    case 'research':
      return Boolean(projectByRef(sources.projects, route.project)) && route.research.trim().length > 0
    case 'unknown':
      return false
    default:
      return true
  }
}

/**
 * When the current route points at a deleted / missing entity (or an unknown
 * view), return the safe replacement route; null when the route is valid.
 */
export function guardFallbackRoute(
  route: TodoRoute,
  sources: RouteGuardSources,
): TodoRoute | null {
  if (routeStillValid(route, sources)) return null
  const fallback = backgroundRoute(sources.view, sources.projects, sources.projectTabs)
  const safe: TodoRoute = routeStillValid(fallback, sources)
    ? fallback
    : { kind: 'view', view: 'today' }
  return withTodoRouteParams(safe, sources.params)
}
