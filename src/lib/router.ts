/**
 * Stage 60 / Stage 62 — derive a canonical route from the current UI state,
 * plus pure helpers for closing overlays and guarding stale/deleted entities.
 *
 * The app's screens are still driven by `ui` (view + selected task / memo /
 * skill + per-project tab + detailOpen). This module is the one place that
 * turns that state into the canonical `TodoRoute` used for the hash and
 * session history.
 */
import {
  projectRef,
  TODO_PROJECT_TABS,
  TODO_VIEW_KINDS,
  type TodoProjectTab,
  type TodoRoute,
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
  /** false = task dialog is closed even if a task id is still selected */
  detailOpen: boolean
  projects: RouteProject[]
  tasks: RouteTask[]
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
  return routeStillValid(fallback, sources) ? fallback : { kind: 'view', view: 'today' }
}
