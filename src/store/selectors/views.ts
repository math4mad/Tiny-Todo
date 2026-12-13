/**
 * View selectors — how a list/tag/time view turns the workspace into groups.
 *
 * These sit on top of `workspace.ts` (which owns the per-project index), so the
 * project / area / tag branches are map lookups instead of filters over every
 * task.
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import type { KanbanStage, Project, Tag, Task } from '@/shared/types'
import { dayKey, formatDay, formatLongDay } from '@/shared/dates'
import { translate, type Lang } from '@/i18n/translations'
import type { View } from '../uiSlice'
import { isOpenTask, taskIsToday } from '../predicates'
import { selectLibrary, selectProjects, selectTasks } from './entities'
import { groupResearch, type ResearchGroups } from '@/shared/research'
import { selectFilteredTasks } from './filters'
import { selectFilter } from './filters'
import { selectWorkspaceIndex, type WorkspaceIndex } from './workspace'
import { ALL_TASKS, applyTaskFilter, type TaskFilter } from '@/shared/filters'

export const selectView = (state: RootState): View => state.ui.view
export const selectSearchQuery = (state: RootState): string => state.ui.searchQuery
export const selectLanguage = (state: RootState): Lang =>
  state.ui.language === 'system' ? state.ui.systemLanguage : state.ui.language

/** Resolved tag rows by id, for list rows that only carry `tagIds`. */
export const selectTagMap = createSelector([selectWorkspaceIndex], (index): Map<string, Tag> => index.tagById)

export interface TaskGroup {
  key: string
  label: string
  sublabel?: string
  accent?: string
  tasks: Task[]
  /** full size before a preview cap, so a shortened group still counts right */
  total?: number
}

function flat(tasks: Task[]): TaskGroup[] {
  return tasks.length ? [{ key: 'all', label: '', tasks }] : []
}

export function sortByOrder(tasks: Task[]): Task[] {
  // Stage 29 — pinned first, then the manual order. One place, so the board,
  // every list view and the project pages all agree on what “on top” means.
  return [...tasks].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      a.order - b.order ||
      a.createdAt.localeCompare(b.createdAt),
  )
}

/**
 * Completed / archived tasks, newest completion first. This is the one rule the
 * board's Done column, the logbook and the search results all share, so a to-do
 * that was just ticked off lands on top everywhere instead of at the bottom of
 * a long, order-sorted list.
 */
export function sortByCompleted(tasks: Task[]): Task[] {
  return [...tasks].sort(
    (a, b) =>
      (b.completedAt ?? '').localeCompare(a.completedAt ?? '') ||
      a.order - b.order ||
      a.createdAt.localeCompare(b.createdAt),
  )
}

export function sortByDeadline(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const aKey = a.deadline ?? a.when ?? '9999-12-31'
    const bKey = b.deadline ?? b.when ?? '9999-12-31'
    return aKey.localeCompare(bKey) || a.order - b.order
  })
}

const groupByDay = (tasks: Task[], keyOf: (task: Task) => string, lang: Lang): TaskGroup[] => {
  const buckets = new Map<string, Task[]>()
  for (const task of tasks) {
    const key = keyOf(task)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(task)
    else buckets.set(key, [task])
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, items]) => ({
      key,
      label: formatLongDay(key, lang),
      sublabel: formatDay(key, lang) === formatLongDay(key, lang) ? undefined : formatDay(key, lang),
      tasks: items,
    }))
}

export const selectViewGroups = createSelector(
  [selectWorkspaceIndex, selectView, selectSearchQuery, selectLanguage, selectFilter],
  (index, view, query, lang, filter): TaskGroup[] =>
    buildGroups(index, view, query, lang, filter).filter((group) => group.tasks.length > 0),
)

