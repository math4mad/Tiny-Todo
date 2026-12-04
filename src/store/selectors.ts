import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from './index'
import {
  areasAdapter,
  linkCategoriesAdapter,
  linksAdapter,
  memosAdapter,
  projectsAdapter,
  skillLinksAdapter,
  tagsAdapter,
  tasksAdapter,
} from './librarySlice'
import type {
  Area,
  KanbanStage,
  Library,
  LinkCategory,
  Memo,
  Project,
  SkillLink,
  Tag,
  Task,
  WebLink,
} from '@/shared/types'
import { LIBRARY_VERSION } from '@/shared/types'
import type { View } from './uiSlice'
import { dayKey, formatDay, formatLongDay } from '@/shared/dates'
import { translate, type Lang } from '@/i18n/translations'

const taskSelectors = tasksAdapter.getSelectors()
const projectSelectors = projectsAdapter.getSelectors()
const areaSelectors = areasAdapter.getSelectors()
const tagSelectors = tagsAdapter.getSelectors()
const memoSelectors = memosAdapter.getSelectors()
const skillLinkSelectors = skillLinksAdapter.getSelectors()
const linkCategorySelectors = linkCategoriesAdapter.getSelectors()
const linkSelectors = linksAdapter.getSelectors()

export const selectAllTasks = (state: RootState): Task[] =>
  taskSelectors.selectAll(state.library.tasks)
export const selectAllProjects = (state: RootState): Project[] =>
  projectSelectors.selectAll(state.library.projects)
export const selectAllAreas = (state: RootState): Area[] =>
  areaSelectors.selectAll(state.library.areas)
export const selectAllTags = (state: RootState): Tag[] =>
  tagSelectors.selectAll(state.library.tags)
export const selectAllMemos = (state: RootState): Memo[] =>
  memoSelectors.selectAll(state.library.memos)
export const selectAllSkillLinks = (state: RootState): SkillLink[] =>
  skillLinkSelectors.selectAll(state.library.skillLinks)
export const selectAllLinkCategories = (state: RootState): LinkCategory[] =>
  linkCategorySelectors.selectAll(state.library.linkCategories)
export const selectAllLinks = (state: RootState): WebLink[] =>
  linkSelectors.selectAll(state.library.links)

/** Stage 6 link shelf. */
export const selectLinkCategories = createSelector([selectAllLinkCategories], (categories) =>
  categories.filter((category) => !category.deletedAt),
)

export const selectLinks = createSelector([selectAllLinks], (links) =>
  links.filter((link) => !link.deletedAt),
)

export const selectLinksSeededAt = (state: RootState): string | null =>
  state.library.linksSeededAt

/** Active skill → project attachments. */
export const selectSkillLinks = createSelector([selectAllSkillLinks], (links) =>
  links.filter((link) => !link.deletedAt),
)

export const selectSkillLinksForProject = createSelector(
  [selectSkillLinks, (_state: RootState, projectId: string | null) => projectId],
  (links, projectId): SkillLink[] => (projectId ? links.filter((link) => link.projectId === projectId) : []),
)

export const selectSkillLinksForSkill = createSelector(
  [selectSkillLinks, (_state: RootState, skillId: string | null) => skillId],
  (links, skillId): SkillLink[] => (skillId ? links.filter((link) => link.skillId === skillId) : []),
)

export const selectTasks = createSelector([selectAllTasks], (tasks) =>
  tasks.filter((task) => !task.deletedAt),
)
export const selectProjects = createSelector([selectAllProjects], (projects) =>
  projects.filter((project) => !project.deletedAt),
)
export const selectAreas = createSelector([selectAllAreas], (areas) =>
  areas.filter((area) => !area.deletedAt),
)
export const selectTags = createSelector([selectAllTags], (tags) =>
  tags.filter((tag) => !tag.deletedAt),
)
export const selectMemos = createSelector([selectAllMemos], (memos) =>
  memos.filter((memo) => !memo.deletedAt),
)

export const selectMemosForTask = createSelector(
  [selectMemos, (_state: RootState, taskId: string | null) => taskId],
  (memos, taskId): Memo[] =>
    taskId ? memos.filter((memo) => memo.taskId === taskId) : [],
)

export const selectMemoById = (state: RootState, id: string | null): Memo | null =>
  id ? (state.library.memos.entities[id] ?? null) : null

export const selectTaskById = (state: RootState, id: string | null): Task | null =>
  id ? (state.library.tasks.entities[id] ?? null) : null

export const selectProjectById = (state: RootState, id: string | null): Project | null =>
  id ? (state.library.projects.entities[id] ?? null) : null

export const selectAreaById = (state: RootState, id: string | null): Area | null =>
  id ? (state.library.areas.entities[id] ?? null) : null

export const selectTagById = (state: RootState, id: string | null): Tag | null =>
  id ? (state.library.tags.entities[id] ?? null) : null

export const selectView = (state: RootState) => state.ui.view
export const selectSearchQuery = (state: RootState) => state.ui.searchQuery
export const selectLanguage = (state: RootState): Lang =>
  state.ui.language === 'system' ? state.ui.systemLanguage : state.ui.language

export const selectLibrary = createSelector(
  [
    selectAllTasks,
    selectAllMemos,
    selectAllProjects,
    selectAllAreas,
    selectAllTags,
    selectAllSkillLinks,
    selectAllLinkCategories,
    selectAllLinks,
    (state: RootState) => state.library.linksSeededAt,
    (state: RootState) => state.library.updatedAt,
  ],
  (
    tasks,
    memos,
    projects,
    areas,
    tags,
    skillLinks,
    linkCategories,
    links,
    linksSeededAt,
    updatedAt,
  ): Library => ({
    version: LIBRARY_VERSION,
    tasks,
    memos,
    projects,
    areas,
    tags,
    skillLinks,
    linkCategories,
    links,
    linksSeededAt,
    updatedAt,
  }),
)

