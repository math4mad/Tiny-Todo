/**
 * Task filters (Stage 9 follow-up, extended for P1-5).
 *
 * The workspace is project-centric, so the cross-project pages (board, today,
 * logbook …) need one primitive question: *which project am I looking at?*
 * `TaskFilter` is that primitive, and it is deliberately view-independent — the
 * same object narrows every list, so adding the filter to another page is
 * wiring a `<FilterBar />` to it, not writing new filtering logic.
 *
 * Besides the project scope it carries the three quick narrowings a reader
 * actually asks for: a day bucket, a tag, and whether the to-do is still open.
 * They are plain fields (not a query string) because the persisted form is a
 * few `Select`s, and a full-text/indexing layer is explicitly out of scope.
 *
 * The scope is a small discriminated union rather than a `projectId | null`
 * sentinel so “no project” (Inbox-only tasks) is a real case, not a magic
 * string. Scoped views (project / area / tag) carry their own scope in
 * `ui.view`; the filter is only applied by cross-project views and is cleared
 * when the user opens one of those.
 */
import type { Id, Task } from './types'
import { addDays, dayKey } from './dates'

export type FilterScope =
  /** every project, plus tasks without one */
  | { kind: 'all' }
  /** only tasks that belong to no project (they live in the Inbox) */
  | { kind: 'unassigned' }
  | { kind: 'project'; id: Id }

/** Which slice of the calendar the list should show. */
export type TaskDateFilter = 'any' | 'today' | 'week' | 'overdue'

/** Open to-dos only, completed only, or both. */
export type TaskStatusFilter = 'any' | 'open' | 'done'

export interface TaskFilter {
  scope: FilterScope
  date: TaskDateFilter
  status: TaskStatusFilter
  /** one tag at a time: the bar is a quick narrowing, not a query builder */
  tagId: Id | null
}

export const ALL_TASKS: TaskFilter = {
  scope: { kind: 'all' },
  date: 'any',
  status: 'any',
  tagId: null,
}

export function filterIsActive(filter: TaskFilter): boolean {
  return (
    filter.scope.kind !== 'all' ||
    filter.date !== 'any' ||
    filter.status !== 'any' ||
    filter.tagId !== null
  )
}

/** The day a task is “about”: its hard deadline wins over its scheduled day. */
function dueDay(task: Task): string | null {
  if (task.deadline) return task.deadline
  return task.when === 'someday' ? null : task.when
}

function matchesDate(task: Task, date: TaskDateFilter, today: string): boolean {
  if (date === 'any') return true
  const due = dueDay(task)
  if (!due) return false
  // “Today” means *on today's plate*, which includes what slipped past it —
  // the same rule the Today page uses, so the two never disagree.
  if (date === 'today') return due <= today
  if (date === 'week') return due >= today && due <= addDays(today, 6)
  return task.status === 'open' && due < today
}

export function matchesFilter(task: Task, filter: TaskFilter, today: string = dayKey()): boolean {
  switch (filter.scope.kind) {
    case 'all':
      break
    case 'unassigned':
      if (task.projectId !== null) return false
      break
    case 'project':
      if (task.projectId !== filter.scope.id) return false
      break
  }
  if (filter.status === 'open' && task.status !== 'open') return false
  if (filter.status === 'done' && task.status === 'open') return false
  if (filter.tagId && !task.tagIds.includes(filter.tagId)) return false
  return matchesDate(task, filter.date, today)
}

/** Identity-preserving: an inactive filter returns the same array (memo-friendly). */
export function applyTaskFilter<T extends Task>(tasks: T[], filter: TaskFilter): T[] {
  return filterIsActive(filter) ? tasks.filter((task) => matchesFilter(task, filter)) : tasks
}