function buildGroups(
  index: WorkspaceIndex,
  view: View,
  query: string,
  lang: Lang,
  filter: TaskFilter = ALL_TASKS,
): TaskGroup[] {
  const { projectById } = index
  // The cross-project views narrow here, once; scoped views read their own
  // slice of the index below and ignore the filter.
  const tasks = applyTaskFilter(index.tasks, filter)
  const clean = query.trim().toLowerCase()

  if (clean) {
    const results = tasks.filter(
      (task) =>
        task.title.toLowerCase().includes(clean) ||
        task.notes.toLowerCase().includes(clean) ||
        task.checklist.some((item) => item.title.toLowerCase().includes(clean)),
    )
    const open = results.filter(isOpenTask)
    const done = results.filter((task) => !isOpenTask(task))
    return [
      ...flat(sortByOrder(open)),
      ...(done.length
        ? [{ key: 'done', label: translate(lang, 'group.completed'), tasks: sortByCompleted(done) }]
        : []),
    ]
  }

  const open = tasks.filter(isOpenTask)

  switch (view.kind) {
    case 'inbox':
      return flat(sortByOrder(open.filter((task) => task.stage === 'inbox')))

    case 'today': {
      const today = dayKey()
      const due = open.filter((task) => taskIsToday(task, today))
      const overdue = due.filter(
        (task) =>
          (typeof task.when === 'string' && task.when < today) ||
          Boolean(task.deadline && task.deadline < today),
      )
      const current = due.filter((task) => !overdue.includes(task))
      const groups: TaskGroup[] = []
      if (overdue.length)
        groups.push({
          key: 'overdue',
          label: translate(lang, 'group.overdue'),
          tasks: sortByDeadline(overdue),
        })
      groups.push({ key: 'today', label: formatLongDay(today, lang), tasks: sortByDeadline(current) })
      return groups
    }

    case 'upcoming': {
      const today = dayKey()
      const upcoming = open.filter(
        (task) => typeof task.when === 'string' && task.when > today && task.when !== 'someday',
      )
      return groupByDay(upcoming, (task) => task.when as string, lang).map((group) => ({
        ...group,
        label: formatLongDay(group.key, lang),
      }))
    }

    case 'anytime': {
      const buckets = new Map<string, Task[]>()
      for (const task of open) {
        if (task.when || !task.projectId) continue
        const key = projectById.get(task.projectId)?.title ?? translate(lang, 'group.other')
        const bucket = buckets.get(key)
        if (bucket) bucket.push(task)
        else buckets.set(key, [task])
      }
      return [...buckets.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, items]) => ({ key, label: key, tasks: sortByOrder(items) }))
    }

    case 'someday':
      return flat(sortByOrder(open.filter((task) => task.when === 'someday')))

    case 'logbook': {
      const groups = new Map<string, Task[]>()
      const done = sortByCompleted(tasks.filter((task) => task.status !== 'open'))
      for (const task of done) {
        const key = task.completedAt ? task.completedAt.slice(0, 10) : 'unknown'
        const bucket = groups.get(key)
        if (bucket) bucket.push(task)
        else groups.set(key, [task])
      }
      return [...groups.entries()].map(([key, items]) => ({
        key,
        // imported / agent-created rows can be completed without a timestamp
        label: key === 'unknown' ? translate(lang, 'group.unknown') : formatLongDay(key, lang),
        tasks: items,
      }))
    }

    case 'project':
      return flat(sortByOrder(index.openByProject.get(view.id ?? '') ?? []))

    case 'area': {
      const projects = index.projectsByArea.get(view.id ?? '') ?? []
      return projects
        .map((project) => ({
          key: project.id,
          label: project.title,
          tasks: sortByOrder(index.openByProject.get(project.id) ?? []),
        }))
        .filter((group) => group.tasks.length > 0)
    }

    case 'tag':
      return flat(
        sortByOrder((index.tasksByTag.get(view.id ?? '') ?? []).filter((task) => isOpenTask(task))),
      )

    default:
      return []
  }
}

export interface KanbanColumn {
  stage: KanbanStage
  tasks: Task[]
}

export const selectKanbanColumns = createSelector(
  [selectFilteredTasks, selectSearchQuery],
  (tasks, query): KanbanColumn[] => kanbanColumns(tasks, query),
)

/**
 * The same board, scoped to one project (Stage 12). The project page owns its
 * tasks (`index.tasksByProject`, every stage), so this is a map lookup rather
 * than a filter over the whole pool, and it ignores the cross-project filter —
 * a project page is already its own scope.
 */
export const selectProjectKanbanColumns = createSelector(
  [selectWorkspaceIndex, selectSearchQuery, (_state: RootState, projectId: string) => projectId],
  (index, query, projectId): KanbanColumn[] =>
    // A project's board has no Inbox column: inbox means "no project".
    kanbanColumns(index.tasksByProject.get(projectId) ?? [], query, { inbox: false }),
)

/**
 * Stage 12 — the to-dos a commit brought in. Both sides are free text (a task
 * usually carries the 7-char sha the tree shows), so the match is by prefix in
 * either direction: `abc1234` finds a task with `abc1234` or with the full
 * `abc1234def…`. Libraries written before this field existed have `commit: ''`
 * and simply never match, which is why old commits need no backfill.
 */
export const selectProjectTasksByCommit = createSelector(
  [
    selectWorkspaceIndex,
    (_state: RootState, projectId: string) => projectId,
    (_state: RootState, _projectId: string, ref: string) => ref.trim().toLowerCase(),
  ],
  (index, projectId, ref): Task[] => {
    if (!ref) return []
    const tasks = index.tasksByProject.get(projectId) ?? []
    return sortByOrder(
      tasks.filter((task) => {
        const value = task.commit.trim().toLowerCase()
        return Boolean(value) && (value.startsWith(ref) || ref.startsWith(value))
      }),
    )
  },
)

/**
 * Stage 30 — the research side of a project: every to-do carrying the research
 * tag, split into “still digging” and “has a finding”, with its memos and the
 * follow-up to-dos that came out of it. Built from the whole library (not the
 * filtered task list): research is a reading view, not a board column.
 */
