/**
 * Stage 60 — derive a canonical route from the current UI state.
 *
 * The app's screens are still driven by `ui` (view + selected task / memo /
 * skill + per-project tab). This function is the one place that turns that
 * state into the canonical `TodoRoute` used for the hash and session history.
 */
import {
  projectRef,
  TODO_PROJECT_TABS,
  TODO_VIEW_KINDS,
  type TodoProjectTab,
  type TodoRoute,
  type TodoViewKind,
} from '@/shared/uri'

export interface RouteSource {
  view: { kind: string; id?: string }
  projectTabs: Record<string, string>
  selectedTaskId: string | null
  selectedSkillId: string | null
  memoId: string | null
  focusedProposalId: string | null
  projects: { id: string; key?: string | null }[]
  tasks: { id: string; projectId: string | null }[]
}

function isViewKind(kind: string): kind is TodoViewKind {
  return (TODO_VIEW_KINDS as readonly string[]).includes(kind)
}

function isProjectTab(tab: string): tab is TodoProjectTab {
  return (TODO_PROJECT_TABS as readonly string[]).includes(tab)
}

export function deriveTodoRoute(source: RouteSource): TodoRoute {
  if (source.memoId) {
    return { kind: 'memo', memoId: source.memoId, project: null, taskId: null }
  }

  if (source.selectedTaskId) {
    const task = source.tasks.find((item) => item.id === source.selectedTaskId)
    const project = task?.projectId
      ? source.projects.find((item) => item.id === task.projectId)
      : undefined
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
    const project = source.projects.find((item) => item.id === view.id)
    const ref = project ? projectRef(project) : view.id
    const rawTab = source.projectTabs[view.id] ?? 'board'
    const tab = isProjectTab(rawTab) ? rawTab : 'board'
    // A focused proposal keeps its id in the route/hash so refresh restores it.
    if (tab === 'proposals' && source.focusedProposalId) {
      return { kind: 'proposal', project: ref, proposalId: source.focusedProposalId }
    }
    return { kind: 'project', project: ref, tab }
  }
  if (view.kind === 'area' && view.id) return { kind: 'area', id: view.id }
  if (view.kind === 'tag' && view.id) return { kind: 'tag', id: view.id }
  if (isViewKind(view.kind)) return { kind: 'view', view: view.kind }
  return { kind: 'unknown', raw: `view:${view.kind}` }
}
