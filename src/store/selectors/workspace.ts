/**
 * Workspace selectors — the project-centric read model.
 *
 * `entities.ts` is the flat, mergeable pool; this file answers the question the
 * UI actually asks: *“what is in this project?”*. One pass over the pool builds
 * an index (task lists per project, projects per area, memos per task, skills
 * per project …), and every scope selector is then a map lookup, so a component
 * never scans `tasks` to filter by `projectId`.
 *
 * The index is derived state. It is never written to the store: the persisted
 * library has to stay one-row-per-entity for the iCloud last-write-wins merge.
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import type { Area, Memo, Project, SkillLink, Tag, Task } from '@/shared/types'
import { isOpenTask, taskIsOverdue, taskIsToday } from '../predicates'
import {
  selectAreas,
  selectMemos,
  selectProjects,
  selectSkillLinks,
  selectTags,
  selectTasks,
} from './entities'

export interface WorkspaceIndex {
  /** live rows, in adapter (list) order */
  tasks: Task[]
  projects: Project[]
  areas: Area[]
  tags: Tag[]
  memos: Memo[]
  skillLinks: SkillLink[]
  projectById: Map<string, Project>
  areaById: Map<string, Area>
  tagById: Map<string, Tag>
  /** every task of a project, all stages, list order */
  tasksByProject: Map<string, Task[]>
  /** a project's open tasks — the number the sidebar and the header show */
  openByProject: Map<string, Task[]>
  projectsByArea: Map<string, Project[]>
  tasksByTag: Map<string, Task[]>
  memosByTask: Map<string, Memo[]>
  skillsByProject: Map<string, SkillLink[]>
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const bucket = map.get(key)
  if (bucket) bucket.push(value)
  else map.set(key, [value])
}

export const selectWorkspaceIndex = createSelector(
  [selectTasks, selectProjects, selectAreas, selectTags, selectMemos, selectSkillLinks],
  (tasks, projects, areas, tags, memos, skillLinks): WorkspaceIndex => {
    const projectById = new Map(projects.map((project) => [project.id, project]))
    const areaById = new Map(areas.map((area) => [area.id, area]))
    const tagById = new Map(tags.map((tag) => [tag.id, tag]))
    const tasksByProject = new Map<string, Task[]>()
    const openByProject = new Map<string, Task[]>()
    const projectsByArea = new Map<string, Project[]>()
    const tasksByTag = new Map<string, Task[]>()
    const memosByTask = new Map<string, Memo[]>()
    const skillsByProject = new Map<string, SkillLink[]>()

    for (const project of projects) {
      if (project.areaId) push(projectsByArea, project.areaId, project)
    }
    for (const task of tasks) {
      if (task.projectId) {
        push(tasksByProject, task.projectId, task)
        if (isOpenTask(task)) push(openByProject, task.projectId, task)
      }
      for (const tagId of task.tagIds) push(tasksByTag, tagId, task)
    }
    for (const memo of memos) {
      if (memo.taskId) push(memosByTask, memo.taskId, memo)
    }
    for (const link of skillLinks) push(skillsByProject, link.projectId, link)

    return {
      tasks,
      projects,
      areas,
      tags,
      memos,
      skillLinks,
      projectById,
      areaById,
      tagById,
      tasksByProject,
      openByProject,
      projectsByArea,
      tasksByTag,
      memosByTask,
      skillsByProject,
    }
  },
)

/**
 * What the current view points at. `view` stays the single source of truth —
 * a second `selectedProjectId` in the store would only be able to disagree
 * with it.
 */
export interface Focus {
  projectId: string | null
  areaId: string | null
  tagId: string | null
}

export const selectFocus = createSelector([(state: RootState) => state.ui.view], (view): Focus => ({
  projectId: view.kind === 'project' ? (view.id ?? null) : null,
  areaId: view.kind === 'area' ? (view.id ?? null) : null,
  tagId: view.kind === 'tag' ? (view.id ?? null) : null,
}))

export interface ProjectWorkspace {
  project: Project
  area: Area | null
  /** open tasks in list order */
  openTasks: Task[]
  /** completed / canceled tasks, newest adapter order first */
  doneTasks: Task[]
  /** memos of this project's tasks, any task order */
  memos: Memo[]
  skills: SkillLink[]
  counts: {
    open: number
    done: number
    today: number
    overdue: number
    someday: number
  }
}

export const selectProjectWorkspace = createSelector(
  [selectWorkspaceIndex, (_state: RootState, projectId: string | null) => projectId],
  (index, projectId): ProjectWorkspace | null => {
    const project = projectId ? (index.projectById.get(projectId) ?? null) : null
    if (!project) return null

    const all = index.tasksByProject.get(project.id) ?? []
    const openTasks = index.openByProject.get(project.id) ?? []
    const doneTasks = all.filter((task) => !isOpenTask(task))
    const memos: Memo[] = []
    for (const task of all) memos.push(...(index.memosByTask.get(task.id) ?? []))
    memos.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

    let today = 0
    let overdue = 0
    let someday = 0
    for (const task of openTasks) {
      if (taskIsToday(task)) today += 1
      if (taskIsOverdue(task)) overdue += 1
      if (task.when === 'someday') someday += 1
    }

    return {
      project,
      area: project.areaId ? (index.areaById.get(project.areaId) ?? null) : null,
      openTasks,
      doneTasks,
      memos,
      skills: index.skillsByProject.get(project.id) ?? [],
      counts: { open: openTasks.length, done: doneTasks.length, today, overdue, someday },
    }
  },
)

export interface AreaWorkspace {
  area: Area
  projects: Project[]
  openTasks: Task[]
  counts: { open: number; projects: number }
}

export const selectAreaWorkspace = createSelector(
  [selectWorkspaceIndex, (_state: RootState, areaId: string | null) => areaId],
  (index, areaId): AreaWorkspace | null => {
    const area = areaId ? (index.areaById.get(areaId) ?? null) : null
    if (!area) return null
    const projects = index.projectsByArea.get(area.id) ?? []
    const openTasks: Task[] = []
    for (const project of projects) openTasks.push(...(index.openByProject.get(project.id) ?? []))
    return {
      area,
      projects,
      openTasks,
      counts: { open: openTasks.length, projects: projects.length },
    }
  },
)

/* ── scoped collections the old flat selectors provided ──────────────────── */

export const selectMemosForTask = createSelector(
  [selectWorkspaceIndex, (_state: RootState, taskId: string | null) => taskId],
  (index, taskId): Memo[] => (taskId ? (index.memosByTask.get(taskId) ?? []) : []),
)

export const selectSkillLinksForProject = createSelector(
  [selectWorkspaceIndex, (_state: RootState, projectId: string | null) => projectId],
  (index, projectId): SkillLink[] => (projectId ? (index.skillsByProject.get(projectId) ?? []) : []),
)

export const selectSkillLinksForSkill = createSelector(
  [selectWorkspaceIndex, (_state: RootState, skillId: string | null) => skillId],
  (index, skillId): SkillLink[] =>
    skillId ? index.skillLinks.filter((link) => link.skillId === skillId) : [],
)

export const selectProjectsInArea = createSelector(
  [selectWorkspaceIndex, (_state: RootState, areaId: string | null) => areaId],
  (index, areaId): Project[] => (areaId ? (index.projectsByArea.get(areaId) ?? []) : []),
)

export const selectTasksWithTag = createSelector(
  [selectWorkspaceIndex, (_state: RootState, tagId: string | null) => tagId],
  (index, tagId): Task[] => (tagId ? (index.tasksByTag.get(tagId) ?? []) : []),
)
