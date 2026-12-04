/**
 * Task predicates shared by the view and workspace selectors.
 *
 * Kept apart from both so neither has to import the other: `workspace.ts` and
 * `views.ts` both need these, and a selector module may not import its
 * dependants.
 */
import { dayKey } from '@/shared/dates'
import type { Task } from '@/shared/types'

export function isOpenTask(task: Task): boolean {
  return task.status === 'open' && !task.deletedAt
}

/** Open and scheduled for today or earlier, or already past its deadline. */
export function taskIsToday(task: Task, today = dayKey()): boolean {
  if (!isOpenTask(task)) return false
  if (task.when === 'someday') return false
  if (typeof task.when === 'string' && task.when <= today) return true
  return Boolean(task.deadline && task.deadline <= today)
}

export function taskIsOverdue(task: Task, today = dayKey()): boolean {
  if (!isOpenTask(task)) return false
  if (typeof task.when === 'string' && task.when < today) return true
  return Boolean(task.deadline && task.deadline < today)
}
