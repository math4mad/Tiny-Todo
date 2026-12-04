/**
 * Task filters (Stage 9 follow-up).
 *
 * The workspace is project-centric, so the cross-project pages (board, today,
 * logbook …) need one primitive question: *which project am I looking at?*
 * `TaskFilter` is that primitive, and it is deliberately view-independent — the
 * same object narrows every list, so adding the filter to another page is
 * wiring a `<FilterBar />` to it, not writing new filtering logic.
 *
 * The scope is a small discriminated union rather than a `projectId | null`
 * sentinel so “no project” (Inbox-only tasks) is a real case, not a magic
 * string, and so a later `area` / `tag` scope can be added without touching
 * call sites. Scoped views (project / area / tag) carry their own scope in
 * `ui.view`; the filter is only applied by cross-project views and is cleared
 * when the user opens one of those.
 */
import type { Id, Task } from './types'

export type FilterScope =
  /** every project, plus tasks without one */
  | { kind: 'all' }
  /** only tasks that belong to no project (they live in the Inbox) */
  | { kind: 'unassigned' }
  | { kind: 'project'; id: Id }

export interface TaskFilter {
  scope: FilterScope
}

export const ALL_TASKS: TaskFilter = { scope: { kind: 'all' } }

export function filterIsActive(filter: TaskFilter): boolean {
  return filter.scope.kind !== 'all'
}

export function matchesFilter(task: Task, filter: TaskFilter): boolean {
  switch (filter.scope.kind) {
    case 'all':
      return true
    case 'unassigned':
      return task.projectId === null
    case 'project':
      return task.projectId === filter.scope.id
  }
}

/** Identity-preserving: an inactive filter returns the same array (memo-friendly). */
export function applyTaskFilter<T extends Task>(tasks: T[], filter: TaskFilter): T[] {
  return filter.scope.kind === 'all' ? tasks : tasks.filter((task) => matchesFilter(task, filter))
}
