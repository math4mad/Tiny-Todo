/**
 * Filter selectors — the cross-project narrowing, kept in one place so a new
 * page only has to read `selectFilter` and pass its tasks through
 * `applyTaskFilter` (or use a `*Filtered` selector below).
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import type { Project } from '@/shared/types'
import {
  ALL_TASKS,
  applyTaskFilter,
  filterIsActive,
  type FilterScope,
  type TaskFilter,
} from '@/shared/filters'
import { selectProjects, selectTasks } from './entities'
import { byTagOrder } from '@/shared/tags'
import { isOpenTask } from '../predicates'
import { selectWorkspaceIndex } from './workspace'

export const selectFilter = (state: RootState): TaskFilter => state.ui.filter ?? ALL_TASKS
export const selectFilterScope = (state: RootState): FilterScope => selectFilter(state).scope
export const selectFilterDate = (state: RootState): TaskFilter['date'] => selectFilter(state).date
export const selectFilterStatus = (state: RootState): TaskFilter['status'] => selectFilter(state).status
export const selectFilterTagId = (state: RootState): TaskFilter['tagId'] => selectFilter(state).tagId
export const selectFilterActive = createSelector([selectFilter], (filter) => filterIsActive(filter))

export type TagFilterOption = { id: string; title: string; color: string; count: number }

/**
 * Tags worth offering in the bar: only the ones that would actually narrow
 * something (a tag with no open to-do is a dead option, not a filter).
 */
export const selectTagFilterOptions = createSelector([selectWorkspaceIndex], (index): TagFilterOption[] =>
  [...index.tags]
    .sort(byTagOrder)
    .map((tag) => ({
      id: tag.id,
      title: tag.title,
      color: tag.color,
      count: (index.tasksByTag.get(tag.id) ?? []).filter(isOpenTask).length,
    }))
    .filter((option) => option.count > 0),
)

/** The project the filter points at, for the bar's label and the quick-add default. */
export const selectFilterProject = createSelector(
  [selectWorkspaceIndex, selectFilterScope],
  (index, scope): Project | null =>
    scope.kind === 'project' ? (index.projectById.get(scope.id) ?? null) : null,
)

export type FilterOption =
  | { kind: 'all'; count: number }
  | { kind: 'unassigned'; count: number }
  | { kind: 'project'; id: string; title: string; color: string; count: number }

/**
 * What the bar offers: every project with open tasks (an empty project would
 * read like a bug), plus “no project” when the Inbox has any.
 */
export const selectFilterOptions = createSelector([selectWorkspaceIndex], (index): FilterOption[] => {
  const projects = index.projects
    .map((project) => ({
      kind: 'project' as const,
      id: project.id,
      title: project.title,
      color: project.color,
      count: index.openByProject.get(project.id)?.length ?? 0,
    }))
    .filter((option) => option.count > 0)
    .sort((a, b) => a.title.localeCompare(b.title))

  const unassigned = index.tasks.filter((task) => isOpenTask(task) && task.projectId === null).length

  return [
    ...projects,
    ...(unassigned > 0 ? [{ kind: 'unassigned' as const, count: unassigned }] : []),
  ]
})

/** Every live task narrowed by the current filter. */
export const selectFilteredTasks = createSelector([selectTasks, selectFilter], (tasks, filter) =>
  applyTaskFilter(tasks, filter),
)

/** `projectId → Project`, for row labels inside the board and the lists. */
export const selectProjectMap = createSelector([selectProjects], (projects) => {
  const map = new Map<string, Project>()
  for (const project of projects) map.set(project.id, project)
  return map
})