export const isOpenTask = (task: Task) => task.status === 'open' && !task.deletedAt

export function taskIsToday(task: Task): boolean {
  const today = dayKey()
  if (task.status !== 'open' || task.deletedAt) return false
  if (task.when === 'someday') return false
  if (typeof task.when === 'string' && task.when <= today) return true
  return Boolean(task.deadline && task.deadline <= today)
}

export interface TaskGroup {
  key: string
  label: string
  sublabel?: string
  accent?: string
  tasks: Task[]
}

function flat(tasks: Task[]): TaskGroup[] {
  return tasks.length ? [{ key: 'all', label: '', tasks }] : []
}

export function sortByOrder(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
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
  [selectTasks, selectProjects, selectView, selectSearchQuery, selectLanguage],
  (tasks, projects, view, query, lang): TaskGroup[] =>
    buildGroups(tasks, projects, view, query, lang).filter((group) => group.tasks.length > 0),
)

function buildGroups(
  tasks: Task[],
  projects: Project[],
  view: View,
  query: string,
  lang: Lang,
): TaskGroup[] {
  {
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
          ? [{ key: 'done', label: translate(lang, 'group.completed'), tasks: sortByOrder(done) }]
          : []),
      ]
    }

    const open = tasks.filter(isOpenTask)

    switch (view.kind) {
      case 'inbox': {
        return flat(sortByOrder(open.filter((task) => task.stage === 'inbox')))
      }
      case 'today': {
        const today = dayKey()
        const due = open.filter((task) => taskIsToday(task))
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
        const anytime = open.filter((task) => !task.when && task.projectId)
        const buckets = new Map<string, Task[]>()
        for (const task of anytime) {
          const project = projects.find((item) => item.id === task.projectId)
          const key = project?.title ?? translate(lang, 'group.other')
          const bucket = buckets.get(key)
          if (bucket) bucket.push(task)
          else buckets.set(key, [task])
        }
        return [...buckets.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, items]) => ({ key, label: key, tasks: sortByOrder(items) }))
      }
      case 'someday': {
        return flat(sortByOrder(open.filter((task) => task.when === 'someday')))
      }
      case 'logbook': {
        const done = tasks
          .filter((task) => task.status !== 'open')
          .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
        const groups = new Map<string, Task[]>()
        for (const task of done) {
          const key = task.completedAt ? task.completedAt.slice(0, 10) : 'unknown'
          const bucket = groups.get(key)
          if (bucket) bucket.push(task)
          else groups.set(key, [task])
        }
        return [...groups.entries()].map(([key, items]) => ({
          key,
          label: formatLongDay(key, lang),
          tasks: items,
        }))
      }
      case 'project': {
        const tasksInProject = open.filter((task) => task.projectId === view.id)
        return flat(sortByOrder(tasksInProject))
      }
      case 'area': {
        const projectIds = new Set(projects.filter((project) => project.areaId === view.id).map((p) => p.id))
        const tasksInArea = open.filter((task) => task.projectId && projectIds.has(task.projectId))
        return [...projectIds]
          .map((id) => ({
            key: id,
            label: projects.find((project) => project.id === id)?.title ?? '',
            tasks: sortByOrder(tasksInArea.filter((task) => task.projectId === id)),
          }))
          .filter((group) => group.tasks.length > 0)
      }
      case 'tag': {
        const tagged = open.filter((task) => task.tagIds.includes(view.id ?? ''))
        return flat(sortByOrder(tagged))
      }
      default:
        return []
    }
  }
}

export interface KanbanColumn {
  stage: KanbanStage
  tasks: Task[]
}

export const selectKanbanColumns = createSelector(
  [selectTasks, selectSearchQuery],
  (tasks, query): KanbanColumn[] => {
    const clean = query.trim().toLowerCase()
    const visible = clean
      ? tasks.filter(
          (task) =>
            task.title.toLowerCase().includes(clean) ||
            task.notes.toLowerCase().includes(clean) ||
            task.checklist.some((item) => item.title.toLowerCase().includes(clean)),
        )
      : tasks
    return (['inbox', 'todo', 'doing', 'done'] as KanbanStage[]).map((stage) => ({
      stage,
      tasks: sortByOrder(visible.filter((task) => task.stage === stage)),
    }))
  },
)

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

export const selectCounts = createSelector([selectTasks, selectProjects], (tasks, projects): Counts => {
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
    else if (taskIsToday(task)) {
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
})

export const selectViewTitle = createSelector(
  [selectView, selectProjects, selectAreas, selectTags, selectLanguage],
  (view, projects, areas, tags, lang) => {
    switch (view.kind) {
      case 'inbox':
      case 'today':
      case 'upcoming':
      case 'anytime':
      case 'someday':
      case 'logbook':
      case 'kanban':
      case 'skills':
      case 'links':
        return translate(lang, `view.${view.kind}`)
      case 'project':
        return projects.find((project) => project.id === view.id)?.title ?? translate(lang, 'view.project')
      case 'area':
        return areas.find((area) => area.id === view.id)?.title ?? translate(lang, 'view.area')
      case 'tag':
        return `#${tags.find((tag) => tag.id === view.id)?.title ?? translate(lang, 'view.tag')}`
      default:
        return 'Todo'
    }
  },
)

export const selectTagMap = createSelector([selectTags], (tags) => {
  const map = new Map<string, Tag>()
  for (const tag of tags) map.set(tag.id, tag)
  return map
})
