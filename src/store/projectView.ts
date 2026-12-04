/**
 * Dev-only “project view” middleware — the aggregate tree in the devtools.
 *
 * The store deliberately keeps entities flat (see `selectors/workspace.ts`):
 * a project that owned its task ids could not be merged item-by-item through
 * iCloud. What the devtools were missing is therefore not *state* but a
 * *view*: this middleware publishes one project-centric snapshot to
 * `window.__projectView` after anything that can change it, so the console
 * shows the same shape the UI reads:
 *
 *   __projectView.projects['proj_x'] → { title, area, counts, openTasks, … }
 *   __projectViewOf('tiny-todo')     → one project's scope, live from the store
 *
 * Nothing is written to the store, so there is nothing to keep in sync, and
 * the snapshot is a plain, serialisable object — safe to expand in devtools and
 * to `copy()` out of it.
 */
import type { Middleware } from '@reduxjs/toolkit'
import type { Project, Task } from '@/shared/types'
import type { RootState } from './index'
import { selectFocus, selectProjectWorkspace, selectWorkspaceIndex } from './selectors'
import type { ProjectWorkspace } from './selectors'

/** Actions that can change the snapshot: entity reducers and sync merges. */
const RELEVANT = /^(entities|sync)\//

interface TaskBrief {
  id: string
  title: string
  stage: Task['stage']
  when: Task['when']
  priority: Task['priority']
}

export interface ProjectView {
  id: string
  key: string
  title: string
  area: string | null
  counts: ProjectWorkspace['counts']
  openTasks: TaskBrief[]
  doneTasks: TaskBrief[]
  memoCount: number
  skills: string[]
  repo: string | null
}

export interface ProjectViewSnapshot {
  /** the project (or area / tag) the UI is looking at right now */
  focused: string | null
  /** ISO time of the last rebuild */
  at: string
  projects: Record<string, ProjectView>
}

function brief(task: Task): TaskBrief {
  return { id: task.id, title: task.title, stage: task.stage, when: task.when, priority: task.priority }
}

function snapshot(state: RootState): ProjectViewSnapshot {
  const index = selectWorkspaceIndex(state)
  const focus = selectFocus(state)
  const projects: Record<string, ProjectView> = {}

  for (const project of index.projects) {
    const scope = selectProjectWorkspace(state, project.id)
    if (!scope) continue
    projects[project.id] = {
      id: project.id,
      key: project.key,
      title: project.title,
      area: scope.area?.title ?? null,
      counts: scope.counts,
      openTasks: scope.openTasks.map(brief),
      doneTasks: scope.doneTasks.map(brief),
      memoCount: scope.memos.length,
      skills: scope.skills.map((link) => link.skillId),
      repo: project.repo?.target ?? null,
    }
  }

  return { focused: focus.projectId ?? focus.areaId ?? focus.tagId ?? null, at: new Date().toISOString(), projects }
}

/** Resolve a project by id, key or title — the same handles the MCP tools take. */
function resolve(state: RootState, ref: string): ProjectWorkspace | null {
  const index = selectWorkspaceIndex(state)
  const wanted = ref.trim().toLowerCase()
  const project =
    index.projectById.get(ref) ??
    index.projects.find((item: Project) => item.key === wanted) ??
    index.projects.find((item: Project) => item.title.toLowerCase() === wanted) ??
    null
  return project ? selectProjectWorkspace(state, project.id) : null
}

let announced = false
let queued = false

function publish(getState: () => RootState): void {
  const state = getState()
  const view = snapshot(state)
  Object.assign(window, {
    __projectView: view,
    __projectViewOf: (ref: string) => resolve(getState(), ref),
  })
  if (announced) return
  announced = true
  const hint = [
    '[store] project view ready',
    '  __projectView        – the project-centric snapshot (not state, a view of it)',
    "  __projectViewOf('k') – one project by id, key or title; live",
  ].join('\n')
  console.info(hint)
  try {
    ;(window as unknown as { tiny?: { log?: (message: string) => void } }).tiny?.log?.(hint)
  } catch {
    // logging must never break the app
  }
}

export const projectView: Middleware = (storeApi) => (next) => (action) => {
  const result = next(action)
  const type = (action as { type?: string }).type ?? ''
  if (!RELEVANT.test(type) && type !== 'ui/setView') return result

  // Coalesce bursts (a merge dispatches many entity actions) into one rebuild.
  if (!queued) {
    queued = true
    queueMicrotask(() => {
      queued = false
      try {
        publish(storeApi.getState)
      } catch {
        // the snapshot is a convenience; never let it break a dispatch
      }
    })
  }
  return result
}

/** Types for the devtools console sugar. */
declare global {
  interface Window {
    __projectView?: ProjectViewSnapshot
    __projectViewOf?: (ref: string) => ProjectWorkspace | null
  }
}