export const selectProjectResearch = createSelector(
  [selectLibrary, (_state: RootState, projectId: string | null) => projectId],
  (library, projectId): ResearchGroups => groupResearch(library, projectId),
)

/**
 * The four board columns.
 *
 * `inbox` is only a column on the cross-project board: an Inbox to-do has no
 * project (that is what inbox *means*), so a project's board would render an
 * empty column whose `+` silently created a to-do that disappears from it.
 * `inbox: false` is what the project page asks for.
 */
export function kanbanColumns(
  tasks: Task[],
  query: string,
  options: { inbox?: boolean } = {},
): KanbanColumn[] {
  const clean = query.trim().toLowerCase()
  const visible = clean
    ? tasks.filter(
        (task) =>
          task.title.toLowerCase().includes(clean) ||
          task.notes.toLowerCase().includes(clean) ||
          task.checklist.some((item) => item.title.toLowerCase().includes(clean)),
      )
    : tasks
  const stages: KanbanStage[] =
    options.inbox === false ? ['todo', 'doing', 'done'] : ['inbox', 'todo', 'doing', 'done']
  // Nothing may disappear from a board it belongs to: a row that still says
  // `inbox` but carries a project (older data, or an agent that set both) is
  // shown as To do here, while the cross-project board keeps it in Inbox.
  const stageOf = (task: Task): KanbanStage =>
    options.inbox === false && task.stage === 'inbox' ? 'todo' : task.stage
  return stages.map((stage) => ({
    stage,
    tasks:
      // The Done column reads like the logbook: the latest completion on top,
      // not the manual order the open columns still use.
      stage === 'done'
        ? sortByCompleted(visible.filter((task) => stageOf(task) === stage))
        : sortByOrder(visible.filter((task) => stageOf(task) === stage)),
  }))
}

export interface Counts {
  inbox: number
  today: number
  upcoming: number
  anytime: number
  someday: number
  logbook: number
  open: number
  projects: Record<string, number>
  areas: Record<string, number>
  tags: Record<string, number>
  overdue: number
}

export const selectCounts = createSelector([selectTasks, selectProjects], countTasks)

/** The same counters over the filtered tasks — what the header must show while a filter is on. */
export const selectFilteredCounts = createSelector(
  [selectFilteredTasks, selectProjects],
  (tasks, projects): Counts => countTasks(tasks, projects),
)

function countTasks(tasks: Task[], projects: Project[]): Counts {
  const counts: Counts = {
    inbox: 0,
    today: 0,
    upcoming: 0,
    anytime: 0,
    someday: 0,
    logbook: 0,
    open: 0,
    projects: {},
    areas: {},
    tags: {},
    overdue: 0,
  }
  const todayKey = dayKey()

  for (const task of tasks) {
    const open = isOpenTask(task)
    if (!open) {
      if (task.status !== 'open') counts.logbook += 1
      continue
    }
    counts.open += 1
    if (task.when === 'someday') counts.someday += 1
    else if (taskIsToday(task, todayKey)) {
      counts.today += 1
      if (
        (typeof task.when === 'string' && task.when < todayKey) ||
        (task.deadline && task.deadline < todayKey)
      ) {
        counts.overdue += 1
      }
    } else if (typeof task.when === 'string' && task.when > todayKey) counts.upcoming += 1
    else if (task.stage === 'inbox') counts.inbox += 1
    else counts.anytime += 1

    if (task.projectId) counts.projects[task.projectId] = (counts.projects[task.projectId] ?? 0) + 1
    for (const tagId of task.tagIds) counts.tags[tagId] = (counts.tags[tagId] ?? 0) + 1
  }

  for (const project of projects) {
    if (project.areaId) {
      counts.areas[project.areaId] =
        (counts.areas[project.areaId] ?? 0) + (counts.projects[project.id] ?? 0)
    }
  }

  return counts
}

export const selectViewTitle = createSelector(
  [selectWorkspaceIndex, selectView, selectLanguage],
  (index, view, lang): string => {
    switch (view.kind) {
      case 'inbox':
      case 'today':
      case 'upcoming':
      case 'anytime':
      case 'someday':
      case 'logbook':
      case 'kanban':
      case 'blackboard':
      case 'rooms':
      case 'skills':
      case 'links':
      case 'agents':
        return translate(lang, `view.${view.kind}`)
      case 'project':
        return (
          (view.id ? index.projectById.get(view.id)?.title : null) ?? translate(lang, 'view.project')
        )
      case 'area':
        return (view.id ? index.areaById.get(view.id)?.title : null) ?? translate(lang, 'view.area')
      case 'tag':
        return `#${(view.id ? index.tagById.get(view.id)?.title : null) ?? translate(lang, 'view.tag')}`
      default:
        return 'Todo'
    }
  },
)
