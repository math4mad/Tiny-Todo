/**
 * Entity selectors — the flat pool, one per adapter.
 *
 * The store keeps entities normalised and *flat* (`entities.tasks`,
 * `entities.projects`, …) on purpose: the library file in iCloud is merged
 * item-by-item, last write wins, so every row has to be independently
 * mergeable. A project aggregate that owned its tasks would make two devices
 * adding a task to the same project conflict on one row.
 *
 * Project-shaped reads therefore belong to `workspace.ts`, which indexes this
 * pool once per change instead of duplicating it into the state tree.
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import {
  areasAdapter,
  linkCategoriesAdapter,
  linksAdapter,
  memosAdapter,
  projectsAdapter,
  skillLinksAdapter,
  tagsAdapter,
  tasksAdapter,
} from '../librarySlice'
import type { Area, Library, LinkCategory, Memo, Project, SkillLink, Tag, Task, WebLink } from '@/shared/types'
import { LIBRARY_VERSION } from '@/shared/types'

const taskSelectors = tasksAdapter.getSelectors()
const projectSelectors = projectsAdapter.getSelectors()
const areaSelectors = areasAdapter.getSelectors()
const tagSelectors = tagsAdapter.getSelectors()
const memoSelectors = memosAdapter.getSelectors()
const skillLinkSelectors = skillLinksAdapter.getSelectors()
const linkCategorySelectors = linkCategoriesAdapter.getSelectors()
const linkSelectors = linksAdapter.getSelectors()

/* ── raw adapter lists (tombstones included) ─────────────────────────────── */

export const selectAllTasks = (state: RootState): Task[] =>
  taskSelectors.selectAll(state.entities.tasks)
export const selectAllProjects = (state: RootState): Project[] =>
  projectSelectors.selectAll(state.entities.projects)
export const selectAllAreas = (state: RootState): Area[] =>
  areaSelectors.selectAll(state.entities.areas)
export const selectAllTags = (state: RootState): Tag[] =>
  tagSelectors.selectAll(state.entities.tags)
export const selectAllMemos = (state: RootState): Memo[] =>
  memoSelectors.selectAll(state.entities.memos)
export const selectAllSkillLinks = (state: RootState): SkillLink[] =>
  skillLinkSelectors.selectAll(state.entities.skillLinks)
export const selectAllLinkCategories = (state: RootState): LinkCategory[] =>
  linkCategorySelectors.selectAll(state.entities.linkCategories)
export const selectAllLinks = (state: RootState): WebLink[] =>
  linkSelectors.selectAll(state.entities.links)

/* ── live rows (no tombstones), in adapter order ─────────────────────────── */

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
export const selectSkillLinks = createSelector([selectAllSkillLinks], (links) =>
  links.filter((link) => !link.deletedAt),
)
export const selectLinks = createSelector([selectAllLinks], (links) =>
  links.filter((link) => !link.deletedAt),
)
export const selectLinkCategories = createSelector([selectAllLinkCategories], (categories) =>
  categories.filter((category) => !category.deletedAt),
)

/* ── single rows: O(1) map lookups, tombstone-aware ──────────────────────── */

function liveRow<T extends { deletedAt: string | null }>(row: T | undefined): T | null {
  return row && !row.deletedAt ? row : null
}

export const selectTaskById = (state: RootState, id: string | null): Task | null =>
  id ? liveRow(state.entities.tasks.entities[id]) : null

export const selectProjectById = (state: RootState, id: string | null): Project | null =>
  id ? liveRow(state.entities.projects.entities[id]) : null

export const selectAreaById = (state: RootState, id: string | null): Area | null =>
  id ? liveRow(state.entities.areas.entities[id]) : null

export const selectTagById = (state: RootState, id: string | null): Tag | null =>
  id ? liveRow(state.entities.tags.entities[id]) : null

export const selectMemoById = (state: RootState, id: string | null): Memo | null =>
  id ? liveRow(state.entities.memos.entities[id]) : null

/* ── sync / persistence ──────────────────────────────────────────────────── */

export const selectLinksSeededAt = (state: RootState): string | null => state.entities.linksSeededAt
export const selectLibraryLoaded = (state: RootState): boolean => state.entities.loaded
export const selectLibraryUpdatedAt = (state: RootState): string => state.entities.updatedAt

/** The persisted shape, rebuilt from the adapters on every save. */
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
    selectLinksSeededAt,
    selectLibraryUpdatedAt,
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
